# 0041: Unverified Sign-Up Replacement (Newest Sign-Up Wins)

Status: accepted  
Date: 2026-12-02  

## Context and Problem

Previously, `POST /api/v1/auth/signup` checked only whether a `User` row already existed for the lowercased email. If any user existed, whether verified or unverified, sign-up created nothing and sent the `SIGNUP_EXISTING_ACCOUNT` notice.

That enabled a pre-verification account takeover:
1. An attacker signs up with a victim's email address and an attacker-chosen password `A`. The account stays unverified (`emailVerifiedAt = null`).
2. Later, if the real email owner signs up, they get no verification link; or if they receive and click a verification link (or magic link), `redeemTokenAndCreateSession` sets `emailVerifiedAt` while password `A` remains active on the account.

## Decisions

### 1. Newest Sign-Up Wins for Unverified Accounts (`Rule 1`)
When `POST /api/v1/auth/signup` runs (`AuthService.signup` and `AuthRepository.signupWithVerificationToken`):
1. Compute `bcrypt` cost-12 hash of the new password once upfront before inspecting account state, so all three cases (brand-new email, existing unverified email, existing verified email) do comparable work and leak no timing signal.
2. Execute persistence in one global PostgreSQL transaction:
   - **Brand-new email:** Create an unverified user (`emailVerifiedAt: null`) and a fresh 24-hour `VERIFY_EMAIL` one-time token (SHA-256 hash stored). Queue `VERIFY_EMAIL`.
   - **Existing unverified account (`emailVerifiedAt === null`):** In the same single transaction:
     - Lock the user row at the start of the transaction with `SELECT ... FOR UPDATE` and re-read `emailVerifiedAt` after acquiring the lock so concurrent sign-ups for the same email serialize cleanly.
     - Invalidate all outstanding unused `VERIFY_EMAIL` and `MAGIC` tokens for that user (`usedAt = now`), so any prior verification or magic links fail with HTTP `410` (`TOKEN_USED`, "This link is no longer valid").
     - Replace `passwordHash` with the new password hash (guarded by `emailVerifiedAt: null` so a concurrent verification cannot be overwritten).
     - Revoke all active `AuthSession` rows (`revokedAt = now`) and unused `RefreshToken` rows (`usedAt = now`) for that user, then record any revoked session IDs in Redis (`revoked:session:<sid>`, 960-second TTL) after commit.
     - Create a fresh 24-hour `VERIFY_EMAIL` one-time token and queue a fresh `VERIFY_EMAIL` email.
   - **Existing verified account (`emailVerifiedAt !== null`):** Leave `passwordHash`, tokens, and sessions completely untouched, and queue the `SIGNUP_EXISTING_ACCOUNT` notice email.
3. Return the exact same HTTP `200 OK` (`Cache-Control: no-store`) and `{ "data": { "message": "Check your email" } }` body in all three cases, with no new error codes or rate-limit changes (all sign-ups still count against the existing `20/hr` per-IP and `5/hr` per-email fail-closed limits).

### 2. Verification Email Ignore Notice (`Rule 3`)
`renderEmailTemplate('VERIFY_EMAIL', ...)` in `server/src/lib/email/templates.ts` already includes `"If you did not sign up for Rota, you can safely ignore this email."` in both the HTML and plain-text outputs. No template text was changed, and `server/test/signup-unverified-replacement.test.ts` asserts this exact line on both outputs.

### 3. Deferred Open Question (`Rule 2`: Magic Links on Unverified Accounts)
Rule 2 proposed that if a `MAGIC` token verifies an unverified user, it should overwrite `passwordHash` with an unusable random hash and revoke other sessions so a magic link never activates an attacker-set password.

Rule 2 is **NOT implemented** in this phase and remains a deferred open question because:
- `POST /api/v1/auth/resend-verification` is listed in `docs/PRD.md` Section 11 but is not implemented yet.
- The live mobile app resend path (`/check-email` and `/verify-email-needed`) currently calls `POST /api/v1/auth/magic-link`, which creates a `MAGIC` token.
- Applying Rule 2 today would wipe the password of a legitimate user who signs up with a password and taps "Resend" or "Email me a sign-in link".
- A proper fix for Rule 2 belongs with implementing `POST /api/v1/auth/resend-verification` (issuing `VERIFY_EMAIL` tokens for unverified verification resends so `MAGIC` tokens stay distinct).

## Accepted Risk

Accepted risk: an attacker can sign up again after the real person and cause an unsolicited verification email. If the real person clicks it, the account is verified with the attacker's password. The verification email already tells people to ignore it if they did not sign up for Rota. Risk accepted for now. A possible later mitigation is deleting unverified accounts after a set time, once background jobs exist (Milestone 4).

## Consequences

- `server/src/modules/auth/auth.repository.ts` adds `createVerificationToken` and `signupWithVerificationToken` using one atomic transaction with rollback safety and unique-email race retry.
- `server/src/modules/auth/auth.service.ts` calls `signupWithVerificationToken`, revokes any pre-existing unverified sessions in Redis post-commit, and queues `VERIFY_EMAIL` for replaced unverified accounts.
- `server/test/signup-unverified-replacement.test.ts` verifies hijack prevention, verified-account isolation, token and session invalidation, uniform HTTP responses, transaction rollback atomicity, and email copy.
- `server/test/auth-signup.test.ts` marks the first user verified before the second signup in its two existing-account notice tests so they continue verifying the verified path accurately.
