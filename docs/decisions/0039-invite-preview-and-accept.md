# 0039: Invite Preview, Invite Accept, and /l/invite Landing Page

Status: accepted  
Date: 2026-11-30  

## Context and Problem

Phase 14 implemented invite creation, pending invite listing, and invite revocation (`POST/GET/DELETE /api/v1/teams/:teamId/invites`, Decision `0037`). Completing Milestone 2 (`FR-TEAM-02`, `FR-TEAM-03`, `FR-AUTH-07`, `FR-LINK-01`, `FR-AUTH-06`, `FR-SEC-03`) requires server endpoints for previewing and accepting an invite token plus the `GET /l/invite` HTTPS landing page, while ensuring:
1. Email scanners or repeated previews never burn a single-use invite token or reveal which invalid state (unknown, expired, revoked, accepted) applies.
2. Unverified accounts cannot verify whether an invite token exists or hijack an invited email (`FR-AUTH-07`).
3. Concurrent accepts cannot create duplicate memberships, and accepting an existing pending invite does not trigger false seat-limit rejections (`D-20`).
4. Raw invite tokens never appear in landing HTML responses, logs, or API error messages.
5. `FR-TEAM-02` copy-link support conflicts with hash-only token storage until a later client/flow design lands.

## Decisions

### 1. Invite Preview (`POST /api/v1/invites/preview`)
- Public endpoint (no sign-in required) accepting JSON body `{ token }` (strict Zod schema).
- Looks up an active pending invite (`acceptedAt` is null, `revokedAt` is null, `expiresAt > now`) by SHA-256 `tokenHash`. Never modifies or consumes the invite.
- Valid pending invite returns `200 OK` with `{ data: { email, role, teamName } }`.
- Any invalid token (unknown, expired, revoked, or already accepted) returns the identical `410 TOKEN_USED` (this link is no longer valid) with message `"This link is no longer valid"`.
- Malformed body returns `400 VALIDATION_ERROR` (the request was invalid).

### 2. Invite Accept (`POST /api/v1/invites/accept`)
- Requires authentication (`401 UNAUTHENTICATED`, not signed in, otherwise). Body `{ token }` (strict Zod schema).
- Reads the accepting user fresh from the primary global database (never trusting JWT claims beyond user and session id) inside one global-database transaction that locks the matching `invites` row with `SELECT ... FROM invites WHERE token_hash = $1 FOR UPDATE`:
  - **(a)** Unverified user email (`emailVerifiedAt` is null): returns `403 EMAIL_NOT_VERIFIED` first, **before any invite token lookup**, so an unverified user learns nothing about the token.
  - **(b)** Invite missing, accepted, revoked, or expired: returns `410 TOKEN_USED` (this link is no longer valid) with `"This link is no longer valid"`.
  - **(c)** Lowercased user email differs from lowercased invite email: returns `403 FORBIDDEN` (signed in but not allowed) with `"This invite was sent to a different email address."` The error contains neither email nor the team name, and the invite is NOT consumed.
  - **(d)** User is already a member of that team: marks the invite accepted (`acceptedAt = now`), leaves the existing membership and role unchanged, and returns `200 OK` with `{ membership, team }`.
  - **(e)** Otherwise creates the `Membership` row with the invited role and marks `invite.acceptedAt = now` in the same transaction.
  - **(f)** No seat check runs on accept because pending invites already occupy a seat (`D-20`). No `SEAT_LIMIT_REACHED` path exists on accept.
- Response (`200 OK`): `{ data: { membership: { id, teamId, userId, role, createdAt }, team: { id, name } } }`.
- Neither roster caching (`roster:<teamId>`) nor read-your-own-writes (`ryow:<userId>`) helpers exist in the server codebase yet (`teams.repository.ts` queries the primary global database directly), so no cache invalidation or `ryow:` calls are added in this phase.

### 3. Rate Limits and Fail-Closed Policy
- Redis-backed rate limits run **before body validation** in the same style as `inviteCreateIpOwnerRateLimit`, configured with `failClosed: true` (matching Decision `0037`):
  - `POST /api/v1/invites/preview`: `30` per hour per IP.
  - `POST /api/v1/invites/accept`: `30` per hour per IP and `20` per hour per signed-in user.
- Exceeding a limit returns `429 RATE_LIMITED` (too many requests) with `Retry-After`. When Redis is unavailable, both routes fail closed with HTTP `503` (service temporarily unavailable, error code `INTERNAL`).
- Rate-limit numbers are defined as named constants in `server/src/modules/invites/invites.constants.ts`.

### 4. Landing Page (`GET /l/invite`)
- Follows the existing `/l/magic` and `/l/reset` static HTML + `/l/landing.js` pattern in `server/src/routes/landing.ts` (Decisions `0017` and `0022`).
- Responds with static `LANDING_HTML` carrying `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, and `X-Robots-Tag: noindex`, a visible `"Open Rota"` button, and the `"app may not be installed"` notice delayed by 2 seconds (`blur` / `visibilitychange` hides it).
- `/l/landing.js` validates `?token=` against `TOKEN_PATTERN` (`/^[A-Za-z0-9_-]{1,128}$/`), URL-encodes valid tokens into `rota://invite?token=<token>`, and falls back to `rota://login` when missing or malformed so no token (valid or invalid) is ever reflected into rendered HTML.
- Never queries or updates the database. Request URL query tokens are redacted by `sanitizeUrl` in `pinoHttp`, and `REDACTED_PATHS` redacts `req.query.token` and `req.body.token`.

### 5. Copy Invite Link Deferred to Phase 18
- Invites store only the SHA-256 `tokenHash`, and `POST /api/v1/teams/:teamId/invites` does not return the raw token or share link.
- The "Owner can copy the invite link" part of `FR-TEAM-02` is deferred to Phase 18.

## Consequences
- `docs/PRD.md`, `.agents/rules/security.md`, `AGENTS.md`, and `docs/API-CONTRACT.md` document preview, accept, their fail-closed limits, landing token privacy, and the Phase 18 deferral.
- `server/test/landing.test.ts` replaces the old Milestone 1 placeholder test asserting `404` for `/l/invite` with behavior and security tests for `GET /l/invite`.
- Roster cache invalidation and `ryow:` tracking will hook into invite acceptance when caching/replica routing lands in Milestone 3 and Milestone 6.
