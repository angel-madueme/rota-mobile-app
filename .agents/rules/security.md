# Rule: Security

| | |
|---|---|
| Version | 1.3 (audited against PRD v1.4 and AGENTS.md v1.9) |
| Applies when | You touch auth, tokens, sessions, invites, links, permissions, team scope, rate limits, validation, secrets, logging, or webhooks |

| PRD requirements | FR-AUTH-01 to 07, FR-LINK-01, FR-PERM-01, FR-PERM-02, FR-SEC-01 to 06, FR-SYS-05, FR-SYS-08 (redaction), FR-ENG-02, FR-ENG-07 |
| AGENTS.md rules | N-01, N-03, N-04, N-05, N-06, N-10, N-12 |
| Also read | `.agents/skills/auth-and-sessions`, `.agents/skills/deep-links-and-landing-pages` |

If this file and the PRD disagree, stop and ask Angel (AGENTS.md 1.2).

---

## 1. The model in one paragraph

The phone is hostile. Anyone can call the API with Postman. So the server decides who the caller is (token), what team they act in (membership), what they may do (role), and whether the input is valid (Zod), on **every request**, with no shortcuts and no trust in anything the app sends.

---

## 2. Tokens and sessions

| Token | Form | Lifetime | Stored where | Single use |
|---|---|---|---|---|
| Access token | JWT signed with `JWT_ACCESS_SECRET` | 15 minutes | App: memory, and `expo-secure-store` | No |
| Refresh token | Random opaque string (at least 32 random bytes, base64url) | 30 days, rotating on every use (decision record 0005). Recorded in `expiresAt` | App: `expo-secure-store`. Server: **SHA-256 hash only** | Yes, rotated on every use |
| Magic link token | Random opaque string | 15 minutes | Server: hash in `one_time_tokens` | Yes |
| Password reset token | Random opaque string | 30 minutes | Server: hash in `one_time_tokens` | Yes |
| Email verification token | Random opaque string | 24 hours | Server: hash in `one_time_tokens` | Yes |
| Invite token | Random opaque string | 7 days | Server: hash in `invites` | Yes |

Rules:

1. Random tokens come from `crypto.randomBytes`. Never `Math.random`, never a UUID for a secret.
2. The database stores only the hash (`tokenHash`, unique). Look a token up by hashing what the client sent. The plain token exists only in the email link or the app.
3. The access token carries the user id (`sub`) and the **session id** (`sid`). It does **not** carry the role or team. Roles come from the membership row on every request.
4. Do not invent more claims. If you think the token needs another claim, ask.
5. Passwords: minimum 10 characters. Hash with `bcrypt` at cost 12. Never log, return, or store a password in any other form. A magic-link-only user has a null `passwordHash`.
6. Compare secrets with constant-time functions where you compare in code (`crypto.timingSafeEqual`). Lookups by unique hash do not need it.

### 2.1 Refresh rotation (FR-AUTH-03)

- Each login creates an `auth_sessions` row (one per device) with a `familyId`.
- Each refresh: find the token by hash. If it is unused and not expired, mark it used (`usedAt`) with a **conditional update** (`WHERE usedAt IS NULL`), then create and return a new refresh token in the same family and a new access token.
- If the presented token is **already used**: revoke the whole family (`auth_sessions.revokedAt`), write the session id to the revocation set, and return `401 TOKEN_REUSED`.
- Expired or unknown tokens return `401 UNAUTHENTICATED`.
- Run the rotation in one transaction.
- The app must make refresh **single-flight** (one refresh at a time, other requests wait). Two parallel refreshes with the same token look like reuse and log the user out. This is a mobile rule (see `mobile-app.md`), written here because the server cannot tell the difference.

### 2.2 Revocation (FR-AUTH-04)

- Logout (one device) revokes that session. Logout-all revokes every session of the user. A successful password reset revokes all sessions.
- Each revoked session id is written to a **Redis revocation set** with a TTL equal to the access token lifetime (15 minutes). After that the token has expired on its own.
- The auth middleware checks the set on **every authenticated request**. After logout-all, the old access token is rejected on the next request.
- Redis down: accept tokens with a valid signature and log a `DEGRADED_AUTH` **warning**. This trade-off is accepted and must be written in `SECURITY.md`.
- Logout also deletes that device's push token (FR-PUSH-01).

### 2.3 Membership and team checks (every request)

- Load the membership from the **primary** global database on every request. Never cache it (N-13).
- Removing a member makes their next request fail immediately, because the membership is gone.
- The `teamId` comes from the path, and the membership proves the caller belongs. Never trust a `teamId` in the body.

---

## 3. Responses that must not leak

| Situation | Response |
|---|---|
| Sign-up, any email | Same "Check your email" response whether or not the email exists. Existing verified email gets a short "someone tried to sign up" email with a sign-in link and nothing changes; existing unverified email replaces the password, invalidates prior verification/magic tokens (`410 TOKEN_USED`), revokes any sessions, and sends a fresh verification email (decision 0041) |
| Login fails | "Email or password is incorrect". Never say which |
| Correct password, unverified email | `403 EMAIL_NOT_VERIFIED` |
| Magic link or reset requested for unknown email | Same success message, nothing sent |
| Resend verification | Same response always |
| Non-member asks for any team route | `404 NOT_FOUND` |
| Member asks for another team's resource by id | `404 NOT_FOUND`, never 403 |
| Used one-time token | `410 TOKEN_USED` |
| Rate limited | `429 RATE_LIMITED` with `Retry-After` |

Also watch for timing differences. Do the same amount of work for known and unknown emails where you can (for example, still run a bcrypt compare against a dummy hash when the user does not exist).

---

## 4. Email verification and invites (FR-AUTH-07, FR-TEAM-02, FR-TEAM-03)

Why this exists: an invite is bound to an email. If anyone could register that email without proving they own it, they could accept the invite first.

- A password account must verify its email before login. Verification link: HTTPS landing page, 24-hour single-use token. Opening it verifies the email and logs the user in.
- Using a magic link also marks the email as verified.
- **Creating a team and accepting an invite both require a verified email.**
- An invite is bound to **one email**. The link can be shared, but only an account with that exact (lowercased) email can accept. Compare lowercased emails.
- Invites expire in 7 days. The Owner can revoke them. A revoked, expired, or already-accepted invite shows a clear error and leaks nothing.
- Accepting creates the membership in the global database in **one transaction** with marking the invite accepted.
- The invite creation seat check runs in one transaction with a lock on the team row (see `money-and-billing.md`).
- Required test: an attacker who registers the invited email without verifying it cannot accept the invite.

---

## 5. Links (FR-LINK-01)

- Every emailed link is an **HTTPS URL on the API domain**: `/l/invite`, `/l/magic`, `/l/reset`, `/l/pay-return`, plus the email verification link.
- The landing page is a small HTML page that redirects to `rota://...`, with a visible "Open Rota" button and a short message if the app is not installed.
- **The landing page never consumes a token.** Only the app's API call does. A mail scanner or link preview that opens the page must not burn the token.
- Never put a raw `rota://` link in an email.
- Do not log a full URL that contains a token. Log the route only.
- A custom scheme can be claimed by another app (deep-link hijacking). That is why tokens are single use, short-lived, and need the server call to consume. Write this in `SECURITY.md`.

---

## 6. Rate limits (FR-AUTH-06, FR-SYS-05)

Limits live in **Redis**. Counters are atomic: a Lua script, or `INCR` with `EXPIRE` in the same call. A JavaScript object is never allowed (N-12).

| Endpoint group | Per IP | Per identity |
|---|---|---|
| Sign-up | 20 per hour | 5 per hour per email |
| Login | 10 per 10 min (every attempt counts) | 5 failed attempts per 10 min per email (successful login resets counter) |
| Magic link and password reset request | 20 per hour | 5 per hour per email |
| Invite creation | 60 per hour | 20 per hour per Owner, 50 per day per team |
| Invite preview and accept | 30 per hour | 20 per hour per user (accept only) |
| Payment initiation and quote | 30 per hour | 5 per minute per user, 20 per hour per team |
| Everything else | 300 per min | 600 per min per user |


- Response: `429 RATE_LIMITED` with a `Retry-After` header.
- Redis down: login, sign-up, magic link request, password reset request, invite creation, invite preview, invite accept and payment routes fail closed (503), other routes fail open and log a warning. Write why in `SECURITY.md`.
- Landing page token privacy: `/l/invite`, `/l/magic`, and `/l/reset` serve static HTML that never reflects query tokens, `/l/landing.js` validates `TOKEN_PATTERN` before redirecting, and request loggers strip query and body tokens.
- Behind Render, `trust proxy` must be set so the limiter sees the real client IP. Without it, every user shares one IP and one abuser locks everyone out.
- Required tests: the limit holds across two server processes, survives a restart, and applies per client IP when `X-Forwarded-For` is sent.

---

## 7. Authorization (FR-PERM-01, FR-PERM-02)

- Every route declares its **minimum role** in the route definition. A route with no declared role does not pass review.
- The role middleware compares the membership role to the minimum. Below it: `403 FORBIDDEN`.
- Team isolation: every repository function for team data requires `teamId`. There is no function that fetches by id alone.

Permission matrix (server-enforced; the app hiding a button is cosmetic):

| Action | Owner | Manager | Staff |
|---|---|---|---|
| View schedule, roster, activity feed | Yes | Yes | Yes |
| Create, edit, delete shifts | Yes | Yes | No |
| Assign a shift to a member | Yes | Yes | No |
| Request a swap for own shift | Yes | Yes | Yes |
| Cancel own pending swap | Yes | Yes | Yes |
| Approve or reject swaps | Yes | Yes | No |
| Invite, revoke invite, change roles, remove members | Yes | No | No |
| View and change billing | Yes | No | No |
| Edit team name and time zone | Yes | No | No |
| Edit own settings, devices, account | Yes | Yes | Yes |

- Staff see their own swaps. Managers and Owners see all swaps (PRD section 11).
- Object-level checks matter too: a swap can only be requested by the current assignee of the shift, and cancelled only by its requester. Check these in the service.
- Team status gate (restricted mode, pending payment) is also enforced in middleware, never in the app. See `backend-architecture.md` section 3.

---

## 8. Input validation (FR-SEC-03)

- Every body, query, and path param has a Zod schema. Use `.strict()` on objects so unknown fields are rejected.
- A failed validation returns `400 VALIDATION_ERROR` and never reaches business logic.
- Validate shapes you build yourself too: cursors (decode, then validate), dates, IANA time zones, `limit` (max 50, default 20), date ranges (max 31 days).
- Validate environment variables with Zod at boot. Missing config stops the server with a clear message that names the variable, never its value.
- Required test: walk the route table and prove every route has a schema attached.

---

## 9. Secrets and logging (FR-ENG-02, FR-SEC-05, FR-SYS-08)

- All config comes from environment variables. `.env` is gitignored. Every area has a `.env.example` with names only.
- **Never open, view, cat, or print `server/.env` or any other `.env` file.** To check whether a variable is set, use a command that prints only "set" or "not set" (see `AGENTS.md` section 15.1).
- **If a secret is ever committed, rotate it at the provider.** Deleting the file or the commit is not enough.
- Before delivery, scan the full git history for secrets. Ask Angel which scanner to use (it is a new tool, so it needs approval).
- App bundle: the only `EXPO_PUBLIC_` variables are `EXPO_PUBLIC_API_URL` (public URL) and `EXPO_PUBLIC_SENTRY_DSN` (DSNs are built to be public, they only allow sending events). Until an automated `audit:public-env` script is built, run a manual search across `app/src` for `EXPO_PUBLIC_` (for example `Get-ChildItem -Path app/src -Recurse -Include *.ts,*.tsx | Select-String "EXPO_PUBLIC_"`) and confirm neither holds a secret and no other `EXPO_PUBLIC_` variable exists (see `docs/SECURITY.md` for the follow-up). `SECURITY.md` repeats the list with the reasons.
- `CARD_TOKEN_ENCRYPTION_KEY` encrypts the saved card token (`subscriptions.cardToken`). The server never sees or stores card numbers.
- **Redaction list (Pino), tested:** passwords, `Authorization` header, access tokens, refresh tokens, one-time tokens, card data, webhook secrets, Flutterwave keys, full provider payloads. A test logs a fake secret and proves it is masked.
- Never put secrets, tokens, or personal data into Sentry events. Scrub them in `beforeSend`.
- Error responses never include stack traces, SQL, or provider bodies.

---

## 10. Webhook security (FR-BILL-05)

- The webhook route verifies the static `verif-hash` header in constant time (`crypto.timingSafeEqual`). Raw-body reading and byte-level signatures are not required. It is mounted before general middleware (auth, team context, rate limits).
- An invalid or missing `verif-hash` header returns `401` and stores nothing that is trusted. Duplicate provider event IDs return `200` and are ignored.
- Verifying `verif-hash` is **not enough** because it does not guarantee payload integrity. The background job always re-verifies the transaction with the provider (`GET /v3/transactions/:id/verify`) and compares amount, currency, and `tx_ref` to the attempt before updating billing or ledger state.
- Details: `.agents/rules/money-and-billing.md` section 7.

---

## 11. `SECURITY.md` must contain (FR-SEC-06)

At least these 8 threats, each with the control and a link to the test or code that proves it:

1. Stolen access token (15 minutes, revocation set).
2. Stolen or replayed refresh token (rotation, family revocation).
3. Role bypass by calling the API directly (role middleware, matrix tests).
4. Cross-team access, IDOR (`teamId` in every repository function, 404, isolation tests).
5. Secrets in the repo or app bundle (env vars, `.env.example`, bundle audit, history scan).
6. Forged or replayed webhooks (signature, provider re-verify, unique event ids).
7. Double charging or replayed payment requests (idempotency keys, conditional updates, ledger).
8. Brute force and abuse of login, reset, and invites (Redis rate limits, uniform responses, single-use expiring tokens).

Plus: deep-link hijacking by another app, the Redis-down trade-offs (revocation fails open, login/reset/payment fail closed), and the `EXPO_PUBLIC_` list.

---

## 12. Reject if

Run this list before you report. If any line is true, fix it first.

- [ ] A route has no declared minimum role, or no Zod schema.
- [ ] A repository function for team data can be called without `teamId`.
- [ ] A non-member or cross-team request returns `403` instead of `404`.
- [ ] A role, team id, price, seat count, or payment result is read from the request body or trusted from the app.
- [ ] The role or team is stored in the JWT or cached.
- [ ] A token (refresh, reset, magic, verify, invite) is stored in plain text, or compared without hashing.
- [ ] A refresh token can be used twice without revoking the family.
- [ ] The auth middleware does not check the revocation set.
- [ ] Sign-up, login, magic link, or reset responses reveal whether an email exists.
- [ ] A landing page consumes a token.
- [ ] A raw `rota://` link appears in an email.
- [ ] Creating a team or accepting an invite works with an unverified email, or an invite can be accepted by a different email.
- [ ] A rate limit uses memory, or login/reset/payment routes fail open.
- [ ] `trust proxy` is not set, or no test proves per-client IP limits.
- [ ] A secret, token, password, or full provider payload appears in a log, a Sentry event, a response, or the repo.
- [ ] An agent opened, viewed, or printed any `.env` file.
- [ ] An `EXPO_PUBLIC_` variable exists other than the two allowed ones.
- [ ] The webhook body is parsed as JSON before the signature is verified.
- [ ] A security-relevant behavior has no test.
