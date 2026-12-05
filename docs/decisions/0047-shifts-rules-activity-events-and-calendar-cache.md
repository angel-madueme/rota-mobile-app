# 0047: Shifts API Rules, Concurrency Lock, Activity Event Catalog, and Calendar Cache

Status: accepted  
Date: 2026-12-05  

## Context and Problem

Phase 19 implements the Milestone 3 Shifts API (`FR-SHIFT-01` to `FR-SHIFT-03`), `TeamScope` shard context propagation, Shard Migration A tables (`swap_requests` and `activity_events`), transaction-safe assignee overlap locking, initial activity event emission, and Redis calendar caching (`FR-SYS-04`). Several ambiguities and rule alignment points surfaced during PRD review and were resolved through explicit rulings from Angel on 2026-12-05.

## Decisions

### 1. Shifts API Field Names, Permissions, and Route Boundaries

- **Field names & hard delete:** API request and response JSON use PRD section 10.2 / Prisma camelCase names: `id`, `teamId`, `title`, `startsAt`, `endsAt`, `assigneeUserId`, `note`, `createdBy`, `createdAt`, `updatedAt`. `DELETE /api/v1/teams/:teamId/shifts/:shiftId` performs a hard delete (`{ id, deleted: true }`) because `shifts` in `server/prisma/shard/schema.prisma` has no soft-delete column.
- **Endpoints built:** Strictly the four PRD section 11 shift routes:
  - `GET /api/v1/teams/:teamId/shifts?from=&to=` (any team member; returns the full team calendar sorted by `startsAt ASC, id ASC`, omitting member emails; `"My shifts"` is filtered client-side).
  - `POST /api/v1/teams/:teamId/shifts` (`OWNER` or `MANAGER`).
  - `PATCH /api/v1/teams/:teamId/shifts/:shiftId` (`OWNER` or `MANAGER`).
  - `DELETE /api/v1/teams/:teamId/shifts/:shiftId` (`OWNER` or `MANAGER`; `STAFF` receives `403 FORBIDDEN` leaving the shift untouched).
- **No shift detail route in Phase 19 (M4 note):** `GET /api/v1/teams/:teamId/shifts/:shiftId` is **not** added in Phase 19 because it is absent from PRD section 11. Note for Milestone 4: push notification deep links (`shift/:id`, `FR-PUSH-04`) will need a shift detail endpoint, which will require an explicit PRD section 11 update at that time.
- **Auth & team context pipeline:** Routes use `...requireAuthChain()`, `validateParams(...)`, `requireTeamContext()`, and `requireRole('MANAGER')` (on mutations), identical to `members.routes.ts`. Unverified callers without team membership receive `404 NOT_FOUND` on all `/teams/:teamId/shifts*` routes (consistent with `FR-PERM-02` and all existing `/teams/:teamId/*` permission matrix rows).
- **TeamScope propagation (`sharding-and-read-routing` skill fulfillment):** `TeamScope = { teamId, shardIndex }` in `server/src/lib/shard-routing.ts` is attached to `req.teamContext.scope` by `requireTeamContext()` using the team's stored `team.shardIndex` from the global database. Background jobs that run outside HTTP requests must load `TeamScope` strictly through `loadTeamScope(teamId)` in `server/src/lib/shard-routing.ts` rather than recomputing `assignShardIndex()`.

### 2. Validation, Past Shifts, Membership Checks, Overlap, and Indexes

- **Past shifts allowed:** Owners and Managers may create, edit, and delete shifts in the past (`startsAt` / `endsAt` before current UTC time).
- **Duration, strict bodies, and query bounds:**
  - `title` is required, trimmed, 1 to 120 characters.
  - `note` is optional/nullable, trimmed, max 500 characters (whitespace-only trims to `null`).
  - `startsAt` and `endsAt` require ISO-8601 date-time strings with timezone offset or `Z`, stored as UTC `timestamp(3)`. `endsAt` must be strictly after `startsAt`, and duration must be at most 24 hours (`MAX_SHIFT_DURATION_HOURS = 24`). Overnight shifts crossing UTC/team midnight are allowed.
  - `PATCH` uses `.strict()`, rejects unknown keys, rejects empty objects (`"At least one field must be provided"`), merges partial timestamps/fields against the existing row inside both the pre-check and the `FOR UPDATE` transaction, validates `0 < duration <= 24h`, and allows `assigneeUserId: null` to unassign.
  - `GET /shifts` requires both `from` and `to` (ISO-8601 with offset or `Z`), rejects unknown query parameters, requires `to > from`, and caps `to - from` at 31 days (`MAX_CALENDAR_RANGE_DAYS = 31`).
- **Assignee membership rule:** When `assigneeUserId` is non-null on `POST` or `PATCH`, the service checks current team memberships in the primary global database (`getGlobal('write')`). If the user is not an active member of `teamId`, the server returns `400 VALIDATION_ERROR` with `"Assignee must be a current member of this team"`. Removed members cannot be assigned.
- **Half-open overlap `[startsAt, endsAt)`:** Two shifts assigned to the same non-null `assigneeUserId` within the same `teamId` conflict if and only if `existing.startsAt < newEndsAt AND existing.endsAt > newStartsAt`. Touching boundaries (for example `06:00-14:00` and `14:00-22:00`) do not overlap. Unassigned shifts (`assigneeUserId: null`) never conflict. `PATCH` excludes the target `shiftId`. Overlap returns `409 SHIFT_OVERLAP`.
- **Existing PRD 10.2 indexes + `shifts_duration_check` constraint:** No extra index was added to `shifts`; it keeps strictly `(team_id, starts_at)` and `(team_id, assignee_user_id, starts_at)`. Both `listShiftsInRange` and `hasOverlappingAssigneeShift` bound the index scan with `starts_at >= bound - 24 hours` (`SHIFT_OVERLAP_LOOKBACK_MS`). This optimization relies on the database CHECK constraint `shifts_duration_check` (`"ends_at" > "starts_at" AND "ends_at" - "starts_at" <= interval '24 hours'`) added in Shard Migration A. Phase 24's `db:seed` must enforce `0 < ends_at - starts_at <= 24h` on every generated shift.

### 3. Concurrency Serialization and Advisory Lock Rule Note

- Inside `ShiftsRepository.createShiftWithActivity` and `updateShiftWithActivity`, whenever a non-null `assigneeUserId` is set, the repository acquires a PostgreSQL transaction-scoped advisory lock keyed on `(teamId, assigneeUserId)` before running the overlap query:
  ```sql
  SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))::text AS lock_ack
  ```
  implemented in a single small repository helper (`acquireAssigneeShiftLock`) via parameterized tagged-template `$queryRaw` (citing this Decision 0047). This serializes concurrent overlap checks for the same `(teamId, assigneeUserId)` without blocking writes for other assignees or unassigned shifts.
- `updateShiftWithActivity` and `deleteShiftWithActivity` also lock the target shift row (`SELECT ... FROM shifts WHERE id = $1 AND team_id = $2 FOR UPDATE`) inside the shard transaction before applying updates/deletes and recording the activity event.
- **Rule note:** Today `.agents/rules/database-and-sharding.md` (section 3, line 67) explicitly lists only cursor row comparisons (alongside `FOR UPDATE` row locks in section 4 of that rule) for parameterized `$queryRaw` raw SQL. That rule should be updated (and `AGENTS.md` bumped to `2.22`) upon Angel's approval to explicitly allow parameterized tagged-template `$queryRaw` for row locks and transaction-scoped advisory locks (`pg_advisory_xact_lock`).

### 4. Activity Event Catalog (`activity_events`)

All shift mutations write one row to `activity_events` inside the **same shard `$transaction`** as the `shifts` write. If writing the activity event fails, the entire shift write rolls back cleanly.

- **`actorId`**: Caller's `userId`.
- **`subjectId`**: Target `shift.id`.
- **Naming convention**: `SHIFT_CREATED`, `SHIFT_UPDATED`, `SHIFT_DELETED` (defined in `ACTIVITY_EVENT_TYPES`, leaving room for Phase 21 `SWAP_*` and Phase 23 `MEMBER_*` / cleanup event types without renaming).
- **Email snapshots**: `actorEmail` and `assigneeEmail` store lowercased user emails as they existed at mutation time so removed members continue rendering in feeds without cross-DB lookups (`findTeamMemberEmailMap` with fallback to `findUserEmailById` for prior assignees removed from the team before edit/delete; `null` if unassigned or user record gone). No secrets or tokens are ever stored.
- **Payload shapes:**
  - `SHIFT_CREATED`:
    ```json
    {
      "actorEmail": "manager@example.com",
      "assigneeEmail": "staff@example.com",
      "title": "Morning Kitchen",
      "startsAt": "2026-12-10T09:00:00.000Z",
      "endsAt": "2026-12-10T17:00:00.000Z",
      "assigneeUserId": "usr_123",
      "note": "Prep sauces"
    }
    ```
    (`assigneeEmail` and `assigneeUserId` are `null` for unassigned shifts; `note` is omitted when `null`).
  - `SHIFT_UPDATED` (sparse `changes` object recording only fields that actually changed):
    ```json
    {
      "actorEmail": "owner@example.com",
      "assigneeEmail": "staffb@example.com",
      "changes": {
        "title": { "old": "Morning Kitchen", "new": "Pastry Prep" },
        "startsAt": { "old": "2026-12-10T09:00:00.000Z", "new": "2026-12-10T10:00:00.000Z" },
        "endsAt": { "old": "2026-12-10T17:00:00.000Z", "new": "2026-12-10T18:00:00.000Z" },
        "assigneeUserId": { "old": "usr_a", "new": "usr_b" },
        "assigneeEmail": { "old": "staffa@example.com", "new": "staffb@example.com" },
        "note": { "old": null, "new": "Check inventory" }
      }
    }
    ```
    (Only changed keys appear in `changes`. When `assigneeUserId` changes, both `assigneeUserId` and `assigneeEmail` are recorded; top-level `assigneeEmail` holds `newEmail ?? oldEmail`, preserving the prior assignee's email if the shift ends up unassigned).
  - `SHIFT_DELETED`:
    ```json
    {
      "actorEmail": "manager@example.com",
      "assigneeEmail": "staff@example.com",
      "title": "Morning Kitchen",
      "startsAt": "2026-12-10T09:00:00.000Z",
      "endsAt": "2026-12-10T17:00:00.000Z",
      "assigneeUserId": "usr_123"
    }
    ```

### 5. Calendar Cache Design (`server/src/lib/cache.ts`)

- **Keys and TTL:**
  - Version counter key: `calver:<teamId>` (defaults to `"0"` when unset in Redis).
  - Calendar page key: `cal:<teamId>:v<version>:<fromIso>:<toIso>`, where `<fromIso>` and `<toIso>` are normalized UTC millisecond ISO-8601 strings (`date.toISOString()`), so equivalent timezone-offset queries (`+01:00` vs `Z`) share one key.
  - Explicit TTL: `CALENDAR_CACHE_TTL_SECONDS = 60` (`EX 60`).
  - Key length guard: `MAX_CALENDAR_CACHE_KEY_LENGTH = 200`; keys exceeding 200 characters skip Redis cache reads/writes cleanly without error.
- **Full-team-only scope:** Only the unpersonalized full team calendar response (`GET /api/v1/teams/:teamId/shifts?from&to`) is cached. Never cache per-user filtered views or never-cache entities (`N-13`). Roster and page-1 feed caches are intentionally omitted in Phase 19 (Phases 23 and M6).
- **Post-commit invalidation and failure tolerance:** `createShift`, `updateShift`, and `deleteShift` call `bumpCacheVersion('calver:<teamId>')` (`redis.incr`) strictly **after** the shard transaction commits. If `redis.get`, `redis.set`, or `redis.incr` throws, `cache.ts` logs a structured warning (`cache_read_failed`, `cache_version_read_failed`, `cache_write_failed`, `cache_invalidation_failed`) and falls back to PostgreSQL or succeeds without failing the write request.
- **`CACHE_ENABLED` parity:** When `config.CACHE_ENABLED === false`, cache helpers immediately no-op / return `null`, so every request reads from PostgreSQL and returns identical responses.

## Consequences

- Concurrent shift scheduling requests for the same member serialize cleanly at the database boundary with zero cross-team or unassigned contention.
- Production Neon shard deployments must verify zero existing shifts violate `shifts_duration_check` before running Shard Migration A.
- Phase 21 swaps and Phase 23 removal cleanup can plug straight into `ACTIVITY_EVENT_TYPES` and `bumpCacheVersion(buildCalendarVersionKey(teamId))`.
