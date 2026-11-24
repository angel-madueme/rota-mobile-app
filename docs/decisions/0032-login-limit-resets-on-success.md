# 0032: Login Rate Limit Counter Resets on Successful Login

Status: accepted  
Date: 2026-11-23  

## Context and Problem
The login endpoint (`POST /api/v1/auth/login`) applies two layers of rate limiting to protect against brute force and credential stuffing attacks (PRD §12.5 / FR-SYS-05, Decision 0021):
1. **Per-IP Rate Limit**: 10 attempts per 15 minutes (900 seconds) keyed on client IP (`ratelimit:ip:login:<ip>`).
2. **Per-Email Rate Limit**: 5 attempts per 15 minutes (900 seconds) keyed on normalized email (`ratelimit:id:login:<email>`).

Previously, both rate limit middleware counters were incremented unconditionally before the request handler executed or password verification took place. Under this configuration, every request—including successful logins—counted toward the 5-attempt limit. 

In real-world mobile usage, a legitimate user signing in multiple times within 15 minutes (e.g., verifying links, switching testing scenarios, or logging in across sessions) was locked out after 5 total attempts, receiving a 429 `RATE_LIMITED` error despite never entering an incorrect password.

## Requirement Change
Angel approved a requirement change to PRD §12.5 (FR-SYS-05) and `.agents/rules/security.md` §6:
The per-email login rate limit must effectively count failed attempts only. A successful login resets the per-email failure counter, preventing real users from being locked out by their own successful authentications.

## Solution

### 1. Per-Email Counter Reset
- Implemented `resetRateLimitIdentity(endpointGroup, identifier, redisClient)` in `server/src/lib/rateLimit.ts`.
- The helper normalizes the identifier with `normalizeIdentifier` (`email.trim().toLowerCase().slice(0, 254)`) and deletes the Redis key `ratelimit:id:<endpointGroup>:<normalizedId>`.
- In `server/src/modules/auth/auth.service.ts`, `resetRateLimitIdentity('login', email, this.redisClient)` is called exclusively after:
  - User lookup succeeds and password hash exists.
  - Password verification against bcrypt succeeds.
  - Email verification check passes (`emailVerifiedAt` is present).
  - Session tokens are generated.
- **Fail-Safe / Best-Effort**: The counter reset is wrapped in a `try...catch` block. If Redis key deletion fails, the login still succeeds (tokens are returned) and a generic warning event `{ event: 'login_rate_limit_reset_failed' }` is logged without exposing emails, passwords, or tokens.

### 2. What Stays the Same
- **Per-IP Rate Limit Unchanged**: The IP limiter strictly counts every request (10 attempts per 15 minutes per IP), successful or failed, with no reset. This ensures attackers cannot bypass IP throttling by interspersing valid logins.
- **Fail-Closed on Limiter Outage**: If Redis is unreachable during the rate-limiting middleware check, the limiter continues to fail closed (returning 503 `Service Unavailable`), protecting against brute force during infrastructure degradation.
- **Strict Counter Isolation**:
  - Wrong password (401 `UNAUTHENTICATED`): Counter is NOT reset.
  - Unknown email (401 `UNAUTHENTICATED`): Counter is NOT reset.
  - Unverified email (403 `EMAIL_NOT_VERIFIED`): Counter is NOT reset.
  - Pre-blocked requests (429 `RATE_LIMITED`): Rejected at middleware before reaching auth handler; sending correct credentials cannot bypass or reset an active lockout.
- **Other Endpoints Untouched**: `signup`, `magic-link`, `password-reset/request`, and `password-reset/confirm` rate limit configurations and rules remain unchanged.

### 3. Client UI Enhancements
- Created a pure utility `formatRetryAfter` (`app/src/lib/formatRetryAfter.ts`) that converts `Retry-After` seconds into human-readable text:
  - Under 60 seconds: `"N seconds"` (or `"1 second"`).
  - 60 seconds and above: rounded UP to the nearest minute: `"N minutes"` (or `"1 minute"`), preventing users from retrying prematurely before the server lockout window elapses.
- Updated the 429 error alert on the login screen to: `"Too many attempts. Try again in N minutes."` (or `"N seconds"`), while preserving the button's second-by-second countdown.

## Security Considerations & Open Risk
- **Brute Force Protection Preserved**: An attacker attempting to guess passwords for an account is still locked out after 5 consecutive failed attempts for 15 minutes. Resetting occurs only upon presentation of valid credentials for an active, verified account.
- **Open Risk (Carrier CGNAT / Shared Mobile IPs)**: The per-IP limit of 10 requests per 15 minutes counts all attempts unconditionally. On mobile carrier networks using Carrier-Grade NAT (CGNAT) or corporate Wi-Fi where hundreds of devices share a public IPv4 address, multiple users signing in simultaneously may consume the shared IP quota. While necessary to prevent distributed credential stuffing without CAPTCHA, this limit may require tuning or IP reputation heuristics in future production milestones if carrier false-positives arise.

*Note: Window later changed to 10 minutes, see decision 0033.*
