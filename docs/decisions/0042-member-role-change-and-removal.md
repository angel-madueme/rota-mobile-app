# 0042: Member Role Change and Removal in Milestone 2

Status: accepted  
Date: 2026-12-02  

## Context and Problem

Completing Milestone 2 (`FR-TEAM-04`, `FR-PERM-01`, `FR-PERM-02`, `FR-SYS-05`, `D-01`, `D-02`, `D-20`) requires Owner-only server endpoints to change a member's role (`MANAGER` or `STAFF`) and remove a member from a team, while upholding strict single-Owner invariants, live seat accounting, immediate membership revocation, and cross-team `404` isolation.

Because shifts management, swap requests, activity events, and roster caching belong to Milestone 3 (and `swap_requests` and `activity_events` tables do not exist in `server/prisma/shard/schema.prisma` yet), Milestone 2 removal cannot cascade into shard shift or swap tables.

## Decisions

### 1. Endpoints, Authorization, and Middleware Order
- Routes under `/api/v1` (matching PRD Section 11):
  - `PATCH /api/v1/teams/:teamId/members/:userId` (role change)
  - `DELETE /api/v1/teams/:teamId/members/:userId` (member removal)
- Only the team's `OWNER` is permitted. `MANAGER` and `STAFF` callers receive `403 FORBIDDEN` (`"Insufficient permissions"`). Non-members and callers from other teams receive `404 NOT_FOUND` (`"Team not found"`). Unauthenticated callers receive `401 UNAUTHENTICATED`.
- Standard authenticated limits apply (`300` requests/min per IP via `generalIpRateLimit` and `600` requests/min per user via `perUserRateLimit` inside `requireAuthChain()`, both fail-open per PRD Section 12.5 "Everything else").
- Both routes follow the existing team and invite middleware order (`FR-SEC-03` and `.agents/rules/backend-architecture.md` Section 3):
  1. `requireAuth()` (`401 UNAUTHENTICATED`)
  2. `perUserRateLimit` (`429 RATE_LIMITED`)
  3. `validateParams(memberParamsSchema)` (`400 VALIDATION_ERROR`)
  4. `requireTeamContext()` reading fresh from the primary global DB (`404 NOT_FOUND` for non-members)
  5. `requireRole('OWNER')` (`403 FORBIDDEN` for non-Owners)
  6. `validateBody(updateMemberRoleSchema)` on `PATCH` (`400 VALIDATION_ERROR` for invalid bodies, missing fields, unknown keys via `.strict()`, or `role: 'OWNER'`)
  7. Service and repository target checks (`404 NOT_FOUND` if target is not a member of `:teamId`; `403 FORBIDDEN` with fixed message `"This action is not allowed for the team owner"` for Owner protection violations).

### 2. Owner Protections, Role Change, and Concurrency Locking
- Role change accepts only `MANAGER` or `STAFF`. Setting `OWNER` is rejected at Zod validation (`400 VALIDATION_ERROR`, consistent with `POST /api/v1/teams/:teamId/invites`), and setting a member to the role they already hold returns `200 OK` with no write needed.
- Both `MembersRepository.updateMemberRole` and `MembersRepository.removeMember` execute inside one global-database transaction that locks the target `memberships` row first using parameterized SQL (`SELECT ... FROM memberships WHERE team_id = $1 AND user_id = $2 FOR UPDATE`) and re-checks both `targetMembership.role === 'OWNER'` and `team.ownerId === userId` after acquiring the lock.
- Simultaneous attempts to demote or remove the Owner both fail with `403 FORBIDDEN`. Simultaneous role changes on the same non-owner member serialize cleanly so one consistent role persists. Simultaneous removals serialize so the first succeeds (`200 OK`) and the second sees zero locked rows and returns `404 NOT_FOUND`.
- The `.agents/rules/database-and-sharding.md` Section 4 team row lock (`SELECT ... FOR UPDATE` on `teams`) applies to invite creation and billing changes rather than member role or removal mutations.

### 3. Removal Scope, Deferred Cleanup, and Live Seat Accounting
- Removal deletes **only** the target `Membership` row scoped by `(teamId, userId)` in the global database. It does not delete the `User` account, sessions, other teams' memberships, or pending invites on the team.
- Because `requireTeamContext` reads `memberships` fresh from the primary global database on every request (never cached, Rule N-13), a removed member's next request to any route on that team fails immediately with `404 NOT_FOUND`. A removed person can be invited again (`POST /api/v1/teams/:teamId/invites`) and accept (`POST /api/v1/invites/accept`).
- Seat usage is derived live (`membership.count + active pending invite.count` in `InvitesRepository.createOrRefreshInvite`), with no stored seat counter. Deleting a membership frees one seat immediately.
- **Deferred to Milestone 3:** `FR-TEAM-04` cleanup of the removed member's unassigned future shifts, cancelled pending swap requests, and shard `activity_events` (as well as `roster:<teamId>` cache invalidation) is deferred to Milestone 3 when shifts, swaps, and the activity feed ship.
- **PRD Audit Summary (Milestone 2):** Ownership transfer is out of scope (`D-01`), "leave team" is not in the PRD, push notifications are out of scope for member role change and removal in Milestone 2 (`FR-PUSH-05`, Milestone 4), and activity-log entries apply only to Milestone 3 removal cleanup.

### 4. Response Shapes
- `PATCH /api/v1/teams/:teamId/members/:userId` returns `200 OK` with `{ data: { membership: { id, teamId, userId, role, createdAt } } }`, matching `POST /api/v1/invites/accept`.
- `DELETE /api/v1/teams/:teamId/members/:userId` returns `200 OK` with `{ data: { id, userId, removed: true } }`, matching the HTTP `200` `{ data: { id, revoked: true } }` confirmation pattern of `DELETE /api/v1/teams/:teamId/invites/:inviteId` while including `userId` alongside membership `id`.

## Consequences

- `server/src/modules/members/` (`members.schema.ts`, `members.repository.ts`, `members.service.ts`, `members.routes.ts`) and `server/src/app.ts` implement and mount both routes.
- `server/test/members-manage.test.ts`, `server/test/teams.test.ts`, and `server/test/route-validation.test.ts` prove permission matrix, cross-team isolation, Owner protection, live seat freeing, immediate `404` on next request, re-invite/accept, and concurrency safety.
- `docs/PRD.md`, `docs/API-CONTRACT.md`, and `AGENTS.md` reflect the Milestone 2 behavior and Milestone 3 cleanup deferral.
