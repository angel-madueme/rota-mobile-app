# 0026: Password Reset Token Pre-flight Check Endpoint
Status: accepted
Date: 2026-11-20

## Problem
On physical devices, tapping an already-used or expired password reset link navigated the user to the `/reset` screen and rendered the "Choose a new password" form (with new password, confirm password, and submit button). The user only discovered the link was invalid after typing a new password, confirming it, and submitting the form, receiving a `410 TOKEN_USED` error.
Because the server had only `POST /auth/password-reset/confirm` (which atomically consumes the token and updates the user's password) and no read-only validation endpoint, the mobile client had no way to verify token freshness before rendering the password creation form.

In addition, tapping "Open email app" on `/check-email` invoked `Linking.openURL('mailto:')`, which on Android opens an empty email composition draft rather than opening the user's email inbox, creating a confusing user flow.

## Options considered
1. **Status quo (Client-side optimistic rendering)**: Always display the "Choose a new password" form when a token param is present, only failing on submit if the token is already consumed or expired. (Poor user experience: forces the user to fill out a form before finding out the link expired or was already used).
2. **`GET /api/v1/auth/password-reset/check?token=...`**: Provide a read-only query-parameter check endpoint. (Violates security best practices: places high-entropy secrets in query strings, which risk exposure in web server access logs, reverse proxy logs, browser histories, and `Referer` headers).
3. **`POST /api/v1/auth/password-reset/check` with `{ token }` in body**: A read-only pre-flight endpoint that accepts the token in the request body, checks token validity without consuming or updating database records, and returns `200 { data: { valid: true } }` or `410 TOKEN_USED`.

## Choice
Option 3: Add `POST /api/v1/auth/password-reset/check` with body `{ token }`. Also remove the broken "Open email app" button (`mailto:`) from `/check-email`.

## Why
1. **Pre-flight UX Validation**: Allows the mobile `/reset` screen to check token status before displaying the form. If the token is already used, expired, or invalid, the screen immediately renders the `InvalidLink` component with a "Request new link" action, without forcing the user to type new passwords first.
2. **Secret Privacy via POST**: Placing the token in the JSON request body keeps it out of URL query parameters, server access logs, network intermediaries, and `Referer` headers.
3. **Strict Information Boundary**: The endpoint reveals nothing about the user, email address, or token owner. It returns only `{ valid: true }` on success, or `410 TOKEN_USED` ("This link is no longer valid") on invalid, used, expired, or unknown tokens—identical to the error returned by `POST /auth/password-reset/confirm`.
4. **Non-destructive & Read-only**: The check query only reads `OneTimeToken` using `findFirst` and never mutates or consumes the token.
5. **Atomic Confirm Authority**: `POST /auth/password-reset/confirm` remains the atomic, single-use final authority. If a token is consumed concurrently in another window between the check and form submission, the confirm endpoint safely rejects the request with `410 TOKEN_USED`.
6. **Defense in Depth**: Protected with `passwordResetCheckRateLimit` (20 req/hour per IP, failing closed with 503 on Redis outage), `Cache-Control: no-store`, and token redaction across all request logs.

## Consequences
- Added route `POST /api/v1/auth/password-reset/check` to Express auth router.
- Added `passwordResetCheckSchema` to `auth.schema.ts`.
- Added repository method `checkPasswordResetToken` performing a pure read check.
- Added service method `checkPasswordResetToken` returning `{ valid: true }`.
- Added `passwordResetCheckRateLimit` rate limiter with fail-closed behavior on Redis outage.
- Updated `/reset` in mobile app to perform pre-flight check upon mount with a token.
- Removed "Open email app" button and `Linking.openURL('mailto:')` from `/check-email`.
- Added comprehensive server test suite (Section 14 in `auth-phase7.test.ts`) and contract tests in `auth-contract.test.ts`.
- Added mobile unit tests in `app/test/authScreens.test.tsx`.
