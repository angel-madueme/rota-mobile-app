# 0033: Login Rate Limit Window Reduced from 15 to 10 Minutes

Status: accepted  
Date: 2026-11-24  

## Context and Problem
The login endpoint (`POST /api/v1/auth/login`) applies two layers of rate limiting to protect against brute-force and credential stuffing attacks (PRD §12.5 / FR-SYS-05, Decision 0021, Decision 0032):
1. **Per-IP Rate Limit**: 10 attempts per window keyed on client IP (`ratelimit:ip:login:<ip>`).
2. **Per-Email Rate Limit**: 5 failed attempts per window keyed on normalized email (`ratelimit:id:login:<email>`), where a successful login resets the email counter (Decision 0032).

Previously, the window duration was 15 minutes (900 seconds) for both limiters.

In real-world mobile usage, Rota is a shift scheduling app for restaurant, clinic, and retail staff, not a high-risk banking or crypto application. A 15-minute lockout for staff who mistyped or forgot their password on shift is unnecessarily punishing and disruptive to workplace operations.

## Decision
1. **Reduce Login Window to 10 Minutes (600 Seconds)**:
   - The login rate limit window for both per-IP and per-email limiters is reduced from 15 minutes (900s) to 10 minutes (600s).
   - Attempt thresholds remain unchanged: 10 attempts per IP (every attempt counts) and 5 failed attempts per email.
   - Successful logins continue to reset the per-email failure counter (Decision 0032).
   - If Redis is down, login continues to fail closed (503 `Service Unavailable`) per Decision 0021.
2. **Auto-Clear 429 Error Banner on Login Screen**:
   - On the mobile login screen (`app/src/app/login.tsx`), the "Too many attempts" rate limit alert is derived from `cooldown > 0`.
   - When the countdown reaches 0, the error banner automatically disappears without requiring user input or screen interaction, at the exact same moment the submit button returns to its active ("Log in", enabled) state.
   - 401 unauthenticated errors (e.g. incorrect password) remain unaffected and are not cleared on timer expiration.

## Why
- **Appropriate Threat Model**: Rota's risk profile does not warrant bank-grade 15-minute or multi-hour account lockouts. A 10-minute lockout (600s) provides robust protection against automated brute-force attacks (5 failed attempts per 10 minutes per email, 10 attempts per 10 minutes per IP) while significantly reducing downtime and frustration for real workers trying to access their schedules.
- **Improved User Experience**: Allowing staff to retry 5 minutes sooner strikes the right balance between security and usability. Auto-clearing the lockout alert on the app when the cooldown expires eliminates lingering, stale error notices and clearly signals to the user that they may immediately attempt to sign in again.

## What Stays the Same
- **Other Endpoints Untouched**: `signup`, `magic-link`, `password-reset/request`, and `password-reset/check` rate limit configurations and rules (e.g. 1-hour windows) remain unchanged.
- **Per-IP Counting Unchanged**: Every attempt (success or failure) continues to count against the IP quota to throttle automated scanners.
- **Fail-Closed Policy Unchanged**: Redis outage during login continues to return 503 per Decision 0021.

## Consequences
- `server/src/middleware/rateLimit.ts` sets `LOGIN_RATE_LIMIT_WINDOW_SECONDS = 600`.
- PRD §12.5 (FR-SYS-05) updated to v1.12.
- `.agents/rules/security.md` and `docs/API-CONTRACT.md` updated.
- `app/src/app/login.tsx` derives rate limit messages from cooldown state.
