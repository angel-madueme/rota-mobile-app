# 0048: Swaps Rules, Lock Order, Auto-Cancel, Activity Events, and Cascade Finding

Status: accepted  
Date: 2026-12-07  

Amended by decision 0053: the current swap API has seven endpoints and requires target consent; its button rules replace the earlier swap actions below.

## Context and Problem

Phase 21 implements the Milestone 3 Shift Swaps API (`FR-SWAP-01` to `FR-SWAP-02`, PRD section 11) and auto-cancellation hooks inside Phase 19 shift mutations (`shifts.repository.ts`, `shifts.service.ts`) across team shards without adding migrations or new database indexes.

## Decisions

### 1. Endpoints, Scope, Paging, and Requester/Approver Rules

- **Routes:** Only the five PRD section 11 endpoints under `/api/v1/teams/:teamId` (`POST /swaps`, `GET /swaps?status=`, `POST /swaps/:swapId/approve`, `POST /swaps/:swapId/reject`, `POST /swaps/:swapId/cancel`) are exposed, with no detail route. All five use `requireAuthChain()` (`600/min` per-user rate limit), `validateParams`, and `requireTeamContext()`.
- **Request (`POST /swaps`):** Strict body `{ shiftId, targetUserId }` (no reason, no second shift). Check order inside the transaction locks the shift first so team existence (`404 NOT_FOUND`) and assignee ownership (`403 FORBIDDEN`, including unassigned shifts) execute before target checks. Any team role (`OWNER`, `MANAGER`, `STAFF`) may request a swap for a shift currently assigned to them, provided the shift starts in the future (`startsAt > now`, else `400 VALIDATION_ERROR`), the target is another current team member (`400 VALIDATION_ERROR`), and the target has no overlapping shift (`409 SHIFT_OVERLAP`, `FR-SWAP-01`).
- **One pending swap per shift (`swap_requests_shift_id_pending_key`):** Any second `PENDING` swap request for the same shift returns `400 VALIDATION_ERROR` with `"This shift already has a pending swap request"`. Both an in-transaction `PENDING` check and outer `P2002`/`23505` unique-violation handling enforce this deterministically under concurrency.
- **Approve & reject (`POST /swaps/:swapId/approve`, `/reject`):** `requireRole('MANAGER')` runs before swap lookups so `STAFF` always receive `403 FORBIDDEN`, while cross-team/unknown `swapId` returns `404 NOT_FOUND`. An `OWNER` or `MANAGER` who is also the requester or target is allowed to approve or reject.
- **Approve overlap & optimistic version guard:** Approval verifies target membership (`400 VALIDATION_ERROR`), checks half-open `[startsAt, endsAt)` overlap via `ShiftsRepository.hasOverlappingAssigneeShift` (`409 SHIFT_OVERLAP`, leaving swap `PENDING` and shift unchanged), updates `swap_requests` conditionally (`WHERE id = ... AND team_id = ... AND status = 'PENDING' AND version = ...`, incrementing `version`; 0 affected rows returns `409 ALREADY_RESOLVED`), updates `shifts.assigneeUserId`, inserts `SWAP_APPROVED` in the same transaction, and bumps `calver:<teamId>` strictly after commit.
- **Cancel (`POST /swaps/:swapId/cancel`):** Visibility precedes requester checks so `STAFF` who are neither requester nor target receive `404 NOT_FOUND`; visible non-requesters (`STAFF` target, `MANAGER`, `OWNER`) receive `403 FORBIDDEN`; non-pending swaps return `409 ALREADY_RESOLVED`.
- **Visibility & cap (`GET /swaps?status=`):** `OWNER` and `MANAGER` see all team swaps; `STAFF` see only swaps where they are requester or target. Because the PRD defines no cursor/offset pagination for swaps, responses return newest first (`createdAt DESC, id DESC`) with a hard cap of `100` (`MAX_SWAPS_LIST_LIMIT`). Responses return `shift: { id, title, startsAt, endsAt, assigneeUserId }` (or `null` if the shift was hard-deleted) and never include user emails.

### 2. Deadlock-Free Lock Order Across Shifts and Swaps

Every write transaction touching shifts and swaps acquires locks strictly in one global partial order:
1. **`shifts` row lock** (`SELECT ... FROM shifts WHERE id = $shiftId AND team_id = $teamId FOR UPDATE`)
2. **Assignee advisory lock** (`pg_advisory_xact_lock(hashtext(teamId), hashtext(userId))` via `acquireAssigneeShiftLock`)
3. **`swap_requests` lock / conditional update** (`SELECT ... FOR UPDATE` + `UPDATE ... WHERE status = 'PENDING' AND version = ...` or insert guarded by `swap_requests_shift_id_pending_key`)

For `approve`, `reject`, and `cancel`, an unlocked lookup first resolves `shiftId` so the transaction never locks `swap_requests` before `shifts`. Because every operation acquires locks monotonically in `(1) -> (2) -> (3)` and at most one lock per tier, circular waits cannot occur.

### 3. Auto-Cancel and Stop Trigger 2 Cascade Finding

- **Shift edit (`PATCH /shifts/:shiftId`):** In the same shard transaction, if `startsAt`, `endsAt`, or `assigneeUserId` actually changes, any `PENDING` swap on that shift is updated to `CANCELLED` (`version + 1`, `resolvedAt`, `resolvedBy`) with a `SWAP_CANCELLED` (`cause: "SHIFT_CHANGED"`) activity event. Editing only `title` or `note` leaves pending swaps untouched.
- **No FK cascade in Shard Migration A (Stop Trigger 2):** Inspection of `server/prisma/shard/schema.prisma` and `20261205152500_m3_swap_requests_activity_events_and_shift_check/migration.sql` confirms `swap_requests.shift_id` has **no** foreign key constraint (`ON DELETE CASCADE`) to `shifts.id`. Hard-deleting a shift therefore does not cascade-delete `swap_requests` rows. Without modifying the schema, `deleteShiftWithActivity` locks the shift `FOR UPDATE`, updates any `PENDING` swap row to `CANCELLED` and inserts `SWAP_CANCELLED` (`cause: "SHIFT_DELETED"`) before deleting the shift and writing `SHIFT_DELETED` in one shard transaction. `GET /swaps` returns `shift: null` for cancelled swaps whose shift no longer exists.

### 4. Activity Event Catalog Additions (`activity_events`)

All swap mutations and auto-cancels write one row to `activity_events` in the same shard transaction, using `subjectId = swap.id` and lowercased email snapshots without reusing the word `subject` for emails:
- `SWAP_REQUESTED`, `SWAP_APPROVED`, `SWAP_REJECTED`: `{ swapId, shiftId, shiftTitle, shiftStartsAt, shiftEndsAt, requesterEmail, targetEmail, actorEmail }`
- `SWAP_CANCELLED`: same payload plus `cause` (`"REQUESTER"` | `"SHIFT_CHANGED"` | `"SHIFT_DELETED"`).

## Consequences

- Concurrent double-approvals, burst swap requests, and simultaneous shift edits serialize deterministically with zero deadlocks and no schema migrations.
- `docs/API-CONTRACT.md` section 11 matches the live swaps routes and error envelopes.
