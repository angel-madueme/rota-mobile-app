# 0049: Member Removal Shard Cleanup, Retry Runner, and Versioned Roster Cache

Status: accepted  
Date: 2026-12-08  

## Problem

Milestone 2 (`0042`) left `DELETE /api/v1/teams/:teamId/members/:userId` deleting only the `memberships` row in `rota_global`, deferring shift/swap cleanup, activity events, and the team roster cache to Milestone 3 (`FR-TEAM-04`, `FR-SYS-04`, `0046`). Because `memberships` lives in `rota_global` while `shifts`, `swap_requests`, and `activity_events` live on the team's shard (`rota_shard_0` / `rota_shard_1`), one database transaction cannot cover both sides. We need a safe execution order, an idempotent shard cleanup path, deterministic lock ordering against concurrent swap approvals, and a team-scoped Redis roster cache with complete invalidation.

## Options Considered

1. **Two-database execution order**
   - *Option A:* Clean up shard rows first, then delete the global membership row. Rejected: if cleanup commits and global deletion fails (or between the two commits), the member still retains API access and can still be assigned shifts or create swaps on the team.
   - *Option B (chosen):* Delete the global membership row first (`FOR UPDATE` in `rota_global`), bump `rosterver:<teamId>`, and then run idempotent shard cleanup through the in-process retry runner (`0046` item 3). Access and seat usage update immediately, and `requireTeamContext` / `approveSwap` / `createShift` immediately see the user is no longer a member.

2. **Swap handling on removal**
   - *Option A:* Delete all `swap_requests` rows referencing the removed member. Rejected: destroys `APPROVED`, `REJECTED`, and `CANCELLED` history and breaks Phase 22's `"Former team member"` display in `SwapCard` for remaining team members.
   - *Option B (chosen):* Explicitly update only `PENDING` swaps where the removed user is `requesterId` or `targetUserId` to `CANCELLED` (`version + 1`), keeping `APPROVED`, `REJECTED`, and `CANCELLED` rows as history.

3. **Roster cache key pattern**
   - *Option A:* Plain unversioned key `roster:<teamId>` with Redis `DEL`.
   - *Option B (chosen):* Versioned key pattern matching Decision `0047`: `rosterver:<teamId>` plus `roster:<teamId>:v<version>` with `300 s` TTL (`ROSTER_CACHE_TTL_SECONDS = 300`), refining PRD 12.4's literal `roster:<teamId>` entry without editing `docs/PRD.md`.

## Choice and Implementation Details

### 1. Removal Order, Idempotent Shard Cleanup, and Known Limit
1. **Permissions and HTTP behavior (unchanged):** Only the team `OWNER` may remove a non-owner member (`requireRole('OWNER')`). `MANAGER` and `STAFF` receive `403 FORBIDDEN`; Owner self-removal receives `403 FORBIDDEN`; non-members and already-removed members receive `404 NOT_FOUND` (no leak of prior membership).
2. **Step 1 (Global DB):** Inside `MembersRepository.removeMember`, lock the target `memberships` row (`SELECT ... FROM memberships WHERE team_id = $1 AND user_id = $2 FOR UPDATE`), verify `team.ownerId` and `targetMembership.role !== 'OWNER'`, read `team.shardIndex`, and delete only `(teamId, userId)`.
3. **Step 2 (Roster invalidation):** Strictly after global commit, increment `rosterver:<teamId>` (`bumpCacheVersion`).
4. **Step 3 (Shard DB cleanup with in-process retry runner):** `MembersService.cleanupRemovedMemberWithRetry` runs `cleanupRemovedMemberOnce` up to 3 attempts in process (`SHARD_TRANSACTION_OPTIONS`), executing a single atomic shard transaction:
   - Lock order (per Decision `0048` and `.agents/rules/database-and-sharding.md` section 4):
     1. Lock affected `shifts` rows `FOR UPDATE` in deterministic `id ASC` order (`(assignee_user_id = removedUserId AND starts_at > now)` OR referenced by a `PENDING` swap involving `removedUserId`).
     2. Acquire assignee advisory lock `pg_advisory_xact_lock(hashtext(teamId), hashtext(removedUserId))`.
     3. Lock `PENDING` `swap_requests` rows where `requester_id = removedUserId OR target_user_id = removedUserId` `FOR UPDATE` in `id ASC` order.
   - **Future shifts (`startsAt > now`):** Set `assigneeUserId = null` (`updatedAt = now`) and record `SHIFT_UPDATED` in the same transaction (`actorId = removing Owner`, `actorEmail = removing Owner's email`, `changes: { assigneeUserId: { old, new: null }, assigneeEmail: { old, new: null } }`). Shifts with `startsAt <= now` keep their assignee and emit no events.
   - **Pending swaps:** Conditional update (`WHERE id = ... AND team_id = ... AND status = 'PENDING' AND version = ...`) to `status = 'CANCELLED'`, `version + 1`, `resolvedAt = now`, `resolvedBy = removing Owner`. Record `SWAP_CANCELLED` in the same transaction with a new `SwapCancelCause` payload value `'MEMBER_REMOVED'` (`activity.types.ts`), keeping all existing activity event types unchanged (no new event type added) and preserving email snapshots (`requesterEmail`, `targetEmail`, `actorEmail`).
   - **Idempotency and repeat `DELETE` cleanup:** Events are written only when rows actually change. Re-running `cleanupRemovedMemberOnce` or `cleanupRemovedMemberWithRetry` finds 0 matching future shifts and 0 `PENDING` swaps, changes nothing, and writes zero duplicate activity events. If the Owner repeats `DELETE /api/v1/teams/:teamId/members/:userId` for a user who is no longer a team member (already removed or never a member), `requireAuth`, `requireTeamContext`, and `requireRole('OWNER')` run in order first, and then the service runs `cleanupRemovedMemberWithRetry` before returning the same `404 NOT_FOUND` response (`"Member not found"`), leaking no existence or error details. Managers and Staff still receive `403 FORBIDDEN` and never trigger cleanup.
   - **Post-commit invalidation:** Strictly after shard commit, initial removal (`200`) increments `calver:<teamId>`; repeat `DELETE` cleanup (`404`) increments `calver:<teamId>` only when rows actually changed (`unassignedShiftCount > 0 || cancelledSwapCount > 0`), leaving `calver:<teamId>` untouched on no-op repeat calls or never-member `userId`s.
   - **Timeout / exhausted retries:** If all 3 retry attempts fail or hit a shard transaction timeout, `cleanupRemovedMemberWithRetry` logs `{ teamId, userId }` only (never emails), and `errorHandler` returns `500 INTERNAL` with no SQL, stack trace, or internal details leaked.
5. **Known Limit (Milestone 3):** Because `cleanupRemovedMemberWithRetry` runs in process (Decision `0046` item 3), if the server crashes or all 3 cleanup retries fail after the global membership delete commits, the Owner repeating `DELETE /api/v1/teams/:teamId/members/:userId` finishes the shard cleanup cleanly before receiving `404 NOT_FOUND`. What is still not covered in Milestone 3 is automatic background recovery if the whole server process crashes between the two databases and the Owner does not retry `DELETE`; automatic background retry arrives with the Milestone 4 BullMQ job queue.

### 2. Roster Cache (`GET /api/v1/teams/:teamId/members`)
- **Keys and TTL:** Version counter `rosterver:<teamId>` (default `"0"` when unset) and payload key `roster:<teamId>:v<version>`, cached with `ROSTER_CACHE_TTL_SECONDS = 300` (5 minutes).
- **Isolation & middleware ordering:** `teams.routes.ts` runs `requireTeamContext()` against the primary global database before `getTeamMembers`, so non-members always receive `404 NOT_FOUND` with zero cache reads or writes. Keys are scoped strictly by `teamId`. Response data is identical across `CACHE_ENABLED=true` and `CACHE_ENABLED=false`, and Redis errors fall back transparently to PostgreSQL via `cache.ts`.
- **Invalidation paths (all bumped strictly after DB commit):**
  1. `InvitesService.acceptInvite`: bumps `rosterver:<teamId>` when a new membership row is created.
  2. `MembersService.updateMemberRole`: bumps `rosterver:<teamId>` when a member's role changes.
  3. `MembersService.removeMember`: bumps `rosterver:<teamId>` immediately after global membership deletion commits.
  (Initial team creation via `createTeam` allocates a fresh `teamId` whose `roster:<teamId>:v0` has no prior cached entry.)

## Consequences

- Removed members lose team access and free a seat immediately, while their future shifts become unassigned, pending swaps are cancelled cleanly (`MEMBER_REMOVED`), and past shifts and resolved swap history stay intact for remaining staff (`"Former team member"`).
- Concurrent `DELETE /members/:userId` and `POST /swaps/:swapId/approve` serialize cleanly along the shard lock order with zero deadlocks and no half-applied state.
- `GET /teams/:teamId/members` serves repeat team reads from Redis and reflects invite acceptance, role changes, and removals immediately.
- `docs/API-CONTRACT.md` documents the `SWAP_CANCELLED` `MEMBER_REMOVED` cause and Milestone 3 cleanup behavior without changing route paths or response shapes.
