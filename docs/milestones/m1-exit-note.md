# Milestone 1 Exit Note: Authentication

Date: 2026-11-24  
Status: Closed (pending Angel's sign-off)  

## Done
- User sign-up with 6-rule password validation (10 to 128 chars, uppercase, lowercase, number, symbol, no whitespace; bcrypt cost 12) and uniform "Check your email" response.
- Email verification via single-use 24h tokens over Brevo SMTP (port 2525) and `/l/magic` redemption, marking email verified upon verification.
- User login with email and password, returning 403 `EMAIL_NOT_VERIFIED` on unverified accounts, without client-side whitespace trimming.
- Token storage strictly in `expo-secure-store`; persisted query cache and in-memory auth store purged on logout and account switch.
- Short-lived JWT access tokens (15m) and rotating refresh tokens (30d) with instant reuse detection revoking the token family (401 `TOKEN_REUSED`).
- Single-device logout and logout-all revoking token families and registering session IDs in Redis revocation set with fail-open `DEGRADED_AUTH` logging.
- Password reset flow via 30-minute single-use token, pre-flight `/password-reset/check` endpoint, and 6-rule confirmation revoking all active sessions.
- Multi-tier Redis rate limiting on sign-up (20/hr IP, 5/hr email), login (10 per 10m IP, 5 per 10m email resetting on success), and reset/magic requests (20/hr IP, 5/hr email) with fail-closed behavior on Redis outage.
- Branded cold-launch Splash component with 600ms hold time and Designer 3-screen onboarding carousel (`/onboarding`) with root gate routing.
- Deep link handling (`rota://magic`, `rota://reset`, `rota://login`, `+not-found`) with pure client token validation and signed-in magic link protection.
- All server tests (26 files, 330 tests, Vitest and Supertest) and app tests (16 suites, 241 tests, Jest) pass, with typecheck and lint clean.

## Deferred to Later Milestones
- **FR-AUTH-04**: Device push token removal on logout (`docs/PRD.md:232`: "AC: Logout also removes that device's push token (see FR-PUSH-01)") is deferred to Milestone 4 where device tokens are scheduled (`docs/PRD.md:1048`), as the device push token table does not exist until then.
- **FR-AUTH-07**: Verified email enforcement on team creation and invite acceptance (`docs/PRD.md:252`: "AC: Creating a team and accepting an invite both require a verified email" and line 254: "AC: A test proves an attacker who registers the invited email without verifying it cannot accept the invite") is deferred to Milestone 2 when teams and invites exist.
- **FR-SYS-08**: Sentry error reporting on server and app (`docs/PRD.md:821`: "Sentry runs on the server and in the app, tagged with release and environment") is deferred to Milestone 7 hardening (`docs/PRD.md:1051`: Milestone 7 Definition of Done).

## Still Open
- Route-table Zod test walking the Express router to statically assert schema attachment on every route (`FR-SEC-03`).
- EAS preview build standalone APK checks: cold start from a killed app, deep link token surviving cold start, and native splash/icon with the real logo.
- Large-font accessibility layout verification on onboarding titles at 1.15 and 1.3 font scales.
- Intermittent 500 error on simultaneous magic-link redemption with unknown cause.
- Four auth screens (`check-email.tsx`, `reset.tsx`, `signup.tsx`, and `verify-email-needed.tsx`) keep a rate limit message after the wait ends (magic.tsx has no wait timer, so it is not affected).
