---
name: auth-and-sessions
description: Use when building or changing sign-up, email verification, login, magic link, refresh token rotation, logout, logout-all, password reset, or the auth middleware in Rota.
---

# Skill: Auth and sessions

| | |
|---|---|
| Rules to read first | `.agents/rules/security.md`, `.agents/rules/backend-architecture.md`, `.agents/rules/testing.md` |
| PRD | FR-AUTH-01 to 07, FR-LINK-01, FR-SEC-04, IQ-03, section 10.1 tables, section 11 auth routes |
| Related skills | `deep-links-and-landing-pages` (the links), `webhooks-and-idempotency` (not needed here) |
| Milestone | M1 |

## What you are building

| Piece | Where |
|---|---|
| Token helpers | `server/src/lib/tokens.ts` |
| Auth service (signup, login, refresh, logout, reset, magic) | `server/src/modules/auth/auth.service.ts` |
| Auth repository | `server/src/modules/auth/auth.repository.ts` (global DB only) |
| Auth middleware | `server/src/middleware/auth.ts` |
| Email jobs | `server/src/jobs/` (verification, magic link, reset, "someone tried to sign up") |
| Tables | `users`, `auth_sessions`, `refresh_tokens`, `one_time_tokens`, `devices` (PRD 10.1) |

Auth data is read and written on the **primary** global database. Never a replica, never cached.

## Before you start

1. **Email verification route resolved (decision record 0002):** The email verification link (FR-AUTH-07) uses the same landing route as the magic link (`/l/magic`), and `POST /auth/magic-link/verify` accepts both `MAGIC` and `VERIFY_EMAIL` tokens; the server checks the token type and sets `emailVerifiedAt`.
2. **Refresh token lifetime resolved (decision record 0005):** Set to 30 days, rotating on every use.
3. **Default for expired or unknown one-time tokens.** The PRD defines only the used-token case (`410 TOKEN_USED`). Default: expired and unknown tokens return the same `410 TOKEN_USED` with the message "This link is no longer valid", so the response does not tell an attacker which case it was. Mention this default in your report.
4. Pin library versions (bcrypt, jsonwebtoken) at M0 per AGENTS.md 5.4.

## Token helpers (verified)

This code was run: 43-character secrets, stable SHA-256 hashes, a pinned algorithm, expiry after 15 minutes, a rejected wrong secret, and bcrypt at cost 12.

```ts
import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';

/** 32 random bytes, base64url. This is the secret that goes in the link or the app. */
export function newSecretToken(): string {
  return randomBytes(32).toString('base64url');
}

/** The database stores only this. SHA-256 is right for high-entropy random tokens. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface AccessClaims { sub: string; sid: string }

export function signAccessToken(claims: AccessClaims, secret: string): string {
  return jwt.sign(claims, secret, { algorithm: 'HS256', expiresIn: '15m' });
}

export function verifyAccessToken(token: string, secret: string, nowSeconds?: number): AccessClaims {
  // Pin the algorithm. Never let the token choose it.
  const payload = jwt.verify(token, secret, { algorithms: ['HS256'], clockTimestamp: nowSeconds }) as jwt.JwtPayload;
  if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') throw new Error('bad claims');
  return { sub: payload.sub, sid: payload.sid };
}
```

The access token carries only `sub` (user id) and `sid` (session id). **No role, no team.** Roles come from the membership row on every request.

## Flow 1: sign-up (FR-AUTH-01, FR-AUTH-07)

1. Zod: email (lowercased, trimmed), password (min 10 characters), strict object.
2. Rate limit (IP and email).
3. Always run `bcrypt.hash(password, 12)`, even if the account exists. This keeps timing similar.
4. Run the lookup and persistence in one database transaction:
   - **No user:** create the user (`emailVerifiedAt = null`), create a `VERIFY_EMAIL` one-time token (24 hours), enqueue the verification email job.
   - **User exists (unverified, `emailVerifiedAt = null`):** in the same transaction, replace `passwordHash` with the new password's hash, invalidate all outstanding `VERIFY_EMAIL` and `MAGIC` tokens (`usedAt = now`), revoke all sessions and refresh tokens (recording revoked session IDs in Redis after commit), create a fresh 24-hour `VERIFY_EMAIL` token, and enqueue the verification email job.
   - **User exists (verified, `emailVerifiedAt != null`):** leave password, tokens, and sessions untouched, and enqueue the "someone tried to sign up" email job with a sign-in link.
5. Return the **identical** response in both cases ("Check your email") with the same status.
6. Email is sent only from the `emails` queue, never in the request.

## Flow 2: login (FR-AUTH-01)

1. Rate limit: 10 per 15 min per IP, 5 per 15 min per email. Fail closed if Redis is down (`503`).
2. Find the user. If none, or the user has no password (magic-link-only), still run `bcrypt.compare` against a fixed dummy hash, then return `401 UNAUTHENTICATED` "Email or password is incorrect".
3. Wrong password: the same `401` and message.
4. Correct password but `emailVerifiedAt` is null: `403 EMAIL_NOT_VERIFIED`. Only reveal this **after** the password is correct.
5. Create an `auth_sessions` row (one per device, with `deviceId` and a new `familyId`), a refresh token (hashed in `refresh_tokens`), and an access token with `sid`.
6. Return both tokens. The app puts them in `expo-secure-store`.

## Flow 3: one-time tokens (magic link, verify, reset)

Issue: `newSecretToken()`, store `hashToken(token)` with type, user or email, `expiresAt` (magic 15 min, reset 30 min, verify 24 h). The plain token goes only into the email link.

Consume with **one atomic statement**, so two requests cannot both win:

```ts
// pattern, not yet run against a database
const claimed = await tx.oneTimeToken.updateMany({
  where: { tokenHash: hashToken(raw), type: { in: allowedTypes }, usedAt: null, expiresAt: { gt: now } },
  data: { usedAt: now },
});
if (claimed.count !== 1) throw tokenUsed(); // 410 TOKEN_USED
```

- Load the row you claimed (by hash) to get the user.
- **Magic link / verify:** set `emailVerifiedAt` if null, create a session, return tokens (this also logs the user in).
- **Magic link request:** rate limit (20 per hour per IP, 5 per hour per email). Unknown email: same success message, nothing sent. Do not create accounts here.
- **Reset request:** same shape. Unknown email: same response, nothing sent.
- **Reset confirm:** claim the token, set the new `bcrypt` hash, **revoke all of the user's sessions** (database and Redis, same as logout-all). Reusing the token returns `410 TOKEN_USED`.
- Landing pages never consume tokens. Only these API calls do.

## Flow 4: refresh with rotation (FR-AUTH-03)

Rules: opaque random token, stored hashed, **rotated on every use**, reuse revokes the family.

```ts
// pattern, not yet run against a database
type RefreshOutcome =
  | { kind: 'OK'; access: string; refresh: string }
  | { kind: 'REUSED'; sessionId: string }
  | { kind: 'INVALID' };

async function rotate(presented: string, now: Date): Promise<RefreshOutcome> {
  const outcome = await db.$transaction(async (tx) => {
    const row = await tx.refreshToken.findUnique({ where: { tokenHash: hashToken(presented) }, include: { session: true } });
    if (!row || row.session.revokedAt || row.expiresAt <= now) return { kind: 'INVALID' } as const;

    // Atomic claim: only one caller can flip usedAt from null.
    const claimed = await tx.refreshToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } });
    if (claimed.count === 0) {
      // Already used: reuse. Revoke the whole family INSIDE the transaction and COMMIT it.
      await tx.authSession.update({ where: { id: row.sessionId }, data: { revokedAt: now } });
      return { kind: 'REUSED', sessionId: row.sessionId } as const;
    }
    const refresh = newSecretToken();
    await tx.refreshToken.create({ data: { sessionId: row.sessionId, tokenHash: hashToken(refresh), expiresAt: addDays(now, REFRESH_DAYS) } });
    return { kind: 'OK', refresh, access: signAccessToken({ sub: row.session.userId, sid: row.sessionId }, secret) } as const;
  });
  if (outcome.kind === 'REUSED') await revokeInRedis(outcome.sessionId); // after commit
  return outcome;
}
// The route maps REUSED to 401 TOKEN_REUSED and INVALID to 401 UNAUTHENTICATED.
```

Two traps are baked into this shape:

- **Do not throw inside the transaction for reuse.** A throw rolls back the family revocation. Return a result, commit, then throw outside.
- **Write to Redis after the commit**, never before. If the database commit fails, you must not have revoked in Redis.

The app makes refresh **single-flight** (see `mobile-app.md`), otherwise two parallel refreshes look like reuse and sign the user out.

## Flow 5: revocation and the middleware (FR-AUTH-04)

- Logout: set `revokedAt` on that session, write the session id to Redis, delete that device's push token (`devices` row).
- Logout-all and password reset: do the same for **every** session of the user.
- Redis: a key per revoked session id (suggested name `revoked:session:<sid>`, kept in one constant) with a TTL of 15 minutes (the access token lifetime). After that the token has expired anyway.
- If the Redis write fails, log at `error` level and continue. The database state is the truth.
- Middleware order and steps:
  1. Read `Authorization: Bearer ...`. Missing or malformed: `401 UNAUTHENTICATED`.
  2. `verifyAccessToken` with the pinned algorithm. Invalid or expired: `401 UNAUTHENTICATED`.
  3. Check the Redis revocation key for `sid`. Found: `401 UNAUTHENTICATED`.
  4. Redis unreachable: **accept** the valid token and log a **warning** `DEGRADED_AUTH` (not an error code). This is the documented trade-off (PRD C.6).
  5. Set `req.auth = { userId, sessionId }`.
- Team membership and role are loaded afterwards by the team middleware, from the primary DB, every request.

## Email verification gates (FR-AUTH-07, FR-TEAM-01, FR-TEAM-03)

- Password accounts cannot log in until verified.
- Creating a team requires `emailVerifiedAt`.
- Accepting an invite requires `emailVerifiedAt` **and** the account email equal to the invited email (compare lowercased).
- Required test: an attacker registers the invited email, does not verify, and cannot accept the invite.

## Things that go wrong

| Trap | Fix |
|---|---|
| Storing the plain token | Store only the hash |
| `jwt.verify` without `algorithms` | Pin `HS256` |
| Role or team inside the JWT | Remove. Load the membership each request |
| Sign-up or reset answers differently for known emails | Same status, body, and similar timing |
| Revealing "unverified" before checking the password | Check the password first |
| Throwing inside the rotation transaction on reuse | Return a result, commit, then throw |
| Rotation without an atomic claim | `updateMany` with `usedAt: null` and check the count |
| Landing page consumes the token | Only the API consumes tokens |
| Not revoking sessions after password reset | Revoke all, database and Redis |
| Caching sessions or memberships | Never (N-13) |
| Logging tokens or full link URLs | Redaction, and log routes only |

## Tests to write (names follow the PRD table)

- Refresh rotation returns a new token and invalidates the old one.
- Reuse of an old refresh token returns `401 TOKEN_REUSED` and the family is revoked (the newest token no longer works).
- Two concurrent refreshes with the same token: exactly one succeeds.
- Logout-all kills an access token on the **next** request (not after 15 minutes).
- Logout removes the device push token.
- Access token expiry (use the injected clock).
- Redis down: valid token is accepted with a `DEGRADED_AUTH` warning; login, reset, and payment routes return `503`.
- Magic link: single use, expiry, verifies the email, unknown email gets the same response and sends nothing.
- Reset: single use (`410`), revokes all sessions, unknown email gets the same response.
- Sign-up: identical responses for new, existing unverified, and existing verified emails; existing verified email sends the "someone tried" notice untouched, while existing unverified email replaces the password, invalidates prior verification/magic tokens and sessions, and sends a fresh verification email.
- Login: generic error for unknown email and wrong password; `403 EMAIL_NOT_VERIFIED` only with the correct password.
- Unverified user cannot create a team or accept an invite; the invite takeover attempt fails.
- Rate limits on login, magic link, and reset.
- Tokens never appear in logs (fake secret redaction test).

## Evidence to put in your report

Real test output for the list above, reference to the two resolved PRD gap decisions (0002 and 0005), and the Redis key name you chose.

## Done when

- Every flow above works through the real HTTP routes with tests.
- No token is stored in plain text, no role is in the JWT, and no response leaks whether an email exists.
- Angel can answer IQ-03 (stolen access token: at most 15 minutes, less if the session is revoked) using your code.
