# Rota API Contract: Milestone 1 (Authentication, Health & Landing)

> **Status:** As-built specification for Milestone 1.  
> **Source of Truth:** Live server implementation under `server/src/modules/auth/`, `server/src/middleware/`, `server/src/routes/`, and `server/src/lib/`.  
> **Applies to:** Rota Mobile Client (`/app`) and API consumers.  
> **Backend Base Path:** `/api/v1` (API endpoints) and `/l` (permanent web landing pages).

---

## 1. Global Protocols & Envelope Shapes

All JSON endpoints under `/api/v1` adhere to standard response wrappers and header conventions.

### 1.1 Success Envelope
All JSON API endpoints (with the exception of `/api/v1/health`, which is an operational monitoring probe) return data wrapped in a top-level `data` key:

```json
{
  "data": { ... }
}
```

### 1.2 Error Envelope
All error responses return a top-level `error` object with machine-readable `code` and human-readable `message`:

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable explanation of the error."
  }
}
```

Standard Milestone 1 error codes are:
- `VALIDATION_ERROR` (400)
- `UNAUTHENTICATED` (401)
- `TOKEN_REUSED` (401)
- `EMAIL_NOT_VERIFIED` (403)
- `TOKEN_USED` (410)
- `RATE_LIMITED` (429)
- `INTERNAL` (500 or 503)

### 1.3 Client Headers & Request Correlation
- **`X-Request-Id`**: Returned on every response. If the client passes `X-Request-Id` in the request, the server reflects it; otherwise, the server generates a unique `nanoid`. Clients should include this in bug reports or Sentry contexts.
- **`Cache-Control: no-store`**: Sent on all responses that return or revoke security tokens or credentials (`login`, `magic-link/verify`, `refresh`, `logout`, `logout-all`, `password-reset/confirm`, and `/l/*`).
- **`Content-Type`**: `application/json; charset=utf-8` for all API endpoints; `text/html; charset=utf-8` for landing pages; `application/javascript; charset=utf-8` for `/l/landing.js`.
- **Payload Limit**: JSON request bodies are limited to `100kb` (`express.json({ limit: '100kb' })`).

### 1.4 Strict Schema Validation
All request bodies are validated using Zod with `.strict()`. Any payload containing unknown or unexpected fields is immediately rejected with HTTP `400 VALIDATION_ERROR`. Field names must match the exact case documented.

---

## 2. Token Model & Session Architecture

### 2.1 Access Tokens
- **Type**: Short-lived JSON Web Token (JWT) signed with HMAC-SHA256 (`HS256`).
- **Lifetime**: Exactly 15 minutes (`expiresIn: '15m'`).
- **Storage**: Must be stored **strictly** in `expo-secure-store` (PRD FR-AUTH-02, Rule N-10). Never persist in `AsyncStorage` or client-side global state.
- **Payload Claims**:
  ```json
  {
    "sub": "user_id_nanoid",
    "sid": "session_id_nanoid",
    "iat": 1730100000,
    "exp": 1730100900
  }
  ```
- **Client Claims Contract**:
  - `sub`: The authenticated user's ID.
  - `sid`: The current session ID (`AuthSession.id`).
  - The client may inspect expiration (`exp`) to schedule background refresh, but the server remains authoritative.

### 2.2 Refresh Tokens & Rotation
- **Type**: 32-byte cryptographically secure random token, base64url encoded (43 characters).
- **Storage in Database**: **Hash only.** The database stores solely the SHA-256 hash (`tokenHash = sha256(rawToken)`). Plaintext refresh tokens are never persisted on the server.
- **Lifetime**: 30 days (`expiresAt = now + 30 days`, per Decision 0005).
- **Family Architecture**: Each login or token redemption creates an `AuthSession` with a `familyId`. Every subsequent refresh creates the next token in the same session and family.
- **Rotation Rule**: Every call to `POST /api/v1/auth/refresh` consumes the presented token (`usedAt = now`) and issues a fresh refresh token.
- **Client Responsibility**:
  1. The client **must replace** the stored refresh token with the new one immediately upon receipt.
  2. The client **must serialize** refresh calls (only one refresh request in flight at any time). Concurrent calls using the same refresh token trigger reuse detection!

### 2.3 Reuse Detection & Family Revocation
- If an already-used refresh token is presented to `POST /api/v1/auth/refresh`:
  1. The server detects that `usedAt` is not null.
  2. The server revokes the entire session in PostgreSQL (`revokedAt = now`) and marks all unused refresh tokens in the session as used (`usedAt = now`).
  3. The server writes a revocation record to Redis under `revoked:session:<sid>` with a TTL of 960 seconds (15-minute access token lifetime + 60-second clock skew).
  4. The server responds with `401 TOKEN_REUSED` and message `"Token has already been used"`.
- **Client Action on `TOKEN_REUSED`**:
  - The client must immediately purge all stored access and refresh tokens from `expo-secure-store`.
  - The client must clear all persisted query caches.
  - The client must redirect the user to the sign-in screen with an alert indicating the session was terminated for security.

### 2.4 Session Revocation & Middleware Failure Modes
- Active sessions can be terminated via `POST /api/v1/auth/logout` (single device), `POST /api/v1/auth/logout-all` (all devices), or password reset confirmation (`POST /api/v1/auth/password-reset/confirm`).
- Each revoked session ID is stored in Redis under `revoked:session:<sid>` with a 960-second TTL.
- The `requireAuth` middleware verifies the access token JWT signature and queries Redis for `revoked:session:<sid>` on every authenticated request.
- **Redis Outage / Degraded Auth Trade-Off (PRD FR-AUTH-04 & `docs/SECURITY.md`)**:
  - If Redis is offline during an authenticated request, `requireAuth` **fails open** for tokens with valid cryptographic signatures and logs a `DEGRADED_AUTH` warning.
  - Revocation enforcement via Redis resumes as soon as Redis is restored.
  - The database-backed refresh path **never fails open**; invalid or revoked sessions cannot rotate refresh tokens.

---

## 3. Rate Limiting Behavior

Rate limits are enforced in Redis using an atomic Lua script (`checkRateLimit`).

### 3.1 Rate Limit Allocations (PRD Section 12.5)

| Route / Group | Window | Per IP Limit | Per Identity (Email / User) Limit | Redis Failure Policy |
|---|---|---|---|---|
| `POST /api/v1/auth/signup` | 1 hour | 20 requests | 5 requests per email | **Fail closed (503)** |
| `POST /api/v1/auth/login` | 15 minutes | 10 requests | 5 requests per email | **Fail closed (503)** |
| `POST /api/v1/auth/magic-link` | 1 hour | 20 requests | 5 requests per email | **Fail closed (503)** |
| `POST /api/v1/auth/password-reset/request` | 1 hour | 20 requests | 5 requests per email | **Fail closed (503)** |
| Authenticated User (`authChain`) | 1 minute | — | 600 requests per `userId` | Fail open |
| General Global Middleware | 1 minute | 300 requests | — | Fail open |

*Note: `POST /api/v1/auth/magic-link/verify` and `POST /api/v1/auth/password-reset/confirm` rely on the global IP limiter (300 req/min) and the high entropy of 256-bit secret tokens.*

### 3.2 Client Response on Rate Limiting
- **HTTP Status**: `429 Too Many Requests`.
- **Response Header**: `Retry-After: <seconds>` (indicates remaining TTL until the window resets).
- **Body**:
  - IP limit exceeded:
    ```json
    {
      "error": {
        "code": "RATE_LIMITED",
        "message": "Too many requests from this IP. Please try again later."
      }
    }
    ```
  - Account limit exceeded:
    ```json
    {
      "error": {
        "code": "RATE_LIMITED",
        "message": "Too many requests for this account. Please try again later."
      }
    }
    ```

### 3.3 Client Response on Rate Limiter Failure (Fail-Closed)
When Redis is down during sign-up, login, magic-link request, or password-reset request:
- **HTTP Status**: `503 Service Unavailable`.
- **Body**:
  ```json
  {
    "error": {
      "code": "INTERNAL",
      "message": "Service temporarily unavailable"
    }
  }
  ```

---

## 4. Client Error Handling Matrix

This table maps every error code to the exact client behavior required by the PRD and architectural decisions:

| Error Code | HTTP Status | Context / Trigger | Required App Behavior | Authoritative Reference |
|---|---|---|---|---|
| `VALIDATION_ERROR` | 400 | Invalid email, short password (<10 chars), unknown fields, missing required fields | Display inline validation error message next to relevant field. Keep user input. Show password checklist. | PRD Section 8.1 (FR-AUTH-01) |
| `UNAUTHENTICATED` | 401 | Invalid credentials on `POST /login` ("Email or password is incorrect") | Display error banner "Email or password is incorrect". Clear password input; retain email. | PRD Section 8.1 (FR-AUTH-01) |
| `UNAUTHENTICATED` | 401 | Missing, malformed, or expired access token on protected routes | Trigger token refresh via `POST /auth/refresh`. If refresh fails, clear tokens from `expo-secure-store` and navigate to sign-in screen. | PRD Section 8.1 (FR-AUTH-02, FR-AUTH-03) |
| `UNAUTHENTICATED` | 401 | Unknown, expired, or revoked refresh token on `POST /auth/refresh` | Delete stored tokens from `expo-secure-store`, clear cache, navigate to sign-in screen. | PRD Section 8.1 (FR-AUTH-02, FR-AUTH-03) |
| `TOKEN_REUSED` | 401 | Already-used refresh token submitted to `POST /auth/refresh` | Immediate family revocation. Purge tokens from `expo-secure-store`, clear query cache, route to sign-in screen with security alert. | PRD Section 8.1 (FR-AUTH-03) |
| `EMAIL_NOT_VERIFIED` | 403 | Correct password submitted on account where `emailVerifiedAt` is null | Navigate user to "Verify Email" screen with email prefilled; show "Email me a sign-in link" action. | PRD Section 8.1 (FR-AUTH-01, FR-AUTH-07) |
| `TOKEN_USED` | 410 | Token on `magic-link/verify` or `password-reset/confirm` is used, expired, unknown, or wrong type | Display "This link is no longer valid". Provide button to request a new link. | PRD Section 8.1 (FR-AUTH-01, FR-AUTH-05, v1.4) |
| `RATE_LIMITED` | 429 | IP or identity threshold exceeded | Display "Too many requests. Please try again in X seconds" based on `Retry-After`. Disable submit button until delay elapses. | PRD Section 12.5 (FR-SYS-05) |
| `INTERNAL` | 503 | Redis unreachable on fail-closed auth route | Display "Service temporarily unavailable. Please try again shortly" banner. Allow user to retry. | Decision 0021, PRD Section 12.5 |
| `INTERNAL` | 500 | Unhandled database or runtime exception | Display generic error banner ("An unexpected error occurred"). Not specified further in PRD. | PRD Section 11 |

---

## 5. Detailed Endpoint Specifications

### 5.1 POST `/api/v1/auth/signup`
Creates a new unverified user account and queues a verification email with a one-time token. If the email already exists, no second account is created, no error is returned, and a notification email is queued.

- **Bearer Token Required**: No.
- **Request Headers**:
  - `Content-Type: application/json`
  - Optional: `X-Request-Id: <string>`
- **Request Body**:
  ```json
  {
    "email": "user@example.com",
    "password": "SecretPassword123"
  }
  ```
  - `email` (string, required): Valid email format, trimmed, lowercased, max 255 chars.
  - `password` (string, required): Min 10 chars, max 128 chars.
  - Schema is `.strict()`.
- **Success Response**:
  - **Status**: `200 OK`
  - **Body**:
    ```json
    {
      "data": {
        "message": "Check your email"
      }
    }
    ```
- **Error Responses**:
  - `400 VALIDATION_ERROR`: Missing email/password, email invalid, password < 10 chars or > 128 chars, or unexpected fields present.
  - `429 RATE_LIMITED`: Exceeded 20 requests/hr per IP or 5 requests/hr per email.
  - `503 INTERNAL`: Redis offline (fail closed).
  - `500 INTERNAL`: Unhandled server/database error.
- **Response Headers**: `X-Request-Id`.
- **Verification Evidence**: Tested in `server/test/auth-signup.test.ts`.

---

### 5.2 POST `/api/v1/auth/login`
Authenticates with email and password. Generates an `AuthSession`, issues a 15-minute access token and a 30-day refresh token.

- **Bearer Token Required**: No.
- **Request Headers**:
  - `Content-Type: application/json`
  - Optional: `X-Request-Id: <string>`
- **Request Body**:
  ```json
  {
    "email": "user@example.com",
    "password": "SecretPassword123",
    "deviceId": "android-device-uuid-1234"
  }
  ```
  - `email` (string, required): Valid email format, trimmed, lowercased, max 255 chars.
  - `password` (string, required): Min 1 char, max 128 chars.
  - `deviceId` (string, optional): Client device identifier, max 255 chars.
  - Schema is `.strict()`.
- **Success Response**:
  - **Status**: `200 OK`
  - **Headers**: `Cache-Control: no-store`, `X-Request-Id`
  - **Body**:
    ```json
    {
      "data": {
        "accessToken": "<jwt_string>",
        "refreshToken": "<base64url_string>",
        "user": {
          "id": "<user_nanoid>",
          "email": "user@example.com"
        }
      }
    }
    ```
- **Error Responses**:
  - `400 VALIDATION_ERROR`: Invalid format, empty password, or unrecognized fields.
  - `401 UNAUTHENTICATED`: `"Email or password is incorrect"` (returned identically for non-existent users and wrong passwords via constant-time comparison).
  - `403 EMAIL_NOT_VERIFIED`: `"Please verify your email before logging in"` (returned only when password matches but email has not been verified).
  - `429 RATE_LIMITED`: Exceeded 10 requests/15min per IP or 5 requests/15min per email.
  - `503 INTERNAL`: Redis offline (fail closed).
- **Verification Evidence**: Tested in `server/test/auth-phase4.test.ts`.

---

### 5.3 POST `/api/v1/auth/magic-link`
Requests a 15-minute single-use magic login link. Invalidates any previous unused magic link tokens for the user and queues the email. Returns an identical success message whether the user exists or not.

- **Bearer Token Required**: No.
- **Request Headers**:
  - `Content-Type: application/json`
  - Optional: `X-Request-Id: <string>`
- **Request Body**:
  ```json
  {
    "email": "user@example.com"
  }
  ```
  - `email` (string, required): Valid email, trimmed, lowercased, max 255 chars.
  - Schema is `.strict()`.
- **Success Response**:
  - **Status**: `200 OK`
  - **Body**:
    ```json
    {
      "data": {
        "message": "Check your email"
      }
    }
    ```
- **Error Responses**:
  - `400 VALIDATION_ERROR`: Invalid email format or unrecognized fields.
  - `429 RATE_LIMITED`: Exceeded 20 requests/hr per IP or 5 requests/hr per email.
  - `503 INTERNAL`: Redis offline (fail closed).
- **Verification Evidence**: Tested in `server/test/auth-phase4.test.ts`.

---

### 5.4 POST `/api/v1/auth/magic-link/verify`
Redeems a one-time token of type `MAGIC` or `VERIFY_EMAIL` (Decision 0002). Atomically claims the token, marks `emailVerifiedAt` if not already set, creates an `AuthSession`, and issues access and refresh tokens.

- **Bearer Token Required**: No.
- **Request Headers**:
  - `Content-Type: application/json`
  - Optional: `X-Request-Id: <string>`
- **Request Body**:
  ```json
  {
    "token": "43_character_base64url_token",
    "deviceId": "android-device-uuid-1234"
  }
  ```
  - `token` (string, required): Min 1 char, max 500 chars.
  - `deviceId` (string, optional): Max 255 chars.
  - Schema is `.strict()`.
- **Success Response**:
  - **Status**: `200 OK`
  - **Headers**: `Cache-Control: no-store`, `X-Request-Id`
  - **Body**:
    ```json
    {
      "data": {
        "accessToken": "<jwt_string>",
        "refreshToken": "<base64url_string>",
        "user": {
          "id": "<user_nanoid>",
          "email": "user@example.com"
        }
      }
    }
    ```
- **Error Responses**:
  - `400 VALIDATION_ERROR`: Missing token or unrecognized fields.
  - `410 TOKEN_USED`: `"This link is no longer valid"` (returned for already used tokens, expired tokens >15m, non-existent tokens, or tokens of type `RESET`).
  - `429 RATE_LIMITED`: General IP rate limit exceeded (300 req/min).
- **Verification Evidence**: Tested in `server/test/auth-phase4.test.ts`.

---

### 5.5 POST `/api/v1/auth/refresh`
Rotates an existing refresh token. Consumes the presented token and issues a new access token and refresh token in the same session and family.

- **Bearer Token Required**: No (refresh token passed in body).
- **Request Headers**:
  - `Content-Type: application/json`
  - Optional: `X-Request-Id: <string>`
- **Request Body**:
  ```json
  {
    "refreshToken": "43_character_base64url_token"
  }
  ```
  - `refreshToken` (string, required): Min 1 char, max 500 chars.
  - Schema is `.strict()`.
- **Success Response**:
  - **Status**: `200 OK`
  - **Headers**: `Cache-Control: no-store`, `X-Request-Id`
  - **Body**:
    ```json
    {
      "data": {
        "accessToken": "<jwt_string>",
        "refreshToken": "<base64url_string>"
      }
    }
    ```
- **Error Responses**:
  - `400 VALIDATION_ERROR`: Missing `refreshToken` or extra fields present.
  - `401 UNAUTHENTICATED`: `"Invalid or expired refresh token"` (token unknown, expired past 30 days, or belonging to a session that was already revoked).
  - `401 TOKEN_REUSED`: `"Token has already been used"` (token was previously consumed; triggers revocation of all tokens in family and session).
  - `429 RATE_LIMITED`: General IP rate limit exceeded (300 req/min).
- **Verification Evidence**: Tested in `server/test/auth-phase5.test.ts`.

---

### 5.6 POST `/api/v1/auth/logout`
Revokes the single device session identified by the bearer access token. Sets `revokedAt` on the `AuthSession` in PostgreSQL, invalidates unused refresh tokens in that session, and writes `revoked:session:<sid>` to Redis.

- **Bearer Token Required**: **Yes** (`Authorization: Bearer <accessToken>`).
- **Request Headers**:
  - `Authorization: Bearer <accessToken>`
  - Optional: `X-Request-Id: <string>`
- **Request Body**: None (any body ignored).
- **Success Response**:
  - **Status**: `200 OK`
  - **Headers**: `Cache-Control: no-store`, `X-Request-Id`
  - **Body**:
    ```json
    {
      "data": {
        "message": "Logged out"
      }
    }
    ```
- **Error Responses**:
  - `401 UNAUTHENTICATED`: `"Authentication required"` (missing/malformed Bearer header), `"Invalid or expired access token"` (invalid signature, expired >15m), or `"Session has been revoked"` (session in Redis revocation set).
  - `429 RATE_LIMITED`: Exceeded 600 req/min per user limit.
- **Verification Evidence**: Tested in `server/test/auth-phase6.test.ts`.

---

### 5.7 POST `/api/v1/auth/logout-all`
Revokes **all active device sessions** for the authenticated user. Sets `revokedAt` on all user sessions in PostgreSQL, invalidates all unused refresh tokens for that user, and writes each session ID to Redis with a 960-second TTL.

- **Bearer Token Required**: **Yes** (`Authorization: Bearer <accessToken>`).
- **Request Headers**:
  - `Authorization: Bearer <accessToken>`
  - Optional: `X-Request-Id: <string>`
- **Request Body**: None (any body ignored).
- **Success Response**:
  - **Status**: `200 OK`
  - **Headers**: `Cache-Control: no-store`, `X-Request-Id`
  - **Body**:
    ```json
    {
      "data": {
        "message": "Logged out of all devices"
      }
    }
    ```
- **Error Responses**:
  - `401 UNAUTHENTICATED`: Missing, invalid, expired, or revoked access token.
  - `429 RATE_LIMITED`: Exceeded 600 req/min per user limit.
- **Verification Evidence**: Tested in `server/test/auth-phase6.test.ts`.

---

### 5.8 POST `/api/v1/auth/password-reset/request`
Requests a 30-minute single-use password reset link. Invalidates previous unused reset tokens for the user and queues a reset email. Returns an identical response if the email does not exist.

- **Bearer Token Required**: No.
- **Request Headers**:
  - `Content-Type: application/json`
  - Optional: `X-Request-Id: <string>`
- **Request Body**:
  ```json
  {
    "email": "user@example.com"
  }
  ```
  - `email` (string, required): Valid email, trimmed, lowercased, max 255 chars.
  - Schema is `.strict()`.
- **Success Response**:
  - **Status**: `200 OK`
  - **Body**:
    ```json
    {
      "data": {
        "message": "Check your email"
      }
    }
    ```
- **Error Responses**:
  - `400 VALIDATION_ERROR`: Invalid email format or unrecognized fields.
  - `429 RATE_LIMITED`: Exceeded 20 requests/hr per IP or 5 requests/hr per email.
  - `503 INTERNAL`: Redis offline (fail closed).
- **Verification Evidence**: Tested in `server/test/auth-phase7.test.ts`.

---

### 5.9 POST `/api/v1/auth/password-reset/confirm`
Redeems a `RESET` token and sets a new password. Validates password policy before claiming the token. Atomically updates password hash, invalidates the token, and revokes **all active sessions** for the user. Does not log the user in.

- **Bearer Token Required**: No.
- **Request Headers**:
  - `Content-Type: application/json`
  - Optional: `X-Request-Id: <string>`
- **Request Body**:
  ```json
  {
    "token": "43_character_base64url_token",
    "password": "NewSecretPassword123"
  }
  ```
  - `token` (string, required): Min 1 char, max 500 chars.
  - `password` (string, required): Min 10 chars, max 128 chars.
  - Schema is `.strict()`.
- **Success Response**:
  - **Status**: `200 OK`
  - **Headers**: `Cache-Control: no-store`, `X-Request-Id`
  - **Body**:
    ```json
    {
      "data": {
        "message": "Password has been reset"
      }
    }
    ```
- **Error Responses**:
  - `400 VALIDATION_ERROR`: Password < 10 chars, password > 128 chars, missing token, or unrecognized fields. *(Note: If validation fails, the token is not consumed and can be reused).*
  - `410 TOKEN_USED`: `"This link is no longer valid"` (token already used, expired > 30m, non-existent, or of wrong type such as `MAGIC` or `VERIFY_EMAIL`).
  - `429 RATE_LIMITED`: General IP rate limit exceeded (300 req/min).
- **Verification Evidence**: Tested in `server/test/auth-phase7.test.ts`.

---

### 5.10 GET `/api/v1/health` (and GET `/health`)
System health and readiness probe checking PostgreSQL connections (global and both shards) and Redis.

- **Bearer Token Required**: No.
- **Request Headers**: Optional `X-Request-Id: <string>`.
- **Success Response**:
  - **Status**: `200 OK` (when all dependencies pass)
  - **Body**:
    ```json
    {
      "status": "ok",
      "checks": {
        "database": {
          "global": "ok",
          "shard0": "ok",
          "shard1": "ok"
        },
        "redis": "ok"
      }
    }
    ```
- **Degraded Response**:
  - **Status**: `503 Service Unavailable` (when any check fails or exceeds 3000ms timeout)
  - **Body**:
    ```json
    {
      "status": "degraded",
      "checks": {
        "database": {
          "global": "ok" | "fail",
          "shard0": "ok" | "fail",
          "shard1": "ok" | "fail"
        },
        "redis": "ok" | "fail"
      }
    }
    ```
- **Response Headers**: `X-Request-Id`.
- **Note**: Does not use the `{ data }` envelope.
- **Verification Evidence**: Tested in `server/test/health.test.ts`.

---

### 5.11 Landing Pages: GET `/l/magic` & GET `/l/reset`
Permanent HTTPS landing pages for deep linking into the mobile app from emailed links.

- **Bearer Token Required**: No.
- **Query Parameters**:
  - `token` (optional string): Matching pattern `^[A-Za-z0-9_-]{1,128}$`. Oversized or invalid tokens are dropped.
- **Success Response**:
  - **Status**: `200 OK`
  - **Content-Type**: `text/html; charset=utf-8`
  - **Security Headers**:
    - `Cache-Control: no-store`
    - `Referrer-Policy: no-referrer`
    - `X-Robots-Tag: noindex`
    - `Content-Security-Policy: script-src 'self'`
    - `X-Request-Id`
- **Redirect Behavior (Client Script `/l/landing.js`)**:
  - `/l/magic` with valid token $\rightarrow$ Redirects to `rota://magic?token=<encoded_token>`.
  - `/l/magic` without token or with invalid token (Decision 0022) $\rightarrow$ Redirects to `rota://login`.
  - `/l/reset` with valid token $\rightarrow$ Redirects to `rota://reset?token=<encoded_token>`.
  - `/l/reset` without token $\rightarrow$ Redirects to `rota://reset`.
  - Visible **Open Rota** button with matching `href`.
  - Fallback message (*"If nothing happens, the Rota app may not be installed on this phone"*) revealed after a 2-second delay if the browser remains visible (Decision 0017, PRD FR-LINK-01).
  - The token is **never reflected** in the response HTML.
- **Verification Evidence**: Tested in `server/test/landing.test.ts`.

---

## 6. Test Coverage and Untested Items

### 6.1 Confirmed Tested Scenarios
The following scenarios are verified by automated tests in `server/test/`:
- **Sign-up (`auth-signup.test.ts`)**: Normal user creation, identical response for duplicate email, email normalization (trim/lowercase), password < 10 chars rejection (400), email rate limit (429), secret redaction from logs, SMTP delivery failure resilience.
- **Login & Magic Link (`auth-phase4.test.ts`)**: Successful login, token hashing, wrong password constant timing (401), unknown email (401), unverified email rejection (403), magic link request and silent handling of unknown email, magic link single redemption, concurrent double redemption race (exactly one wins), expired token redemption (410), wrong token type rejection (RESET token on magic link verify $\rightarrow$ 410), `VERIFY_EMAIL` token redemption setting `emailVerifiedAt` (Decision 0002), old magic token invalidation, login and magic link rate limits (429), transaction rollback atomicity.
- **Refresh & Reuse Detection (`auth-phase5.test.ts`)**: Successful refresh rotation with new token issuance, token reuse detection revoking family (401 `TOKEN_REUSED`), concurrent refresh race condition (one wins, second gets 401 `TOKEN_REUSED`), expired refresh token (401 generic), unknown refresh token (401 generic), revoked-session token (401 generic), Redis revocation key existence with 960s TTL, rejection of missing/extra fields with 400 `VALIDATION_ERROR`, Redis failure resilience during revocation.
- **Auth Middleware & Logout (`auth-phase6.test.ts`)**: Valid access token passing through `requireAuth`, missing `Authorization` header (401), malformed header (401), expired access token (401), wrong signing secret (401), `alg: none` rejection (401), token in Redis revocation set rejection (401), single-session logout (`POST /auth/logout`), all-session logout (`POST /auth/logout-all`), Redis downtime fail-open with `DEGRADED_AUTH` warning, per-user rate limiting (600 req/min).
- **Password Reset (`auth-phase7.test.ts`)**: Reset request for known and unknown email, reset confirm updating password and allowing login, session revocation across devices, second confirm with same token returning 410 `TOKEN_USED`, expired token returning 410, wrong token type rejection (`MAGIC` or `VERIFY_EMAIL` on reset confirm $\rightarrow$ 410), weak password validation without consuming token, concurrent confirm race condition, reset rate limit (429), Redis write failure resilience, shared authenticated chain enforcement.
- **Health Probe (`health.test.ts`)**: 200 OK on healthy database and Redis, 503 on database or Redis failure, timeout behavior.
- **Landing Pages (`landing.test.ts`)**: HTML rendering and security headers, no token reflection, XSS protection, trailing slashes, client script logic and Decision 0022 tokenless redirect.

### 6.2 Untested Scenarios (Gaps in Test Suites)
While covered by Zod schemas and middleware logic, the following specific edge-case scenarios lack dedicated test assertions in `server/test/`:
1. **Schema Validation on Auth Entry Endpoints**:
   - `POST /api/v1/auth/signup`: Rejection of malformed email strings (e.g. `not-an-email`) returning 400 `VALIDATION_ERROR`.
   - `POST /api/v1/auth/signup`: Rejection of passwords $> 128$ characters returning 400 `VALIDATION_ERROR`.
   - `POST /api/v1/auth/signup`: Rejection of unrecognized payload keys via `.strict()`.
   - `POST /api/v1/auth/login`: Rejection of malformed email or extra fields returning 400 `VALIDATION_ERROR`.
   - `POST /api/v1/auth/magic-link`: Rejection of invalid email format or extra fields returning 400 `VALIDATION_ERROR`.
   - `POST /api/v1/auth/magic-link/verify`: Rejection of tokens $> 500$ characters or extra fields returning 400 `VALIDATION_ERROR`.
   - `POST /api/v1/auth/password-reset/request`: Rejection of invalid email format or extra fields returning 400 `VALIDATION_ERROR`.
   - `POST /api/v1/auth/password-reset/confirm`: Rejection of tokens $> 500$ characters or extra fields returning 400 `VALIDATION_ERROR`.
2. **Direct Route-Level Redis Fail-Closed Testing**:
   - While `rate-limit.test.ts` proves that `createRateLimiter({ failClosed: true })` returns HTTP 503 on Redis error, there are no route-level integration tests asserting 503 on `POST /api/v1/auth/login`, `POST /api/v1/auth/magic-link`, or `POST /api/v1/auth/password-reset/request` specifically when Redis is offline.
3. **General IP Rate Limit (300 req/min) on Non-Credentialed Routes**:
   - The general 300 req/min limiter on `POST /api/v1/auth/magic-link/verify`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/password-reset/confirm`, `GET /api/v1/health`, and `/l/*` is untested in integration suites.
4. **Request Body Size Limit (100kb)**:
   - Behavior when a client submits a body exceeding 100kb to any auth endpoint is not covered by a test.

---

## 7. Unverified Items

1. **`Cache-Control` Header Omission on Request Endpoints**:
   - `POST /api/v1/auth/signup`, `POST /api/v1/auth/magic-link`, and `POST /api/v1/auth/password-reset/request` do not set `res.setHeader('Cache-Control', 'no-store')` in `auth.routes.ts`, unlike the other 6 auth routes. Although HTTP clients and intermediary proxies do not cache POST responses by default according to RFC 7231, whether this omission was deliberate or an oversight remains unverified against client-side network interceptor behavior.
2. **Interim Email Delivery Failures**:
   - In Milestone 1, email delivery utilizes an in-process queue backed by Node's event loop (Decision 0021). If the SMTP transport fails, the error is logged but the job is not retried, and the API response returns `200 OK` regardless. Full retry logic arrives with BullMQ in Milestone 4.
3. **`deviceId` Persistence**:
   - `deviceId` is accepted by `login` and `magic-link/verify` and stored on `AuthSession.deviceId`, but no device token push notification tables exist yet (scheduled for Milestone 4 under FR-PUSH-01).

---

## 8. Document Linkage Recommendations

To ensure developers and automated agents reference this contract, it should be linked from:
1. [`README.md`](file:///c:/Users/AngelMadueme/Desktop/Rota-mobile-app/README.md): In a new "API Specification" section for monorepo contributors.
2. [`docs/PRD.md`](file:///c:/Users/AngelMadueme/Desktop/Rota-mobile-app/docs/PRD.md): In Section 11 (API Overview & Error Codes) and Section 18 (Milestone 1 Definition of Done).
3. [`.agents/rules/mobile-app.md`](file:///c:/Users/AngelMadueme/Desktop/Rota-mobile-app/.agents/rules/mobile-app.md): As the source of truth for Phase 10 mobile client screen implementations and TanStack Query API hooks.
4. [`.agents/rules/backend-architecture.md`](file:///c:/Users/AngelMadueme/Desktop/Rota-mobile-app/.agents/rules/backend-architecture.md): In Section 7 (Errors and Responses) as the baseline for response envelope and error code conventions.
5. Future `docs/ARCHITECTURE.md`: Under Section 12 (Backend Standard) upon Milestone 7 delivery.
