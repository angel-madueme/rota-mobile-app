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
- `VALIDATION_ERROR` (400 or 413)
- `UNAUTHENTICATED` (401)
- `TOKEN_REUSED` (401)
- `EMAIL_NOT_VERIFIED` (403)
- `TOKEN_USED` (410)
- `RATE_LIMITED` (429)
- `INTERNAL` (500 or 503)

### 1.3 Client Headers & Request Correlation
- **`X-Request-Id`**: Returned on every response. If the client passes `X-Request-Id` in the request matching `^[A-Za-z0-9._-]{1,64}$`, the server reflects it; otherwise, the server generates a new unique `nanoid`. Values exceeding 64 characters or containing disallowed characters (including spaces or HTML/injection markers) are dropped and replaced with a newly generated ID. Clients should include this in bug reports and Sentry contexts.
- **`Cache-Control: no-store`**:
  - **Responses that carry `no-store`**: Configured at router level (`router.use(...)`) on `authRouter`, so it is sent on every response handled by the auth router, as well as HTML landing pages `/l/magic` and `/l/reset`. This includes:
    - All success (`200 OK`) responses across all ten auth endpoints (`signup`, `login`, `magic-link`, `magic-link/verify`, `refresh`, `logout`, `logout-all`, `password-reset/request`, `password-reset/confirm`, `password-reset/check`).
    - All error responses originating within the auth router: `400 VALIDATION_ERROR` (Zod schema validation failures on query, body, or params), `401 UNAUTHENTICATED` (invalid credentials or expired/invalid session), `401 TOKEN_REUSED` (refresh token reuse detected), `403 EMAIL_NOT_VERIFIED` (unverified account login attempt), `410 TOKEN_USED` (expired or already-consumed one-time token), `429 RATE_LIMITED` (auth-specific IP or identity rate limit exceeded), `503 INTERNAL` (Redis down on fail-closed auth route), and `500 INTERNAL` (unhandled server errors within auth handlers).
  - **Responses that do NOT carry `no-store`**: Any error triggered before `authRouter` executes does not pass through the auth router middleware and therefore does not receive the `Cache-Control: no-store` header (Express jumps directly to the global error handler). Specifically:
    - `429 RATE_LIMITED` from the global `generalIpRateLimit` middleware (300 requests/minute per IP, which runs before route matching).
    - `400 VALIDATION_ERROR` from malformed JSON payloads (`express.json()` parser syntax error).
    - `413 VALIDATION_ERROR` from oversized bodies exceeding 100kb (`express.json({ limit: '100kb' })` rejection).
    - Health endpoints (`GET /health` and `GET /api/v1/health`) and static assets (`/l/landing.js`, which sets `public, max-age=86400`).
- **`Content-Type`**: `application/json; charset=utf-8` for all API endpoints; `text/html; charset=utf-8` for landing pages; `application/javascript; charset=utf-8` for `/l/landing.js`.
- **Payload Limit & Malformed JSON**:
  - JSON request bodies are limited to `100kb` (`express.json({ limit: '100kb' })`).
  - A body exceeding 100kb returns HTTP `413` with code `VALIDATION_ERROR` and message `"Request payload too large"`.
  - Malformed JSON returns HTTP `400` with code `VALIDATION_ERROR` and message `"Malformed JSON payload"`. Both adhere strictly to the standard error envelope `{ error: { code, message } }`.

### 1.4 Strict Schema Validation
All request bodies are validated using Zod with `.strict()`. Any payload containing unknown or unexpected fields is immediately rejected with HTTP `400 VALIDATION_ERROR`. Field names must match the exact case documented.

---

## 2. Token Model & Session Architecture

### 2.1 Access Tokens
- **Type**: Short-lived JSON Web Token (JWT) signed with HMAC-SHA256 (`HS256`).
- **Lifetime**: Exactly 15 minutes (`expiresIn: '15m'`, `ACCESS_TOKEN_LIFETIME_SECONDS = 900`).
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
  3. The server writes a revocation record to Redis under `revoked:session:<sid>` with a TTL of 960 seconds (15-minute access token lifetime + 60-second clock skew, `REVOKED_SESSION_TTL_SECONDS = 960`).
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
| `POST /api/v1/auth/login` | 10 minutes | 10 requests (every attempt counts) | 5 failed attempts per email (successful login resets counter) | **Fail closed (503)** |
| `POST /api/v1/auth/magic-link` | 1 hour | 20 requests | 5 requests per email | **Fail closed (503)** |
| `POST /api/v1/auth/password-reset/request` | 1 hour | 20 requests | 5 requests per email | **Fail closed (503)** |
| `POST /api/v1/auth/password-reset/check` | 1 hour | 20 requests | — | **Fail closed (503)** |
| Authenticated User (`authChain`) | 1 minute | — | 600 requests per `userId` | Fail open |
| `GET /api/v1/me` | 1 minute | 300 requests (general middleware) | 600 requests per `userId` | Fail open |
| General Global Middleware | 1 minute | 300 requests | — | Fail open |

*Note: `POST /api/v1/auth/magic-link/verify` and `POST /api/v1/auth/password-reset/confirm` rely on the general IP limiter (300 req/min) and the high entropy of 256-bit secret tokens.*

### 3.2 Client Response on Rate Limiting
`GET /api/v1/me` uses the shared authenticated limit and returns `429 RATE_LIMITED` (too many requests) with `Retry-After` when exceeded.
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

## 4. Client Error Handling Matrix & Client Rules

### 4.1 Client Rules
1. **No Refresh Loops on Auth Routes**: A `401` from `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, or `POST /api/v1/auth/magic-link/verify` never triggers an access token refresh attempt. Token refresh is only triggered by `401 UNAUTHENTICATED` errors on protected resource endpoints (in Milestone 1 the only protected routes are logout and logout-all, and more arrive in later milestones).
2. **Branching on `INTERNAL` (500 vs 503)**: Error code `INTERNAL` covers both unhandled exceptions (HTTP 500) and rate-limiter fail-closed service downtime (HTTP 503). The client must branch on the HTTP status code:
   - On `503`, the client treats it as temporary service unavailability and allows retry.
   - On `500`, the client treats it as an unexpected server error.
3. **Password Reset Does Not Log In**: After successful password reset confirmation (`POST /api/v1/auth/password-reset/confirm`), the response returns only `{ data: { message: "Password has been reset" } }`. The user is not logged in; all active sessions were revoked, and the user must sign in with their new credentials.
4. **Refresh Response Payload**: The refresh response has no user object, so the app stores the user object (id and email) from the login or magic-link/verify response in secure storage and reuses it after a refresh. No /me endpoint exists in Milestone 1.

### 4.2 Client Error Handling Matrix

| Error Code | HTTP Status | Context / Trigger | Quoted PRD / Decision Requirement | Required App Behavior | Proposal |
|---|---|---|---|---|---|
| `VALIDATION_ERROR` | 400 | Invalid email, password breaking any of the 6 rules (length < 10 or > 128 chars, missing uppercase, lowercase, number, symbol, or containing whitespace), malformed JSON, or unrecognized fields | PRD §13 (FR-SEC-03): *"Every request body, query string, and path param is validated with Zod. Unknown fields are rejected. A request that fails validation returns `400 VALIDATION_ERROR` and never reaches business logic."*<br>PRD §8.1 (FR-AUTH-01): *"- AC: Sign-up validates email format and a password policy (min 10 chars, checklist shown in the app)..."* | Display password checklist shown in the app; display inline error on whitespace. | Display inline validation error message next to relevant field; retain user input. |
| `VALIDATION_ERROR` | 413 | JSON request body exceeds 100kb | Not specified in PRD (AGENTS.md §7.2: *"express.json() with a small body size limit."*) | Not specified in PRD | Notify user that the uploaded payload is too large; do not retry without reducing payload size. |
| `UNAUTHENTICATED` | 401 | Invalid credentials on `POST /login` | PRD §8.1 (FR-AUTH-01): *"- AC: Login errors never reveal whether the email exists ("Email or password is incorrect")..."* | Display "Email or password is incorrect" error. | Clear password input; retain email. |
| `UNAUTHENTICATED` | 401 | Expired, invalid, or missing access token on protected routes (in Milestone 1: logout, logout-all) | PRD §8.1 (FR-AUTH-03): *"Access tokens are short-lived JWTs (15 minutes)..."*<br>PRD §8.1 (FR-AUTH-04): *"- AC: After logout-all, an old access token is rejected within one request, not after 15 minutes."*<br>PRD §11: *"Standard error codes: `VALIDATION_ERROR` (400), `UNAUTHENTICATED` (401)..."* | Not specified in PRD | Attempt silent token refresh via `POST /api/v1/auth/refresh`. If refresh fails, delete tokens from `expo-secure-store` and navigate to sign-in screen. |
| `UNAUTHENTICATED` | 401 | Unknown, expired (>30d), or revoked refresh token on `POST /refresh` | PRD §8.1 (FR-AUTH-03): *"Refresh tokens are opaque random strings (lifetime 30 days), stored **hashed**, and **rotated on every use** (decision record 0005)."*<br>PRD §11: *"Standard error codes: `VALIDATION_ERROR` (400), `UNAUTHENTICATED` (401)..."* | Not specified in PRD | Purge stored tokens from `expo-secure-store`, clear query cache, and navigate to sign-in screen. |
| `TOKEN_REUSED` | 401 | Already-used refresh token submitted to `POST /refresh` | PRD §8.1 (FR-AUTH-03): *"- AC: Presenting an already-used refresh token revokes that entire token family (all tokens from that login) and returns `401 TOKEN_REUSED`."* | Not specified in PRD | Immediate family revocation. Purge tokens from `expo-secure-store`, clear persisted query cache, and navigate to sign-in screen with security notice. |
| `EMAIL_NOT_VERIFIED` | 403 | Correct password submitted on account where `emailVerifiedAt` is null | PRD §8.1 (FR-AUTH-01): *"...A correct password on an unverified email returns `403 EMAIL_NOT_VERIFIED`."*<br>PRD §8.1 (FR-AUTH-07): *"Email verification. New password accounts must verify their email before they can log in."* | Not specified in PRD | Navigate user to "Verify Email" screen with email prefilled, offering "Email me a sign-in link" action. |
| `TOKEN_USED` | 410 | One-time token on `magic-link/verify`, `password-reset/confirm`, or `password-reset/check` is used, expired, unknown, or wrong type | PRD §8.1 (FR-AUTH-01, FR-AUTH-05): *"- AC: Expired or unknown one-time tokens return the same `410 TOKEN_USED` with "This link is no longer valid"."*<br>PRD §8.1 (FR-AUTH-05): *"- AC: Using the token invalidates it. Reusing it returns `410 TOKEN_USED`."* | Display "This link is no longer valid". | Provide action to request a new link or return to sign-in. |
| `RATE_LIMITED` | 429 | IP or account rate limit threshold exceeded (for login: 10 attempts per 10 min per IP; 5 failed attempts per 10 min per email, reset on successful login) | PRD §12.5 (FR-SYS-05): *"...Responses are `429 RATE_LIMITED` with a `Retry-After` header."* | Not specified in PRD | Read `Retry-After` header, display retry countdown delay, and temporarily disable submit button. |
| `INTERNAL` | 503 | Redis unreachable on fail-closed route | PRD §12.5 (FR-SYS-05): *"- Failure mode: if Redis is down, login, sign-up, magic link request, password reset request and payment routes fail closed (503), other routes fail open and log a warning..."* | Not specified in PRD | Display temporary service unavailable notice and allow user to retry. |
| `INTERNAL` | 500 | Unhandled database or server runtime exception | PRD §11: *"Standard error codes: `VALIDATION_ERROR` (400)... `INTERNAL` (500)."* | Not specified in PRD | Display generic error notice without exposing server internals. |

---

## 5. Detailed Endpoint Specifications

### 5.1 POST `/api/v1/auth/signup`
Creates a new unverified user account and queues a verification email with a one-time token (expires after 24 hours per FR-AUTH-07). If the email already belongs to a verified account, no second account is created, credentials, tokens, and sessions remain untouched, and an account notice email (`SIGNUP_EXISTING_ACCOUNT`) is queued. If the email already belongs to an unverified account (`emailVerifiedAt` is null), the server atomically replaces `passwordHash` with the new password's hash, invalidates all outstanding `VERIFY_EMAIL` and `MAGIC` tokens (`410 TOKEN_USED`), revokes any sessions and refresh tokens, issues a fresh 24-hour `VERIFY_EMAIL` token, and queues a verification email (Decision 0041). All three cases return the exact same `200 OK` status and `{ "data": { "message": "Check your email" } }` response body.

- **Bearer Token Required**: No.
- **Request Headers**:
  - `Content-Type: application/json`
  - Optional: `X-Request-Id: <string>`
- **Request Body**:
  ```json
  {
    "email": "user@example.com",
    "password": "ValidPassword123!"
  }
  ```
  - `email` (string, required): Valid email format, trimmed, lowercased, max 255 chars.
  - `password` (string, required): Enforces all 6 password rules (Decisions 0027 & 0029): length 10 to 128 chars, at least one uppercase letter (`/[A-Z]/`), one lowercase letter (`/[a-z]/`), one number (`/[0-9]/`), one symbol (`/[^A-Za-z0-9\s]/`), and no whitespace anywhere (`!/\s/.test(password)`). Whitespace is rejected, never silently trimmed.
  - Schema is `.strict()`.
- **Success Response**:
  - **Status**: `200 OK`
  - **Headers**: `Cache-Control: no-store`, `X-Request-Id`
  - **Body**:
    ```json
    {
      "data": {
        "message": "Check your email"
      }
    }
    ```
- **Error Responses**:
  - `400 VALIDATION_ERROR`: Missing email/password, email invalid, password breaks any of the 6 rules, or unexpected fields present. Neither the error response message nor server logs contain the raw password.
  - `413 VALIDATION_ERROR`: Request payload exceeds 100kb.
  - `429 RATE_LIMITED`: Exceeded 20 requests/hr per IP or 5 requests/hr per email.
  - `503 INTERNAL`: Redis offline (fail closed).
  - `500 INTERNAL`: Unhandled server/database error.
- **Response Headers**: `Cache-Control: no-store`, `X-Request-Id`.
- **Verification Evidence**: Tested in `server/test/auth-signup.test.ts` and `server/test/auth-contract.test.ts`.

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
  - `password` (string, required): Min 1 char, max 128 chars. Login enforces **no composition rules and no trimming** (accepts any password from 1 to 128 characters, preserving access for existing accounts). Weak passwords (e.g. `"abc"`) or passwords with spaces return `401 UNAUTHENTICATED`, never `400`.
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
  - `400 VALIDATION_ERROR`: Invalid format, empty password, password > 128 chars, or unrecognized fields.
  - `401 UNAUTHENTICATED`: `"Email or password is incorrect"` (returned identically for non-existent users, wrong passwords, weak passwords, and passwords with spaces via constant-time comparison).
  - `403 EMAIL_NOT_VERIFIED`: `"Please verify your email before logging in"` (returned only when password matches but email has not been verified).
  - `413 VALIDATION_ERROR`: Request payload exceeds 100kb.
  - `429 RATE_LIMITED`: Exceeded 10 attempts/10min per IP (every attempt counts) or 5 failed attempts/10min per email (a successful login resets the email counter).
  - `503 INTERNAL`: Redis offline (fail closed).
- **Response Headers**: `Cache-Control: no-store`, `X-Request-Id`.
- **Verification Evidence**: Tested in `server/test/auth-phase4.test.ts` and `server/test/auth-contract.test.ts`.

---

### 5.3 POST `/api/v1/auth/magic-link`
Requests a 15-minute single-use magic login link (`MAGIC` token expires after 15 minutes per FR-AUTH-01). Invalidates any previous unused magic link tokens for the user and queues the email. Returns an identical success message whether the user exists or not.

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
  - **Headers**: `Cache-Control: no-store`, `X-Request-Id`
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
  - `413 VALIDATION_ERROR`: Request payload exceeds 100kb.
  - `429 RATE_LIMITED`: Exceeded 20 requests/hr per IP or 5 requests/hr per email.
  - `503 INTERNAL`: Redis offline (fail closed).
- **Response Headers**: `Cache-Control: no-store`, `X-Request-Id`.
- **Verification Evidence**: Tested in `server/test/auth-phase4.test.ts` and `server/test/auth-contract.test.ts`.

---

### 5.4 POST `/api/v1/auth/magic-link/verify`
Redeems a one-time token of type `MAGIC` or `VERIFY_EMAIL` (Decision 0002). **`MAGIC` tokens expire after 15 minutes and `VERIFY_EMAIL` tokens after 24 hours.** Atomically claims the token, marks `emailVerifiedAt` if not already set, creates an `AuthSession`, and issues access (15-minute) and refresh (30-day) tokens.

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
  - `400 VALIDATION_ERROR`: Missing token, token > 500 chars, or unrecognized fields.
  - `410 TOKEN_USED`: `"This link is no longer valid"` (returned for already used tokens, expired tokens [`MAGIC` > 15m, `VERIFY_EMAIL` > 24h], non-existent tokens, or tokens of type `RESET`).
  - `413 VALIDATION_ERROR`: Request payload exceeds 100kb.
  - `429 RATE_LIMITED`: General IP rate limit exceeded (300 req/min).
- **Response Headers**: `Cache-Control: no-store`, `X-Request-Id`.
- **Verification Evidence**: Tested in `server/test/auth-phase4.test.ts` and `server/test/auth-contract.test.ts`.

---

### 5.5 POST `/api/v1/auth/refresh`
Rotates an existing refresh token. Consumes the presented token and issues a new 15-minute access token and 30-day refresh token in the same session and family. The refresh response contains only `accessToken` and `refreshToken` (no `user` object).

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
  - `400 VALIDATION_ERROR`: Missing `refreshToken`, token > 500 chars, or extra fields present.
  - `401 UNAUTHENTICATED`: `"Invalid or expired refresh token"` (token unknown, expired past 30 days, or belonging to a session that was already revoked).
  - `401 TOKEN_REUSED`: `"Token has already been used"` (token was previously consumed; triggers revocation of all tokens in family and session).
  - `413 VALIDATION_ERROR`: Request payload exceeds 100kb.
  - `429 RATE_LIMITED`: General IP rate limit exceeded (300 req/min).
- **Response Headers**: `Cache-Control: no-store`, `X-Request-Id`.
- **Verification Evidence**: Tested in `server/test/auth-phase5.test.ts` and `server/test/auth-contract.test.ts`.

---

### 5.6 POST `/api/v1/auth/logout`
Revokes the single device session identified by the bearer access token. Sets `revokedAt` on the `AuthSession` in PostgreSQL, invalidates unused refresh tokens in that session, and writes `revoked:session:<sid>` to Redis with a 960-second TTL.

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
- **Response Headers**: `Cache-Control: no-store`, `X-Request-Id`.
- **Verification Evidence**: Tested in `server/test/auth-phase6.test.ts` and `server/test/auth-contract.test.ts`.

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
  - `401 UNAUTHENTICATED`: Missing, invalid, expired (>15m), or revoked access token.
  - `429 RATE_LIMITED`: Exceeded 600 req/min per user limit.
- **Response Headers**: `Cache-Control: no-store`, `X-Request-Id`.
- **Verification Evidence**: Tested in `server/test/auth-phase6.test.ts` and `server/test/auth-contract.test.ts`.

---

### 5.8 POST `/api/v1/auth/password-reset/request`
Requests a 30-minute single-use password reset link (`RESET` token expires after 30 minutes per FR-AUTH-05). Invalidates previous unused reset tokens for the user and queues a reset email. Returns an identical response if the email does not exist.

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
  - **Headers**: `Cache-Control: no-store`, `X-Request-Id`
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
  - `413 VALIDATION_ERROR`: Request payload exceeds 100kb.
  - `429 RATE_LIMITED`: Exceeded 20 requests/hr per IP or 5 requests/hr per email.
  - `503 INTERNAL`: Redis offline (fail closed).
- **Response Headers**: `Cache-Control: no-store`, `X-Request-Id`.
- **Verification Evidence**: Tested in `server/test/auth-phase7.test.ts` and `server/test/auth-contract.test.ts`.

---

### 5.9 POST `/api/v1/auth/password-reset/confirm`
Redeems a `RESET` token (30-minute expiry) and sets a new password. Validates password policy before claiming the token. Atomically updates password hash, invalidates the token, and revokes **all active sessions** for the user in database and Redis (960s TTL). **Does not log the user in; the user must sign in with their new credentials.**

- **Bearer Token Required**: No.
- **Request Headers**:
  - `Content-Type: application/json`
  - Optional: `X-Request-Id: <string>`
- **Request Body**:
  ```json
  {
    "token": "43_character_base64url_token",
    "password": "ValidPassword123!"
  }
  ```
  - `token` (string, required): Min 1 char, max 500 chars.
  - `password` (string, required): Enforces all 6 password rules (Decisions 0027 & 0029): length 10 to 128 chars, at least one uppercase letter (`/[A-Z]/`), one lowercase letter (`/[a-z]/`), one number (`/[0-9]/`), one symbol (`/[^A-Za-z0-9\s]/`), and no whitespace anywhere (`!/\s/.test(password)`). Whitespace is rejected, never silently trimmed.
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
  - `400 VALIDATION_ERROR`: Password breaks any of the 6 rules, missing token, token > 500 chars, or unrecognized fields. Neither the error message nor server logs contain the raw password. *(Note: If validation fails, the reset token is NOT consumed and can still be used).*
  - `410 TOKEN_USED`: `"This link is no longer valid"` (token already used, expired > 30m, non-existent, or of wrong type such as `MAGIC` or `VERIFY_EMAIL`).
  - `413 VALIDATION_ERROR`: Request payload exceeds 100kb.
  - `429 RATE_LIMITED`: General IP rate limit exceeded (300 req/min).
- **Response Headers**: `Cache-Control: no-store`, `X-Request-Id`.
- **Verification Evidence**: Tested in `server/test/auth-phase7.test.ts` and `server/test/auth-contract.test.ts`.

---

### 5.10 POST `/api/v1/auth/password-reset/check` (Pre-flight Validation)
Read-only pre-flight endpoint that checks whether a password reset token is valid, unused, and unexpired without consuming it (Decision 0026). Allows the mobile client to immediately display an invalid link screen if the token was already used or expired, rather than waiting for password submission.

- **Bearer Token Required**: No.
- **Request Headers**:
  - `Content-Type: application/json`
  - Optional: `X-Request-Id: <string>`
- **Request Body**:
  ```json
  {
    "token": "43_character_base64url_token"
  }
  ```
  - `token` (string, required): Pattern `^[A-Za-z0-9_-]{1,128}$`.
  - Schema is `.strict()`.
- **Success Response**:
  - **Status**: `200 OK`
  - **Headers**: `Cache-Control: no-store`, `X-Request-Id`
  - **Body**:
    ```json
    {
      "data": {
        "valid": true
      }
    }
    ```
- **Error Responses**:
  - `400 VALIDATION_ERROR`: Missing token, token exceeding 128 chars, non-matching pattern, or unrecognized fields.
  - `410 TOKEN_USED`: `"This link is no longer valid"` (token already used, expired > 30m, non-existent, or of wrong type such as `MAGIC` or `VERIFY_EMAIL`).
  - `413 VALIDATION_ERROR`: Request payload exceeds 100kb.
  - `429 RATE_LIMITED`: Rate limit exceeded (20 req/hour per IP).
  - `503 INTERNAL`: Redis offline (fail closed).
- **Response Headers**: `Cache-Control: no-store`, `X-Request-Id`.
- **Verification Evidence**: Tested in `server/test/auth-phase7.test.ts` (Section 14) and `server/test/auth-contract.test.ts`.

---

### 5.11 GET `/api/v1/health` (and GET `/health`)
System health and readiness probe checking PostgreSQL connections (global and both shards) and Redis. The health probe timeout defaults to 3000 ms and can be overridden with the `HEALTH_CHECK_TIMEOUT_MS` environment variable.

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
  - **Status**: `503 Service Unavailable` (when any check fails or exceeds timeout [default 3000ms])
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

### 5.12 Landing Pages: GET `/l/magic` & GET `/l/reset`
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
- **Contract Verification & Regression Suite (`auth-contract.test.ts`, 40 tests)**:
  - Router-level `Cache-Control: no-store` verified on all ten `/api/v1/auth` routes.
  - Table-driven strict schema rejection (`400 VALIDATION_ERROR`) across all seven body-accepting routes (`signup`, `login`, `magic-link`, `magic-link/verify`, `password-reset/request`, `password-reset/confirm`, `password-reset/check`): malformed email, password > 128 characters, token > 500 characters, and unrecognized payload keys.
  - Direct route-level Redis fail-closed integration tests returning `503 INTERNAL` on `signup`, `login`, `magic-link`, `password-reset/request`, and `password-reset/check`.
  - General IP rate limiting (300 req/min) on a live route (`POST /api/v1/auth/magic-link/verify`) verifying that the 301st request returns `429 RATE_LIMITED` with `Retry-After`.
  - Body parser error handling: malformed JSON returns `400 VALIDATION_ERROR` (`"Malformed JSON payload"`), oversized payload (>100kb) returns `413 VALIDATION_ERROR` (`"Request payload too large"`).
  - `X-Request-Id` validation and sanitization against `^[A-Za-z0-9._-]{1,64}$`: valid id reflected, oversized id (>64) regenerated, id with special characters/spaces regenerated.
- **Sign-up (`auth-signup.test.ts` & `signup-unverified-replacement.test.ts`)**: Normal user creation, identical response for duplicate verified and unverified emails, newest-wins replacement for existing unverified accounts (password swap, prior `VERIFY_EMAIL`/`MAGIC` link invalidation, session revocation, transaction rollback atomicity, and `VERIFY_EMAIL` ignore notice copy), verified-account isolation, email normalization (trim/lowercase), password < 10 chars rejection (400), email rate limit (429), secret redaction from logs, SMTP delivery failure resilience.
- **Login & Magic Link (`auth-phase4.test.ts`)**: Successful login, token hashing, wrong password constant timing (401), unknown email (401), unverified email rejection (403), magic link request and silent handling of unknown email, magic link single redemption, concurrent double redemption race (exactly one wins), expired token redemption (410), wrong token type rejection (RESET token on magic link verify $\rightarrow$ 410), `VERIFY_EMAIL` token redemption setting `emailVerifiedAt` (Decision 0002), old magic token invalidation, login and magic link rate limits (429), transaction rollback atomicity.
- **Refresh & Reuse Detection (`auth-phase5.test.ts`)**: Successful refresh rotation with new token issuance, token reuse detection revoking family (401 `TOKEN_REUSED`), concurrent refresh race condition (one wins, second gets 401 `TOKEN_REUSED`), expired refresh token (401 generic), unknown refresh token (401 generic), revoked-session token (401 generic), Redis revocation key existence with 960s TTL, rejection of missing/extra fields with 400 `VALIDATION_ERROR`, Redis failure resilience during revocation.
- **Auth Middleware & Logout (`auth-phase6.test.ts`)**: Valid access token passing through `requireAuth`, missing `Authorization` header (401), malformed header (401), expired access token (401), wrong signing secret (401), `alg: none` rejection (401), token in Redis revocation set rejection (401), single-session logout (`POST /auth/logout`), all-session logout (`POST /auth/logout-all`), Redis downtime fail-open with `DEGRADED_AUTH` warning, per-user rate limiting (600 req/min).
- **Password Reset (`auth-phase7.test.ts`)**: Reset request for known and unknown email, reset confirm updating password and allowing login, session revocation across devices, second confirm with same token returning 410 `TOKEN_USED`, expired token returning 410, wrong token type rejection (`MAGIC` or `VERIFY_EMAIL` on reset confirm $\rightarrow$ 410), weak password validation without consuming token, concurrent confirm race condition, reset rate limit (429), Redis write failure resilience, shared authenticated chain enforcement, read-only token pre-flight check (`POST /password-reset/check`, Decision 0026).
- **Health Probe (`health.test.ts`)**: 200 OK on healthy database and Redis, 503 on database or Redis failure, timeout behavior.
- **Landing Pages (`landing.test.ts`)**: HTML rendering and security headers, no token reflection, XSS protection, trailing slashes, client script logic and Decision 0022 tokenless redirect.

### 6.2 Untested Scenarios (Gaps in Test Suites)
While covered by unit logic and general middleware, the following edge cases lack dedicated test assertions:
1. **General IP Rate Limit (300 req/min) on Health and Landing Routes**:
   - The general 300 req/min limiter is verified on an auth API route (`magic-link/verify`), but has not been directly asserted against `GET /api/v1/health` or `GET /l/*`.

---

## 7. Unverified Items

1. **Interim Email Delivery Failures**:
   - In Milestone 1, email delivery utilizes an in-process queue backed by Node's event loop (Decision 0021). If the SMTP transport fails, the error is logged but the job is not retried, and the API response returns `200 OK` regardless. Full retry logic arrives with BullMQ in Milestone 4.
2. **`deviceId` Persistence**:
   - `deviceId` is accepted by `login` and `magic-link/verify` and stored on `AuthSession.deviceId`, but no device token push notification tables exist yet (scheduled for Milestone 4 under FR-PUSH-01).

---

## 8. Document Linkage Recommendations

To ensure developers and automated agents reference this contract, it should be linked from:
1. [`README.md`](file:///c:/Users/AngelMadueme/Desktop/Rota-mobile-app/README.md): In a "Documentation" section for monorepo contributors.
2. [`docs/PRD.md`](file:///c:/Users/AngelMadueme/Desktop/Rota-mobile-app/docs/PRD.md): In Section 11 (API Overview & Error Codes) and Section 18 (Milestone 1 Definition of Done).
3. [`.agents/rules/mobile-app.md`](file:///c:/Users/AngelMadueme/Desktop/Rota-mobile-app/.agents/rules/mobile-app.md): As the source of truth for Phase 10 mobile client screen implementations and TanStack Query API hooks.
4. [`.agents/rules/backend-architecture.md`](file:///c:/Users/AngelMadueme/Desktop/Rota-mobile-app/.agents/rules/backend-architecture.md): In Section 7 (Errors and Responses) as the baseline for response envelope and error code conventions.
5. Future `docs/ARCHITECTURE.md`: Under Section 12 (Backend Standard) upon Milestone 7 delivery.

---

## 9. Milestone 2: Teams, Roles & Memberships

### 9.1 Team Context & Authorization Model
All team-scoped endpoints live strictly under `/api/v1/teams/:teamId/...`. The `teamId` path parameter is the sole source of truth; request bodies are never trusted for team identity.

Every request to a team-scoped route executes the team context pipeline:
1. `requireAuth`: Validates short-lived JWT access token and verifies session is not in Redis revocation set.
2. `validateParams(teamIdParamSchema)`: Validates that `:teamId` is a non-empty string using Zod.
3. `requireTeamContext`: Loads the caller's membership from the primary global database (`rota_global`).
   - If the caller is not a member of `:teamId` (or if `:teamId` does not exist), the server responds with HTTP `404 NOT_FOUND` (`{ error: { code: "NOT_FOUND", message: "Team not found" } }`). The server never returns `403` to a non-member, ensuring team existence is never leaked (PRD FR-PERM-02, Rule N-05).
   - Membership is **never cached**; deleting or changing a membership immediately affects the subsequent request (Rule N-13).
4. `requireRole(minimumRole)`: Enforces role hierarchy `OWNER` (3) > `MANAGER` (2) > `STAFF` (1). If the caller's role is below the endpoint's minimum required role, returns HTTP `403 FORBIDDEN` (`{ error: { code: "FORBIDDEN", message: "Insufficient permissions" } }`).

### 9.2 Endpoints Specification

#### 1. `POST /api/v1/teams`
Creates a new team and assigns the caller as `OWNER`.
- **Minimum Role**: Any authenticated user with a verified email (PRD FR-TEAM-01, FR-AUTH-07).
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Request Body** (`application/json`):
  ```json
  {
    "name": "Harbour Street Café",
    "timeZone": "Europe/London"
  }
  ```
  - `name`: String, 2 to 60 characters (trimmed).
  - `timeZone`: String, valid IANA time zone (e.g. `Europe/London`, `America/New_York`, `Africa/Lagos`).
  - Unknown fields rejected with `400 VALIDATION_ERROR`.
- **Response** (`201 Created`):
  ```json
  {
    "data": {
      "id": "team_abc123",
      "name": "Harbour Street Café",
      "timeZone": "Europe/London",
      "status": "ACTIVE",
      "role": "OWNER",
      "createdAt": "2026-11-24T14:00:00.000Z"
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Name < 2 or > 60 chars, invalid IANA time zone, or unexpected payload keys.
  - `401 UNAUTHENTICATED`: Missing or invalid bearer token.
  - `403 EMAIL_NOT_VERIFIED`: Caller's account email has not been verified (`emailVerifiedAt` is null).

#### 2. `GET /api/v1/me`
Fetches the authenticated user's profile and list of all team memberships with team details.
- **Minimum Role**: Authenticated user.
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Request Body**: None.
- **Response** (`200 OK`):
  ```json
  {
    "data": {
      "user": {
        "id": "usr_xyz789",
        "email": "owner@example.com",
        "emailVerifiedAt": "2026-11-24T12:00:00.000Z",
        "createdAt": "2026-11-24T12:00:00.000Z"
      },
      "memberships": [
        {
          "id": "mem_001",
          "teamId": "team_abc123",
          "role": "OWNER",
          "createdAt": "2026-11-24T14:00:00.000Z",
          "team": {
            "id": "team_abc123",
            "name": "Harbour Street Café",
            "timeZone": "Europe/London",
            "status": "ACTIVE",
            "createdAt": "2026-11-24T14:00:00.000Z"
          }
        }
      ]
    }
  }
  ```
- **Errors**:
  - `401 UNAUTHENTICATED`: Missing or invalid bearer token.

#### 3. `GET /api/v1/teams/:teamId`
Fetches details of a specific team.
- **Minimum Role**: Any team member (`STAFF`, `MANAGER`, or `OWNER`).
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Path Parameters**: `teamId` (String).
- **Request Body**: None.
- **Response** (`200 OK`):
  ```json
  {
    "data": {
      "id": "team_abc123",
      "name": "Harbour Street Café",
      "timeZone": "Europe/London",
      "status": "ACTIVE",
      "createdAt": "2026-11-24T14:00:00.000Z"
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Malformed or empty `teamId` path parameter.
  - `401 UNAUTHENTICATED`: Missing or invalid bearer token.
  - `404 NOT_FOUND`: Team does not exist or caller is not a member.

#### 4. `PATCH /api/v1/teams/:teamId`
Updates a team's name and/or time zone.
- **Minimum Role**: `OWNER` only.
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Path Parameters**: `teamId` (String).
- **Request Body** (`application/json`):
  ```json
  {
    "name": "Harbour Street Café & Bakery",
    "timeZone": "Europe/Dublin"
  }
  ```
  - At least one field (`name` or `timeZone`) must be present.
  - Unknown fields rejected with `400 VALIDATION_ERROR`.
- **Response** (`200 OK`):
  ```json
  {
    "data": {
      "id": "team_abc123",
      "name": "Harbour Street Café & Bakery",
      "timeZone": "Europe/Dublin",
      "status": "ACTIVE",
      "createdAt": "2026-11-24T14:00:00.000Z"
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Malformed or empty `teamId` path parameter, empty body, name length violation, invalid IANA zone, or extra keys.
  - `401 UNAUTHENTICATED`: Missing or invalid bearer token.
  - `403 FORBIDDEN`: Caller is a `MANAGER` or `STAFF` member.
  - `404 NOT_FOUND`: Team does not exist or caller is not a member.

#### 5. `GET /api/v1/teams/:teamId/members`
Fetches the team roster (all active members).
- **Minimum Role**: Any team member (`STAFF`, `MANAGER`, or `OWNER`).
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Path Parameters**: `teamId` (String).
- **Request Body**: None.
- **Response** (`200 OK`):
  ```json
  {
    "data": [
      {
        "id": "mem_001",
        "userId": "usr_owner1",
        "role": "OWNER",
        "createdAt": "2026-11-24T14:00:00.000Z",
        "user": {
          "id": "usr_owner1",
          "email": "owner@example.com"
        }
      },
      {
        "id": "mem_002",
        "userId": "usr_mgr1",
        "role": "MANAGER",
        "createdAt": "2026-11-24T14:05:00.000Z",
        "user": {
          "id": "usr_mgr1",
          "email": "manager@example.com"
        }
      }
    ]
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Malformed or empty `teamId` path parameter.
  - `401 UNAUTHENTICATED`: Missing or invalid bearer token.
  - `404 NOT_FOUND`: Team does not exist or caller is not a member.

#### 6. `POST /api/v1/teams/:teamId/invites`
Creates or refreshes a pending invite bound to an email address as `MANAGER` or `STAFF`, enforces the seat limit under a team row lock (`SELECT ... FOR UPDATE`), and enqueues the invite email asynchronously via `EmailQueue`.
- **Minimum Role**: `OWNER` only.
- **Rate Limits**: 60 per hour per IP, 20 per hour per Owner, 50 per day per team (Redis-backed, fails closed with `503` if Redis is unavailable).
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Path Parameters**: `teamId` (String).
- **Request Body** (`application/json`):
  ```json
  {
    "email": "newstaff@example.com",
    "role": "STAFF"
  }
  ```
  - `email`: Valid email address, trimmed and lowercased, max 255 characters.
  - `role`: `"MANAGER"` or `"STAFF"` (`"OWNER"` is rejected).
  - Unknown fields rejected with `400 VALIDATION_ERROR`.
- **Behavior Notes**:
  - Invites expire after 7 days; only the SHA-256 hash is stored (`tokenHash`). Raw tokens never appear in API responses or logs.
  - If an active pending (unaccepted, unrevoked, unexpired) invite already exists for `(teamId, email)`, it is refreshed in place (new role, new token hash, new 7-day expiry) without consuming a second seat, and a new email job is enqueued.
- **Response** (`201 Created`):
  ```json
  {
    "data": {
      "id": "inv_abc123",
      "teamId": "team_abc123",
      "email": "newstaff@example.com",
      "role": "STAFF",
      "expiresAt": "2026-12-03T12:00:00.000Z",
      "createdAt": "2026-11-26T12:00:00.000Z"
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Invalid email, invalid role (including `OWNER`), unexpected payload keys, or invited email already belongs to an active member of this team (`"That email already belongs to a member of this team."`).
  - `401 UNAUTHENTICATED`: Missing or invalid bearer token.
  - `403 FORBIDDEN`: Caller is a `MANAGER` or `STAFF` member.
  - `404 NOT_FOUND`: Team does not exist or caller is not a member.
  - `409 SEAT_LIMIT_REACHED`: Creating a new pending invite would exceed the team's seat limit (includes limit and current count in message).
  - `429 RATE_LIMITED`: IP, Owner, or team invite rate limit exceeded (includes `Retry-After` header).
  - `503 INTERNAL`: Redis unavailable on fail-closed rate limiter (`"Service temporarily unavailable"`).

#### 7. `GET /api/v1/teams/:teamId/invites`
Lists all active pending (unaccepted, unrevoked, unexpired) invites for the team, ordered newest first.
- **Minimum Role**: `OWNER` only.
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Path Parameters**: `teamId` (String).
- **Request Body**: None.
- **Response** (`200 OK`):
  ```json
  {
    "data": [
      {
        "id": "inv_abc123",
        "teamId": "team_abc123",
        "email": "newstaff@example.com",
        "role": "STAFF",
        "expiresAt": "2026-12-03T12:00:00.000Z",
        "createdAt": "2026-11-26T12:00:00.000Z"
      }
    ]
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Invalid `teamId` path parameter.
  - `401 UNAUTHENTICATED`: Missing or invalid bearer token.
  - `403 FORBIDDEN`: Caller is a `MANAGER` or `STAFF` member.
  - `404 NOT_FOUND`: Team does not exist or caller is not a member.

#### 8. `DELETE /api/v1/teams/:teamId/invites/:inviteId`
Revokes a pending invite scoped to `:teamId` (`revokedAt = now`), freeing its occupied seat.
- **Minimum Role**: `OWNER` only.
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Path Parameters**: `teamId` (String), `inviteId` (String).
- **Request Body**: None.
- **Response** (`200 OK`):
  ```json
  {
    "data": {
      "id": "inv_abc123",
      "revoked": true
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Invalid path parameters.
  - `401 UNAUTHENTICATED`: Missing or invalid bearer token.
  - `403 FORBIDDEN`: Caller is a `MANAGER` or `STAFF` member.
  - `404 NOT_FOUND`: Team/invite not found, invite belongs to another team, or invite is already revoked, accepted, or expired.

#### 9. `POST /api/v1/invites/preview`
Validates a pending invite token without authentication or side effects so the app can display invite details before sign-up or login. Never consumes or modifies the invite.
- **Minimum Role**: None (public endpoint).
- **Rate Limits**: 30 per hour per IP (Redis-backed, runs before body validation, fails closed with HTTP `503` service temporarily unavailable if Redis is down).
- **Request Headers**: `Content-Type: application/json`
- **Request Body** (`application/json`):
  ```json
  {
    "token": "43_character_base64url_invite_token"
  }
  ```
  - `token`: Non-empty string, trimmed, max 500 characters.
  - Unknown fields rejected with `400 VALIDATION_ERROR`.
- **Response** (`200 OK`, request succeeded):
  ```json
  {
    "data": {
      "email": "newstaff@example.com",
      "role": "STAFF",
      "teamName": "Harbour Street Cafe"
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR` (the request was invalid): Missing or empty `token`, `token` over 500 chars, wrong type, or unexpected payload keys.
  - `410 TOKEN_USED` (this link is no longer valid): Invite token is unknown, expired, revoked, or already accepted (`"This link is no longer valid"`).
  - `429 RATE_LIMITED` (too many requests): IP preview rate limit exceeded (includes `Retry-After` header).
  - `503 INTERNAL` (service temporarily unavailable): Redis unavailable on fail-closed rate limiter (`"Service temporarily unavailable"`).

#### 10. `POST /api/v1/invites/accept`
Accepts a pending invite for the signed-in user in a single primary global-database transaction with an invite row lock (`SELECT ... FOR UPDATE`). Checks fresh user verification status before any token lookup. No seat check runs on accept because pending invites already occupy a seat (`D-20`).
- **Minimum Role**: Authenticated user with verified email matching the invite email (lowercased).
- **Rate Limits**: 30 per hour per IP and 20 per hour per signed-in user (Redis-backed, runs before body validation, fails closed with HTTP `503` service temporarily unavailable if Redis is down).
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Request Body** (`application/json`):
  ```json
  {
    "token": "43_character_base64url_invite_token"
  }
  ```
  - `token`: Non-empty string, trimmed, max 500 characters.
  - Unknown fields rejected with `400 VALIDATION_ERROR`.
- **Behavior Notes**:
  - If the verified user's lowercased email differs from the invite email, returns `403 FORBIDDEN` without leaking either email or team name and without consuming the invite.
  - If the user is already a member of that team, marks the invite accepted (`acceptedAt`) without altering their existing role or membership row and returns `200 OK` with the existing membership.
- **Response** (`200 OK`, request succeeded):
  ```json
  {
    "data": {
      "membership": {
        "id": "mem_002",
        "teamId": "team_abc123",
        "userId": "usr_new1",
        "role": "STAFF",
        "createdAt": "2026-11-30T07:00:00.000Z"
      },
      "team": {
        "id": "team_abc123",
        "name": "Harbour Street Cafe"
      }
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR` (the request was invalid): Missing or empty `token`, `token` over 500 chars, wrong type, or unexpected payload keys.
  - `401 UNAUTHENTICATED` (not signed in): Missing, invalid, expired, or revoked bearer token, or user record missing.
  - `403 EMAIL_NOT_VERIFIED` (signed in but email not verified): Caller's email has not been verified (`emailVerifiedAt` is null); checked before any invite token lookup so unverified accounts learn nothing about the token.
  - `403 FORBIDDEN` (signed in but not allowed): Signed-in account's lowercased email differs from the invite email (`"This invite was sent to a different email address."`, leaks no email or team name, invite stays pending).
  - `410 TOKEN_USED` (this link is no longer valid): Invite token is unknown, expired, revoked, or already accepted (`"This link is no longer valid"`).
  - `429 RATE_LIMITED` (too many requests): IP or user accept rate limit exceeded (includes `Retry-After` header).
  - `503 INTERNAL` (service temporarily unavailable): Redis unavailable on fail-closed rate limiter (`"Service temporarily unavailable"`).

#### 10a. `GET /api/v1/invites/pending`
Lists active pending (unaccepted, unrevoked, unexpired) invites addressed to the signed-in user's verified email address, ordered newest first, returning minimum fields for the first-run choice count and `"Your invites"` screen (Decision 0054).
- **Minimum Role**: Authenticated user with verified email.
- **Rate Limits**: 60 per hour per IP and 60 per hour per signed-in user (Redis-backed, fails closed with HTTP `503` service temporarily unavailable if Redis is down).
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Query Parameters**: None (unexpected query parameters rejected with `400 VALIDATION_ERROR`).
- **Response** (`200 OK`):
  ```json
  {
    "data": [
      {
        "id": "inv_abc123",
        "teamName": "Harbour Street Cafe",
        "role": "STAFF"
      }
    ]
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR` (the request was invalid): Unexpected query parameters.
  - `401 UNAUTHENTICATED` (not signed in): Missing, invalid, expired, or revoked bearer token, or user record missing.
  - `403 EMAIL_NOT_VERIFIED` (signed in but email not verified): Caller's email has not been verified (`emailVerifiedAt` is null).
  - `429 RATE_LIMITED` (too many requests): IP or user rate limit exceeded (includes `Retry-After` header).
  - `503 INTERNAL` (service temporarily unavailable): Redis unavailable on fail-closed rate limiter (`"Service temporarily unavailable"`).

#### 10b. `POST /api/v1/invites/:inviteId/accept`
Accepts a pending invite by id for the signed-in user in a single primary global-database transaction with an invite row lock (`SELECT ... FOR UPDATE`). Checks fresh email verification before any invite lookup (Decision 0054).
- **Minimum Role**: Authenticated user with verified email matching the invite email (lowercased).
- **Rate Limits**: Shares `inviteAcceptRateLimit` (30 per hour per IP and 20 per hour per signed-in user, Redis-backed, fails closed with HTTP `503`).
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Path Parameters**: `inviteId` (non-empty string, max 64 chars).
- **Request Body / Query**: Empty object (`{}`), unknown fields rejected with `400 VALIDATION_ERROR`.
- **Difference from token accept (`POST /invites/accept`)**: When `:inviteId` does not exist or belongs to a different email address (even if expired or revoked), this endpoint returns `404 NOT_FOUND` (`"Invite not found"`) instead of `403 FORBIDDEN`, preventing callers from probing invite IDs.
- **Response** (`200 OK`): Identical shape to `POST /api/v1/invites/accept` (`{ data: { membership, team } }`).
- **Errors**:
  - `400 VALIDATION_ERROR` (the request was invalid): Invalid `:inviteId` param or unexpected body/query keys.
  - `401 UNAUTHENTICATED` (not signed in): Missing, invalid, expired, or revoked bearer token, or user record missing.
  - `403 EMAIL_NOT_VERIFIED` (signed in but email not verified): Caller's email is not verified (checked before invite lookup).
  - `404 NOT_FOUND` (does not exist or you cannot see it): Invite id does not exist or is addressed to a different email address.
  - `410 TOKEN_USED` (this link is no longer valid): Caller's own invite is already accepted, revoked, expired, or the team no longer exists.
  - `429 RATE_LIMITED` (too many requests): IP or user accept rate limit exceeded (includes `Retry-After` header).
  - `503 INTERNAL` (service temporarily unavailable): Redis unavailable on fail-closed rate limiter (`"Service temporarily unavailable"`).

#### 11. `PATCH /api/v1/teams/:teamId/members/:userId`
Changes an active non-owner member's role to `MANAGER` or `STAFF` in a single primary global-database transaction with a `SELECT ... FOR UPDATE` lock on the target `memberships` row (Decision 0042). Setting the role a member already holds succeeds with `200 OK` and no change.
- **Minimum Role**: `OWNER` only.
- **Rate Limits**: Standard authenticated limits: `300` per minute per IP (`generalIpRateLimit`) and `600` per minute per user (`perUserRateLimit`), both fail-open.
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Path Parameters**: `teamId` (String), `userId` (String).
- **Request Body** (`application/json`):
  ```json
  {
    "role": "MANAGER"
  }
  ```
  - `role`: `"MANAGER"` or `"STAFF"` (`"OWNER"` is rejected with `400 VALIDATION_ERROR`).
  - Unknown fields rejected with `400 VALIDATION_ERROR` (`.strict()`).
- **Response** (`200 OK`, request succeeded):
  ```json
  {
    "data": {
      "membership": {
        "id": "mem_002",
        "teamId": "team_abc123",
        "userId": "usr_staff1",
        "role": "MANAGER",
        "createdAt": "2026-11-30T07:00:00.000Z"
      }
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR` (the request was invalid): Missing/invalid `role` (including `"OWNER"`), invalid path params, or unexpected payload keys.
  - `401 UNAUTHENTICATED` (not signed in): Missing, invalid, expired, or revoked bearer token.
  - `403 FORBIDDEN` (signed in but not allowed): Caller is `MANAGER` or `STAFF` (`"Insufficient permissions"`), or target membership belongs to the team's `OWNER` (`"This action is not allowed for the team owner"`).
  - `404 NOT_FOUND` (does not exist or you cannot see it): Team does not exist, caller is not a member of `:teamId`, or target `:userId` is not a member of `:teamId`.
  - `429 RATE_LIMITED` (too many requests): Exceeded `300/min` per IP or `600/min` per user limit (includes `Retry-After` header).

#### 12. `DELETE /api/v1/teams/:teamId/members/:userId`
Removes an active non-owner member from the team (`OWNER` only). Executes first in `rota_global` inside one transaction locking the target `memberships` row (`SELECT ... FOR UPDATE`), freeing one seat immediately and bumping `rosterver:<teamId>` post-commit. An in-process retry runner then cleans up the team's shard (`SHARD_TRANSACTION_OPTIONS` under lock order `(1) shifts FOR UPDATE -> (2) assignee advisory lock -> (3) swap_requests FOR UPDATE`): unassigns future shifts (`startsAt > now`, recording `SHIFT_UPDATED`), cancels `PENDING` swaps where the removed user is requester or target (`status: "CANCELLED"`, `SWAP_CANCELLED` with `cause: "MEMBER_REMOVED"`), leaves past shifts and resolved swap history intact, and bumps `calver:<teamId>` post-commit (Decisions `0042`, `0049`). Pending invites, other team memberships, and the `users` row are untouched.
- **Minimum Role**: `OWNER` only.
- **Rate Limits**: Standard authenticated limits: `300` per minute per IP (`generalIpRateLimit`) and `600` per minute per user (`perUserRateLimit`), both fail-open.
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Path Parameters**: `teamId` (String), `userId` (String).
- **Request Body**: None.
- **Response** (`200 OK`, request succeeded):
  ```json
  {
    "data": {
      "id": "mem_002",
      "userId": "usr_staff1",
      "removed": true
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR` (the request was invalid): Invalid path parameters.
  - `401 UNAUTHENTICATED` (not signed in): Missing, invalid, expired, or revoked bearer token.
  - `403 FORBIDDEN` (signed in but not allowed): Caller is `MANAGER` or `STAFF` (`"Insufficient permissions"`), or target membership belongs to the team's `OWNER` (`"This action is not allowed for the team owner"`).
  - `404 NOT_FOUND` (does not exist or you cannot see it): Team does not exist, caller is not a member of `:teamId`, target `:userId` is not a member of `:teamId`, or member was already removed.
  - `429 RATE_LIMITED` (too many requests): Exceeded `300/min` per IP or `600/min` per user limit (includes `Retry-After` header).

---

## 10. Milestone 3: Shifts & Calendar

### 10.1 Shard Routing, Validation Pipeline & Rate Limits
- **Source of truth**: All shift data lives on team shards (`rota_shard_0` / `rota_shard_1`) routed via `team.shardIndex` stored on the team row in `rota_global` (Decision `0047`).
- **Pipeline**: All shift routes execute `requireAuthChain()` (`requireAuth()` + `perUserRateLimit()` at `600/min` per user), `validateParams`, `requireTeamContext()` (attaching `req.teamContext.scope = { teamId, shardIndex }`), `requireRole('MANAGER')` on mutations, and `validateQuery` / `validateBody`. Unverified callers without team membership receive `404 NOT_FOUND` (Decision `0047`).
- **Rate-limit alignment (Phase 19)**: All authenticated endpoints in `teams.routes.ts` (`POST /teams`, `GET /teams/:teamId`, `PATCH /teams/:teamId`, `GET /teams/:teamId/members`) and `invites.routes.ts` (`POST /teams/:teamId/invites`, `GET /teams/:teamId/invites`, `DELETE /teams/:teamId/invites/:inviteId`, `POST /invites/accept`) now execute `...requireAuthChain()`, enforcing the `600/min` per-user limit. Public `POST /api/v1/invites/preview` does not require a signed-in user and keeps IP rate limiting only.

### 10.2 Endpoints Specification

#### 1. `GET /api/v1/teams/:teamId/shifts`
Lists all team shifts overlapping the requested half-open UTC range `[from, to)`, ordered by `startsAt` ascending then `id` ascending. Returns the full team calendar regardless of role (`"My shifts"` is filtered on the client). Member email addresses are omitted.
- **Minimum Role**: Any team member (`OWNER`, `MANAGER`, `STAFF`).
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Path Parameters**: `teamId` (String).
- **Query Parameters**:
  - `from`: Required ISO-8601 date-time string with timezone offset or `Z`.
  - `to`: Required ISO-8601 date-time string with timezone offset or `Z`. Must be strictly after `from`, and `to - from` must not exceed 31 days (`MAX_CALENDAR_RANGE_DAYS = 31`).
  - Unknown query parameters rejected with `400 VALIDATION_ERROR`.
- **Caching & Query Notes**:
  - Normalized UTC ISO strings (`toISOString()`) populate Redis key `cal:<teamId>:v<version>:<fromIso>:<toIso>` with a `60`-second TTL behind `calver:<teamId>` and `CACHE_ENABLED`. Keys exceeding 200 characters bypass caching cleanly.
  - Range lookup includes `startsAt >= from - 24h` so overnight shifts up to 24 hours that begin before `from` and end after `from` are returned, while shifts ending exactly at `from` (`endsAt == from`) are excluded.
- **Response** (`200 OK`):
  ```json
  {
    "data": [
      {
        "id": "shf_abc123",
        "teamId": "team_abc123",
        "title": "Morning Kitchen",
        "startsAt": "2026-12-10T09:00:00.000Z",
        "endsAt": "2026-12-10T17:00:00.000Z",
        "assigneeUserId": "usr_xyz789",
        "needsCover": false,
        "pendingCoverOffer": null,
        "note": "Opening prep",
        "createdBy": "usr_owner123",
        "createdAt": "2026-12-05T14:00:00.000Z",
        "updatedAt": "2026-12-05T14:00:00.000Z"
      }
    ]
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Missing/invalid `from` or `to`, non-ISO/missing timezone offset, `to <= from`, range > 31 days (`"Date range cannot exceed 31 days"`), invalid `teamId`, or unknown query params.
  - `401 UNAUTHENTICATED`: Missing, invalid, expired, or revoked bearer token.
  - `404 NOT_FOUND`: Team does not exist or caller is not a member.
  - `429 RATE_LIMITED`: Exceeded `300/min` per IP or `600/min` per user limit (includes `Retry-After` header).

#### 2. `POST /api/v1/teams/:teamId/shifts`
Creates and immediately publishes a shift (no draft state), checks half-open assignee overlap under a transaction-scoped PostgreSQL advisory lock, writes a `SHIFT_CREATED` row to `activity_events` in the same shard transaction, and bumps `calver:<teamId>` after commit. Past shifts are allowed.
- **Minimum Role**: `OWNER` or `MANAGER`.
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Path Parameters**: `teamId` (String).
- **Request Body** (`application/json`):
  ```json
  {
    "title": "Evening Bar",
    "startsAt": "2026-12-10T18:00:00.000Z",
    "endsAt": "2026-12-11T02:00:00.000Z",
    "assigneeUserId": "usr_xyz789",
    "note": "Lock cellar after close"
  }
  ```
  - `title`: Required string, trimmed, 1 to 120 characters.
  - `startsAt`: Required ISO-8601 date-time string with offset or `Z`.
  - `endsAt`: Required ISO-8601 date-time string with offset or `Z`. Must be strictly after `startsAt`, and `endsAt - startsAt <= 24 hours`. Overnight shifts allowed.
  - `assigneeUserId`: Optional/nullable string (trimmed, 1 to 64 chars, or `null` / omitted for unassigned open shift). When non-null, must belong to a current `Membership` row of `teamId` in `rota_global`.
  - `note`: Optional/nullable string (trimmed, max 500 chars; empty/whitespace string normalizes to `null`).
  - Unknown fields rejected with `400 VALIDATION_ERROR`.
- **Response** (`201 Created`):
  ```json
  {
    "data": {
      "id": "shf_abc123",
      "teamId": "team_abc123",
      "title": "Evening Bar",
      "startsAt": "2026-12-10T18:00:00.000Z",
      "endsAt": "2026-12-11T02:00:00.000Z",
      "assigneeUserId": "usr_xyz789",
      "note": "Lock cellar after close",
      "createdBy": "usr_mgr123",
      "createdAt": "2026-12-05T14:10:00.000Z",
      "updatedAt": "2026-12-05T14:10:00.000Z"
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Missing/invalid fields, `endsAt <= startsAt` (`"endsAt must be after startsAt"`), duration > 24 hours (`"Shift cannot exceed 24 hours"`), unknown fields, or `assigneeUserId` is not a current team member (`"Assignee must be a current member of this team"`).
  - `401 UNAUTHENTICATED`: Missing, invalid, expired, or revoked bearer token.
  - `403 FORBIDDEN`: Caller is `STAFF` (`"Insufficient permissions"`).
  - `404 NOT_FOUND`: Team does not exist or caller is not a member.
  - `409 SHIFT_OVERLAP`: Non-null `assigneeUserId` already has a shift in `teamId` overlapping `[startsAt, endsAt)` (`"This member already has an overlapping shift"`). Unassigned shifts and adjacent touching shifts do not conflict.
  - `429 RATE_LIMITED`: Exceeded `300/min` per IP or `600/min` per user limit (includes `Retry-After` header).

#### 3. `PATCH /api/v1/teams/:teamId/shifts/:shiftId`
Partially updates an existing shift under a row lock (`SELECT ... FOR UPDATE`) and assignee advisory lock, re-validating merged duration and half-open assignee overlap (excluding `:shiftId` itself), writes `SHIFT_UPDATED` with only changed fields in the same shard transaction, and bumps `calver:<teamId>` after commit.
- **Minimum Role**: `OWNER` or `MANAGER`.
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Path Parameters**: `teamId` (String), `shiftId` (String).
- **Request Body** (`application/json`, at least one field required; `.strict()`):
  ```json
  {
    "title": "Pastry Prep",
    "endsAt": "2026-12-10T16:00:00.000Z",
    "assigneeUserId": null,
    "note": null
  }
  ```
  - Same field constraints as `POST /shifts`. Setting `assigneeUserId: null` unassigns the shift. Empty payload `{}` or unknown fields return `400 VALIDATION_ERROR`.
- **Response** (`200 OK`): Returns updated shift object `{ "data": { ... } }` with the same fields as `POST`.
- **Errors**:
  - `400 VALIDATION_ERROR`: Empty object (`"At least one field must be provided"`), unknown fields, invalid merged duration (`endsAt <= startsAt` or > 24 hours), ended shift (`endsAt <= now`, `"This shift has ended."`), invalid path params, or non-member `assigneeUserId` (`"Assignee must be a current member of this team"`).
  - `401 UNAUTHENTICATED`: Missing, invalid, expired, or revoked bearer token.
  - `403 FORBIDDEN`: Caller is `STAFF` (`"Insufficient permissions"`).
  - `404 NOT_FOUND`: Team does not exist, caller is not a member, or `:shiftId` does not exist in `:teamId` (another team's `shiftId` returns `404`).
  - `409 SHIFT_OVERLAP`: Updated `[startsAt, endsAt)` overlaps another shift for the resulting non-null `assigneeUserId`.
  - `429 RATE_LIMITED`: Exceeded `300/min` per IP or `600/min` per user limit (includes `Retry-After` header).

#### 4. `DELETE /api/v1/teams/:teamId/shifts/:shiftId`
Hard-deletes an existing shift under `FOR UPDATE`, cascades any `swap_requests` rows, explicitly cancels any `PENDING` `cover_offers` row before delete, writes `SHIFT_DELETED` (plus `SWAP_CANCELLED` and `COVER_CANCELLED` with `cause: "SHIFT_DELETED"` when active requests existed) in `activity_events`, and bumps `calver:<teamId>` after commit.
- **Minimum Role**: `OWNER` or `MANAGER`.
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Path Parameters**: `teamId` (String), `shiftId` (String).
- **Request Body**: None.
- **Response** (`200 OK`):
  ```json
  {
    "data": {
      "id": "shf_abc123",
      "deleted": true
    }
  }
  ```
- **Errors**:
  - `400 VALIDATION_ERROR`: Invalid `teamId` or `shiftId` path parameters, or ended shift (`endsAt <= now`, `"This shift has ended."`).
  - `401 UNAUTHENTICATED`: Missing, invalid, expired, or revoked bearer token.
  - `403 FORBIDDEN`: Caller is `STAFF` (`"Insufficient permissions"`). Shift remains untouched.
  - `404 NOT_FOUND`: Team does not exist, caller is not a member, or `:shiftId` does not exist in `:teamId` (another team's `shiftId` returns `404`).
  - `429 RATE_LIMITED`: Exceeded `300/min` per IP or `600/min` per user limit (includes `Retry-After` header).

#### 5. `GET /api/v1/teams/:teamId/shifts/:shiftId`
Returns one shift from the verified team's shard (`read` client by default, or `write` client while `ryow:<userId>` is active), enriched with `needsCover` and `pendingCoverOffer` (`null` or `{ id, offererUserId, offererEmail, status }`).
- **Minimum Role**: Any team member (`OWNER`, `MANAGER`, `STAFF`).
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Path Parameters**: `teamId`, `shiftId` (Strings).
- **Response** (`200 OK`): `{ "data": <ShiftObject> }`.
- **Errors**: `400 VALIDATION_ERROR`, `401 UNAUTHENTICATED`, `404 NOT_FOUND` (non-member or shift not in team), `429 RATE_LIMITED`.

---

## 11. Milestone 3: Shift Swaps

### 11.1 Shard Routing, Validation Pipeline & Rate Limits
- **Source of truth**: All `swap_requests` and `activity_events` rows reside on team shards (`rota_shard_0` / `rota_shard_1`) routed via `team.shardIndex` (`TeamScope`, Decision `0047`).
- **Pipeline**: All swap routes execute `...requireAuthChain()` (`requireAuth()` + `perUserRateLimit()` at `600/min` per user), `validateParams(...)`, `requireTeamContext()`, `requireRole('MANAGER')` on `/approve` and `/reject`, and `validateQuery` / `validateBody` (`.strict()`).
- **No detail route**: The seven PRD section 11 swap endpoints below are exposed (decision 0053).

### 11.2 Swap Object Shape
Member emails are omitted from API responses (the client maps ids to `/members`):
```json
{
  "id": "swp_abc123",
  "shiftId": "shf_abc123",
  "status": "PENDING",
  "requesterUserId": "usr_req1",
  "targetUserId": "usr_tgt1",
  "targetAcceptedAt": null,
  "createdAt": "2026-12-07T10:00:00.000Z",
  "resolvedAt": null,
  "resolvedByUserId": null,
  "shift": {
    "id": "shf_abc123",
    "title": "Evening Bar",
    "startsAt": "2026-12-10T18:00:00.000Z",
    "endsAt": "2026-12-11T02:00:00.000Z",
    "assigneeUserId": "usr_req1"
  }
}
```
When a shift is later hard-deleted (`CANCELLED` swap retained on the shard), `shift` is `null`.

### 11.3 Endpoints Specification

#### 1. `POST /api/v1/teams/:teamId/swaps`
Requests a one-shift swap for a future shift currently assigned to the caller (any team role), checking target membership and half-open `[startsAt, endsAt)` overlap under lock order `(1) shift FOR UPDATE -> (2) target advisory lock -> (3) swap_requests_shift_id_pending_key`, and writing `SWAP_REQUESTED` in the same shard transaction.
- **Minimum Role**: Any team member (`OWNER`, `MANAGER`, `STAFF`), restricted to the shift's current assignee.
- **Request Headers**: `Authorization: Bearer <accessToken>`
- **Path Parameters**: `teamId` (String).
- **Request Body** (`application/json`, `.strict()`):
  ```json
  {
    "shiftId": "shf_abc123",
    "targetUserId": "usr_tgt1"
  }
  ```
- **Response** (`201 Created`): Returns `{ "data": <SwapObject> }`.
- **Errors**:
  - `400 VALIDATION_ERROR`: Unknown/invalid fields, `"Shift must start in the future"`, `"Target member cannot be the requester"`, `"Target must be a current member of this team"`, or duplicate pending swap `"This shift already has a pending swap request"`.
  - `401 UNAUTHENTICATED`: Missing, invalid, expired, or revoked bearer token.
  - `403 FORBIDDEN`: Shift is unassigned or caller is not its current assignee.
  - `404 NOT_FOUND`: Team does not exist, caller is not a member, or `shiftId` does not belong to `:teamId`.
  - `409 SHIFT_HAS_PENDING_COVER`: `"This shift already has an active cover request or pending cover offer"`.
  - `409 SHIFT_OVERLAP`: `"This person already has a shift at that time"`.
  - `429 RATE_LIMITED`: Exceeded `300/min` per IP or `600/min` per user limit (`Retry-After`).

#### 2. `GET /api/v1/teams/:teamId/swaps?status=`
Lists team swaps newest first (`createdAt DESC, id DESC`), hard capped at `100` rows. `OWNER` and `MANAGER` see all team swaps; `STAFF` see only swaps where they are requester or target.
- **Minimum Role**: Any team member (`OWNER`, `MANAGER`, `STAFF`).
- **Query Parameters** (`.strict()`):
  - `status`: Optional enum (`PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`).
- **Response** (`200 OK`): Returns `{ "data": [<SwapObject>, ...] }`.
- **Errors**:
  - `400 VALIDATION_ERROR`: Invalid `status` value or unknown query parameters.
  - `401 UNAUTHENTICATED`: Missing, invalid, expired, or revoked bearer token.
  - `404 NOT_FOUND`: Team does not exist or caller is not a member.
  - `429 RATE_LIMITED`: Exceeded per-IP or per-user rate limit (`Retry-After`).

#### 3. `POST /api/v1/teams/:teamId/swaps/:swapId/approve`
Approves a target-accepted `PENDING` swap (`OWNER` or `MANAGER`, including when the approver is also the requester or target), re-checks current target membership and half-open overlap under `(1) shift FOR UPDATE -> (2) target advisory lock -> (3) swap FOR UPDATE + version update`, transfers `shifts.assigneeUserId` to `targetUserId`, records `SWAP_APPROVED` in the same shard transaction, and increments `calver:<teamId>` after commit.
- **Minimum Role**: `OWNER` or `MANAGER` (enforced before swap checks).
- **Response** (`200 OK`): Returns `{ "data": <SwapObject> }` with `status: "APPROVED"`, `resolvedAt`, `resolvedByUserId`, and updated `shift.assigneeUserId`.
- **Errors**:
  - `400 VALIDATION_ERROR`: Invalid params, ended shift (`endsAt <= now`, `"This shift has ended."`), or target is no longer a current team member (swap stays `PENDING`).
  - `401 UNAUTHENTICATED`: Missing, invalid, expired, or revoked bearer token.
  - `403 FORBIDDEN`: Caller is `STAFF` (`"Insufficient permissions"`).
  - `404 NOT_FOUND`: Team does not exist, caller is not a member, or `:swapId` is not in `:teamId`.
  - `409 ALREADY_RESOLVED`: Swap is no longer `PENDING` (including concurrent double-approval race).
  - `409 SWAP_NOT_ACCEPTED` (the target has not accepted yet): targetAcceptedAt is null; no state or shift change.
  - `409 SHIFT_OVERLAP`: Target now has an overlapping shift (`"This person already has a shift at that time"`); swap stays `PENDING`.
  - `429 RATE_LIMITED`: Exceeded per-IP or per-user rate limit (`Retry-After`).

#### 4. `POST /api/v1/teams/:teamId/swaps/:swapId/reject`
Rejects a `PENDING` swap (`OWNER` or `MANAGER`), sets `status: "REJECTED"` with `resolvedByUserId` and `resolvedAt`, records `SWAP_REJECTED` in the same shard transaction, and leaves the shift unchanged.
- **Minimum Role**: `OWNER` or `MANAGER`.
- **Response** (`200 OK`): Returns `{ "data": <SwapObject> }`.
- **Errors**: `400 VALIDATION_ERROR`, `401 UNAUTHENTICATED`, `403 FORBIDDEN` (`STAFF`), `404 NOT_FOUND`, `409 ALREADY_RESOLVED`, `429 RATE_LIMITED`.

#### 5. `POST /api/v1/teams/:teamId/swaps/:swapId/cancel`
Cancels a `PENDING` swap by its requester, sets `status: "CANCELLED"`, and writes `SWAP_CANCELLED` (`cause: "REQUESTER"`). Pending swaps are also auto-cancelled inside shift `PATCH` (`cause: "SHIFT_CHANGED"` when `startsAt`, `endsAt`, or `assigneeUserId` changes, never on `title` or `note` only edits), inside shift `DELETE` (`cause: "SHIFT_DELETED"`), and inside member `DELETE` cleanup (`cause: "MEMBER_REMOVED"`, Decision `0049`).
- **Minimum Role**: Any team member; only the requester can succeed (`OWNER`, `MANAGER`, or target `STAFF` who can see the swap get `403 FORBIDDEN`; `STAFF` who are neither requester nor target get `404 NOT_FOUND`).
- **Response** (`200 OK`): Returns `{ "data": <SwapObject> }`.
- **Errors**: `400 VALIDATION_ERROR`, `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 ALREADY_RESOLVED`, `429 RATE_LIMITED`.



---

### 11.4 Target consent (decision 0053)

POST /api/v1/teams/:teamId/swaps/:swapId/accept and POST /api/v1/teams/:teamId/swaps/:swapId/decline use the existing auth chain, per-user limiter, strict path validation and team context. Minimum role is any team member; only the target may succeed. No request body is required.

Accept returns 200 OK (request succeeded) with { data: SwapObject }. First Accept re-checks overlap, sets targetAcceptedAt from the injected UTC clock, increments version and writes one SWAP_ACCEPTED event. Status stays PENDING; resolution fields stay null and the shift is unchanged. Repeat Accept on accepted PENDING returns the object without a write or event.

Decline returns the same success shape with REJECTED, resolvedAt and resolvedByUserId set to the target, and one SWAP_DECLINED event. It never moves the shift. After acceptance, Decline returns 409 ALREADY_RESOLVED (already decided); ask the requester to cancel. Either response on a resolved swap returns that error too.

Errors: 400 VALIDATION_ERROR (invalid request, or on Accept when `endsAt <= now`: `"This shift has ended."`), 401 UNAUTHENTICATED (not signed in), 403 FORBIDDEN (member is not the target), 404 NOT_FOUND (team/swap does not exist in this team or caller is not a member), 409 ALREADY_RESOLVED (already decided), 409 SHIFT_OVERLAP on first Accept (already booked), 429 RATE_LIMITED (too many requests). Unlike requester cancellation, unrelated Staff receive 403 FORBIDDEN (signed in but not allowed) on these response routes.

Lock order is shift rows, target advisory lock when needed, then swap row and conditional version update. Manager Reject and requester Cancel remain allowed on PENDING before and after acceptance. Declined history includes manager rejection and target decline; the card says `"Declined by <email>"` using resolvedByUserId and the existing roster fallback.

SWAP_ACCEPTED and SWAP_DECLINED reuse SwapActivityPayload: swapId, shiftId, shiftTitle, shiftStartsAt, shiftEndsAt, requesterEmail, targetEmail and actorEmail. Actor is the target. Snapshots stay unchanged by later roster edits.

## 12. Milestone 3: Activity Feed

### 12.1 GET /api/v1/teams/:teamId/activity

Returns the team's activity newest first using keyset pagination on created_at DESC, id DESC (Decision 0050, FR-FEED-01 to FR-FEED-03).

- **Permissions:** Signed-in team member. Owner, Manager and Staff see the same complete team feed. Authentication and the existing per-user limiter run first; requireTeamContext checks fresh primary membership before any events query. No Staff filter applies.
- **Rate limits:** Existing 300 requests/minute per IP and 600 requests/minute per user, with Retry-After on rejection.
- **Query:** Strict object. Optional limit is a decimal whole-number string from 1 to 50, default 20. Optional cursor is an opaque, signed position string of at most 512 characters. Empty, malformed, altered, repeated or unknown query parameters are rejected.
- **Pagination:** Fetches limit + 1, returns limit, and sets nextCursor from the last returned item only if an extra row exists. Empty and final pages have nextCursor null. Newer events inserted after page one do not shift the following page.
- **Cursor scope:** Carries only timestamp and id with an integrity signature, never a team id or event payload. An intact cursor from another team is valid as a position on the requested team's URL. Membership and team scoping still apply. Secret rotation invalidates existing cursors.
- **Payloads:** Returns stored JSON unchanged with its email snapshots. Does not look up users or resolve names. Removed people keep the emails stored at event time.
- **Event types:** SHIFT_CREATED, SHIFT_UPDATED, SHIFT_DELETED, SWAP_REQUESTED, SWAP_ACCEPTED, SWAP_DECLINED, SWAP_APPROVED, SWAP_REJECTED, SWAP_CANCELLED, COVER_REQUESTED, COVER_OFFERED, COVER_APPROVED, COVER_DECLINED, COVER_CANCELLED. Fourteen types in total (decisions 0053, 0058). Cover events carry `{ offerId?, shiftId, shiftTitle, shiftStartsAt, shiftEndsAt, ownerEmail, offererEmail, actorEmail }`, with `cause` (`REQUESTER`, `OFFERER`, `SHIFT_CHANGED`, `SHIFT_DELETED`, or `MEMBER_REMOVED`) on `COVER_CANCELLED`.
- **Storage and cache:** Reads only the verified team's shard primary in M3, using activity_events_team_id_created_at_id_idx. No feed cache. First-page caching and read routing remain in M6 (Decision 0046).
- **Success:** 200 OK (the request succeeded), with X-Request-Id and the existing data envelope:

```json
{
  "data": {
    "items": [
      {
        "id": "event_id",
        "type": "SHIFT_CREATED",
        "occurredAt": "2026-12-08T09:00:00.123Z",
        "payload": {
          "actorEmail": "manager@example.com",
          "assigneeEmail": "staff@example.com",
          "title": "Kitchen",
          "startsAt": "2026-12-09T09:00:00.000Z",
          "endsAt": "2026-12-09T17:00:00.000Z",
          "assigneeUserId": "staff_id"
        }
      }
    ],
    "nextCursor": "opaque_position"
  }
}
```

An empty response is data containing items as an empty array and nextCursor as null. Each item has exactly id, type, occurredAt and payload.

**Errors**, using the existing error envelope and X-Request-Id:

- 400 VALIDATION_ERROR (the request was invalid): Bad path or query, limit outside 1 to 50, unknown query fields, invalid or altered cursor. Cursor errors say "Cursor is not valid" without parser or database details.
- 401 UNAUTHENTICATED (not signed in): Missing, invalid, expired or revoked access token.
- 404 NOT_FOUND (the team does not exist or you cannot see it): Unknown team or no current membership. No events query runs.
- 429 RATE_LIMITED (too many requests): Per-IP or per-user bucket exceeded; Retry-After gives the wait in seconds.
- 500 INTERNAL (unexpected server error): Generic message without SQL, stack or stored payload.

Evidence: server/test/activity.test.ts covers pagination, timestamp ties, defaults and bounds, tampering, cross-team positions, membership before events access, role visibility on both shards, stored snapshots, empty feed, rate limits and safe errors. Decision 0050 contains the local seed commands and raw before/after plans.

---

## 13. Milestone 4: Shift Cover (Part A)

### 13.1 Shard Storage, Lock Order, and Rate Limits
- **Source of truth**: `shifts.cover_requested_at` (`coverRequestedAt`) and `cover_offers` rows reside on the team's shard (`rota_shard_0` / `rota_shard_1`) routed via `team.shardIndex` (`TeamScope`). Partial unique index `cover_offers_shift_id_pending_key` enforces at most one `PENDING` cover offer per shift.
- **Lock order**: Contended shard transactions lock rows in strict order `(1) shift FOR UPDATE -> (2) assignee/offerer advisory lock -> (3) swap_requests / cover_offers FOR UPDATE` with `SHARD_TRANSACTION_OPTIONS`.
- **Rate limits & team status gate**: Executed after `...requireAuthChain()` (`600/min` per user) and `requireTeamContext()`. Restricted teams reject write routes with `402 TEAM_RESTRICTED`.

### 13.2 CoverOffer Object Shape
```json
{
  "id": "cov_abc123",
  "shiftId": "shf_abc123",
  "offererUserId": "usr_staffB",
  "status": "PENDING",
  "createdAt": "2026-12-16T09:00:00.000Z",
  "updatedAt": "2026-12-16T09:00:00.000Z",
  "decidedAt": null,
  "decidedByUserId": null,
  "shift": {
    "id": "shf_abc123",
    "title": "Evening Kitchen",
    "startsAt": "2026-12-17T17:00:00.000Z",
    "endsAt": "2026-12-17T22:00:00.000Z",
    "assigneeUserId": "usr_staffA",
    "needsCover": true
  }
}
```

### 13.3 Endpoints

#### 1. `POST /api/v1/teams/:teamId/shifts/:shiftId/cover`
Marks an assigned future shift as needing cover (`coverRequestedAt = now`), writes `COVER_REQUESTED` activity, and bumps `calver:<teamId>`.
- **Minimum Role**: Current shift assignee only (any role). Empty request body `.strict()`.
- **Response** (`200 OK`): `{ "data": <ShiftObject> }` (`needsCover: true`).
- **Errors**:
  - `400 VALIDATION_ERROR` (the request was invalid): Shift already started (`"Shift has already started"`) or starts in less than 1 hour (`"Cover requests must be made at least 1 hour before the shift starts"`), or unexpected body fields.
  - `401 UNAUTHENTICATED` (not signed in): Missing, invalid, expired, or revoked bearer token.
  - `402 TEAM_RESTRICTED`: Team subscription is `RESTRICTED`.
  - `403 FORBIDDEN` (signed in but not allowed): Unassigned shift or caller is not current assignee.
  - `404 NOT_FOUND` (does not exist or you cannot see it): Team or shift not in team.
  - `409 COVER_ALREADY_REQUESTED`: Cover is already active on this shift.
  - `409 SHIFT_HAS_PENDING_SWAP`: A pending swap request already exists on this shift.
  - `429 RATE_LIMITED`: Exceeded `300/min` per IP or `600/min` per user limit (`Retry-After`).

#### 2. `DELETE /api/v1/teams/:teamId/shifts/:shiftId/cover`
Clears `coverRequestedAt`, cancels any `PENDING` cover offer on the shift (`cause: "REQUESTER"`), writes `COVER_CANCELLED`, and bumps `calver:<teamId>`. Allowed at any time while active.
- **Minimum Role**: Current shift assignee only (any role).
- **Response** (`200 OK`): `{ "data": <ShiftObject> }` (`needsCover: false`, `pendingCoverOffer: null`).
- **Errors**:
  - `400 VALIDATION_ERROR` (the request was invalid): Invalid path or query parameters.
  - `401 UNAUTHENTICATED`, `402 TEAM_RESTRICTED`, `403 FORBIDDEN` (not assignee), `404 NOT_FOUND`, `409 ALREADY_RESOLVED` (no active cover request), `429 RATE_LIMITED`.

#### 3. `POST /api/v1/teams/:teamId/shifts/:shiftId/cover-offers`
Creates a `PENDING` cover offer on an open shift (`assigneeUserId === null` or `needsCover === true`) up to `startsAt`, writes `COVER_OFFERED`, and bumps `calver:<teamId>`. Empty request body `.strict()`.
- **Minimum Role**: Any current team member other than the current shift assignee.
- **Response** (`201 Created`): `{ "data": <CoverOfferObject> }`.
- **Errors**:
  - `400 VALIDATION_ERROR` (the request was invalid): Shift has already started (`"Shift has already started"`) or unexpected body/query fields.
  - `401 UNAUTHENTICATED`, `402 TEAM_RESTRICTED`.
  - `403 FORBIDDEN` (signed in but not allowed): Caller is offering to cover their own shift (`"You cannot offer to cover your own shift"`).
  - `404 NOT_FOUND` (does not exist or hidden): Team or shift not in team.
  - `409 SHIFT_NOT_OPEN`: Shift is assigned and not marked Needs cover (`"This shift is not open for cover"`).
  - `409 SHIFT_HAS_PENDING_SWAP`: A pending swap request already exists on this shift.
  - `409 COVER_OFFER_PENDING`: Another cover offer is already pending on this shift.
  - `409 SHIFT_OVERLAP`: Offering member already has an overlapping shift (`"This person already has a shift at that time"`).
  - `429 RATE_LIMITED`: Exceeded `300/min` per IP or `600/min` per user limit (`Retry-After`).

#### 4. `GET /api/v1/teams/:teamId/cover-offers?status=`
Lists cover offers newest first (`createdAt DESC, id DESC`), capped at `100` rows. `OWNER` and `MANAGER` see all team offers; `STAFF` see only their own (`offererUserId === viewerUserId`).
- **Minimum Role**: Any team member. Optional `status` query (`PENDING`, `APPROVED`, `DECLINED`, `CANCELLED`), `.strict()`.
- **Response** (`200 OK`): `{ "data": [<CoverOfferObject>, ...] }`.
- **Errors**: `400 VALIDATION_ERROR` (bad query/params), `401 UNAUTHENTICATED`, `404 NOT_FOUND`, `429 RATE_LIMITED`.

#### 5. `POST /api/v1/teams/:teamId/cover-offers/:offerId/withdraw`
Withdraws a `PENDING` offer back to `CANCELLED`, leaving `coverRequestedAt` unchanged, writes `COVER_CANCELLED` (`cause: "OFFERER"`), and bumps `calver:<teamId>`. Allowed at any time while `PENDING`. Empty body `.strict()`.
- **Minimum Role**: Offerer only (`403 FORBIDDEN` for all others including Owner/Manager).
- **Response** (`200 OK`): `{ "data": <CoverOfferObject> }`.
- **Errors**:
  - `400 VALIDATION_ERROR` (the request was invalid): Invalid path or query parameters, or unexpected body fields.
  - `401 UNAUTHENTICATED`, `402 TEAM_RESTRICTED`, `403 FORBIDDEN` (not the offerer), `404 NOT_FOUND`, `409 ALREADY_RESOLVED` (offer is no longer pending), `429 RATE_LIMITED`.

#### 6. `POST /api/v1/teams/:teamId/cover-offers/:offerId/approve`
Approves a `PENDING` cover offer, re-checks offerer membership and half-open overlap, reassigns `shifts.assigneeUserId = offererUserId`, clears `coverRequestedAt`, sets `APPROVED`, writes `COVER_APPROVED`, and bumps `calver:<teamId>` (does not bump `rosterver:<teamId>`). Allowed on a Manager or Owner's own shift. Empty body `.strict()`.
- **Minimum Role**: `OWNER` or `MANAGER` (`403 FORBIDDEN` for `STAFF`).
- **Response** (`200 OK`): `{ "data": <CoverOfferObject> }` (includes updated `shift`).
- **Errors**:
  - `400 VALIDATION_ERROR` (the request was invalid): Shift has already started (`"Shift has already started"`) or offerer is no longer a current team member.
  - `401 UNAUTHENTICATED`, `402 TEAM_RESTRICTED`.
  - `403 FORBIDDEN` (signed in but not allowed): Caller is `STAFF` (`"Insufficient permissions"`).
  - `404 NOT_FOUND`, `409 ALREADY_RESOLVED` (already approved/declined/cancelled), `409 SHIFT_NOT_OPEN` (shift is no longer open for cover), `409 SHIFT_OVERLAP` (offerer gained an overlapping shift), `429 RATE_LIMITED`.

#### 7. `POST /api/v1/teams/:teamId/cover-offers/:offerId/decline`
Declines a `PENDING` cover offer (`DECLINED`), leaving the shift record unchanged, writes `COVER_DECLINED`, and bumps `calver:<teamId>`. Allowed at any time while `PENDING`. Empty body `.strict()`.
- **Minimum Role**: `OWNER` or `MANAGER` (`403 FORBIDDEN` for `STAFF`).
- **Response** (`200 OK`): `{ "data": <CoverOfferObject> }`.
- **Errors**:
  - `400 VALIDATION_ERROR` (the request was invalid): Invalid path or query parameters, or unexpected body fields.
  - `401 UNAUTHENTICATED`, `402 TEAM_RESTRICTED`.
  - `403 FORBIDDEN` (signed in but not allowed): Caller is `STAFF` (`"Insufficient permissions"`).
  - `404 NOT_FOUND`, `409 ALREADY_RESOLVED` (already approved/declined/cancelled), `429 RATE_LIMITED`.

Evidence: `server/test/cover.test.ts`, `server/test/swaps.test.ts`, `server/test/shifts.test.ts`, `server/test/route-validation.test.ts`, and `server/test/phase23-removal-roster-cache.test.ts`.
