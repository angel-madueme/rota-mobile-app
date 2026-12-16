# Security Architecture

## Revocation trade-off

### 1. How Session Revocation Works
When a user logs out of a single device (`POST /auth/logout`), logs out of all devices (`POST /auth/logout-all`), or undergoes a password reset, the affected sessions are immediately marked as revoked (`revokedAt = now`) in the primary PostgreSQL database. Because access tokens are stateless short-lived JWTs (15-minute lifetime), the server writes each revoked session ID (`sid`) to Redis under the key `revoked:session:<sid>` with a TTL of 16 minutes (`REVOKED_SESSION_TTL_SECONDS = 960` seconds, equal to the 15-minute access token lifetime plus a 60-second clock skew).

On every authenticated request, the authentication middleware (`requireAuth`) verifies the JWT signature and checks Redis for `revoked:session:<sid>`. If the key exists, the token is immediately rejected with HTTP status `401 UNAUTHENTICATED`, preventing revoked sessions from continuing to use unexpired access tokens.

### 2. Failure Mode and Redis Persistence Trade-Off
Render's free Key Value instance (and in-memory Redis instances without persistent disk AOF/RDB) has no disk persistence. Consequently:
- **Redis Restart / Cache Flush**: If the Redis instance restarts, its in-memory keys are emptied. Any access token revoked within the preceding 15 minutes could theoretically be accepted by signature until its natural 15-minute expiry, after which it expires unconditionally.
- **Redis Downtime / Unreachable**: When Redis is down or unreachable during the middleware's revocation check, the authentication middleware fails open for valid JWT signatures and logs a structured warning with event `DEGRADED_AUTH` (strictly without logging raw tokens).

### 3. PRD Acceptance
This trade-off is explicitly documented and accepted by PRD Section 8.1 FR-AUTH-04:
> "If Redis is unavailable, the middleware accepts valid-signature tokens and logs a `DEGRADED_AUTH` warning. This trade-off is documented in `SECURITY.md`."

The refresh path always remains strictly blocked regardless of Redis state because refresh token rotation and family validation execute atomically against the primary PostgreSQL database.

---

## Pre-Verification Sign-Up Hijack Threat Notes

### 1. Threat and Fix (`FR-AUTH-07`, Decision 0041)
- **Threat:** An attacker calls `POST /api/v1/auth/signup` with a victim's email and an attacker-chosen password `A` before the victim registers. Because `emailVerifiedAt` is null, the attacker cannot log in (`403 EMAIL_NOT_VERIFIED`), create a team, or accept an invite, but if the victim later clicks a verification link, the account would become verified with password `A`.
- **Control:** When `POST /api/v1/auth/signup` receives an email belonging to an existing **unverified** user (`emailVerifiedAt === null`), the server runs one atomic global-database transaction (`AuthRepository.signupWithVerificationToken`) that replaces `passwordHash` with the newest sign-up's bcrypt cost-12 hash, marks all outstanding unused `VERIFY_EMAIL` and `MAGIC` tokens as used (`410 TOKEN_USED` on any earlier link), revokes all sessions and unused refresh tokens in PostgreSQL (and writes each session ID to the Redis revocation set after commit), and creates a fresh 24-hour `VERIFY_EMAIL` token. Existing **verified** accounts (`emailVerifiedAt !== null`) remain completely untouched and still trigger only the `SIGNUP_EXISTING_ACCOUNT` notice.
- **Timing and Anti-Enumeration:** `AuthService.signup` computes the bcrypt cost-12 hash once upfront in all three cases (new email, existing unverified email, existing verified email) and always returns HTTP `200 OK` with `{ "data": { "message": "Check your email" } }`. Existing fail-closed signup rate limits (`20/hr` per IP, `5/hr` per email) continue to apply unchanged.
- **Evidence:** `server/test/signup-unverified-replacement.test.ts` and `server/test/auth-signup.test.ts`.

### 2. Accepted Residual Risk
Accepted risk: an attacker can sign up again after the real person and cause an unsolicited verification email. If the real person clicks it, the account is verified with the attacker's password. The verification email already tells people to ignore it if they did not sign up for Rota. Risk accepted for now. A possible later mitigation is deleting unverified accounts after a set time, once background jobs exist (Milestone 4).

---

## Mobile Public Environment Audit Follow-Up (`FR-SEC-05`)

- **Current check:** Verify manually that only `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_SENTRY_DSN` appear in `app/src` (for example `Get-ChildItem -Path app/src -Recurse -Include *.ts,*.tsx | Select-String "EXPO_PUBLIC_"`) and confirm neither holds a secret.
- **Follow-up:** Build an automated `audit:public-env` script for `app/` (and wire it into `package.json`) so CI/checks fail automatically if any unapproved `EXPO_PUBLIC_` variable is added.
- **Rule audit follow-up:** Audit every `.agents/rules` file and `AGENTS.md` against the current PRD, then update the audited-against headers. Do this before Milestone 5.
