# 0058: Shift Cover (Part A: Server, Database, and Docs)

Status: accepted
Date: 2026-12-16

## Problem

Teams need a lightweight way to fill shifts without requiring a pre-selected colleague for a two-person swap:

- An assigned member who can no longer work a future shift needs to mark it "Needs cover" so any teammate can volunteer to take it.
- Shifts created unassigned are already open and can also receive cover offers directly.
- Until a Manager or Owner approves an offer, a covered shift remains assigned to its original holder and still participates in overlap, removal, edit, and delete rules.

Milestone 4 Part A builds the complete server, PostgreSQL shard schema, mutual exclusion with swaps, activity events, and API documentation. Part B will build the mobile screens.

## Options considered

1. Reuse `swap_requests` with a nullable `targetUserId` and overload swap status semantics.
   Rejected: shift cover has a two-stage model (open mark on the shift plus one pending volunteer offer at a time, including unassigned open shifts that have no requester). Overloading `swap_requests` would blur distinct state transitions and partial unique constraints.
2. Add `cover_requested_at` on `shifts` and a separate `cover_offers` table on each shard database (chosen).
   Keeps swaps (`swap_requests`) and cover (`cover_offers`) cleanly separated while preserving per-shift uniqueness via two partial unique indexes plus transaction row locks on the shift.

## Choice

### Data model and migration (`20261216000000_shift_cover`)

Added to both shard schemas (`server/prisma/shard/schema.prisma`):

- `enum CoverOfferStatus { PENDING, APPROVED, DECLINED, CANCELLED }`
- `shifts.cover_requested_at TIMESTAMP(3) NULL` (`coverRequestedAt`)
- `cover_offers` table (`id`, `team_id`, `shift_id`, `offerer_user_id`, `status`, `version`, `created_at`, `updated_at`, `decided_at`, `decided_by_user_id`)
- Composite list index `cover_offers_team_id_status_created_at_idx` on `(team_id, status, created_at)`
- Unique partial index `cover_offers_shift_id_pending_key` on `(shift_id) WHERE status = 'PENDING'`

### Product rules

1. **Open shifts:** A shift is open when `assigneeUserId === null` OR `coverRequestedAt !== null`. Both accept offers identically.
2. **Request and cancel cover:** Only the current assignee can mark their own future assigned shift for cover (`POST /teams/:teamId/shifts/:shiftId/cover`), up to `60` minutes (`COVER_CUTOFF_MS`) before `startsAt` (`400 VALIDATION_ERROR` at `< 60` minutes or once started). The shift remains assigned to them until an offer is approved. The assignee may cancel cover any time before `startsAt` (`DELETE /teams/:teamId/shifts/:shiftId/cover`), which also cancels any pending offer on that shift.
3. **Offers and single pending slot:** Any current team member other than the current assignee may offer to cover an open future shift up to `startsAt` (`POST /teams/:teamId/shifts/:shiftId/cover-offers`), subject to the same half-open overlap rule as swaps (`409 SHIFT_OVERLAP`). Only one `PENDING` offer per shift can exist at a time (`409 COVER_OFFER_PENDING`). The offerer can withdraw (`POST /teams/:teamId/cover-offers/:offerId/withdraw`), reopening the shift cleanly.
4. **Manager approval and decline:** Only `OWNER` or `MANAGER` may approve or decline (`403 FORBIDDEN` for `STAFF`). A manager or owner may approve an offer on their own shift. Approval runs in one shard transaction that locks the shift `FOR UPDATE`, acquires the offerer advisory lock, verifies offerer current membership (`400 VALIDATION_ERROR` if removed) and half-open overlap (`409 SHIFT_OVERLAP`), updates `cover_offers` with conditional `status = 'PENDING'` and `version` increment, moves `assigneeUserId` to the offerer, clears `coverRequestedAt`, writes `COVER_APPROVED`, and bumps `calver:<teamId>` post-commit. Declining sets `DECLINED` and leaves the shift open (`coverRequestedAt` stays set if it was set, or `assigneeUserId` stays `null`).
5. **Mutual exclusion with swaps:** A shift cannot have both a `PENDING` swap request and active cover (`coverRequestedAt !== null` or `PENDING` `cover_offers`). Requesting cover or offering cover while a pending swap exists returns `409 SHIFT_HAS_PENDING_SWAP`. Requesting a swap while cover is requested or a cover offer is pending returns `409 SHIFT_HAS_PENDING_COVER`.
6. **Shift edits, deletes, and member removal:** Editing `startsAt`, `endsAt`, or `assigneeUserId` (not `title`/`note`-only edits) or deleting a shift cancels any `PENDING` cover offer, clears `coverRequestedAt`, and emits `COVER_CANCELLED` (`SHIFT_CHANGED` / `SHIFT_DELETED`). During member removal cleanup on the shard (`cleanupRemovedMemberOnShard`, preserving the fixed lock order: shifts `FOR UPDATE`, assignee advisory lock, `swap_requests` and `cover_offers`), the removed person's `PENDING` offers are cancelled and any open cover requests on their shifts are cleared (`cause: 'MEMBER_REMOVED'`), emitting `COVER_CANCELLED` once per item. No auto-expiry job or push notification is included in Part A.

### Endpoints, error codes, and cache behavior

- Exposed endpoints under `/api/v1/teams/:teamId`:
  - `GET /shifts/:shiftId` (any member, returns enriched `ShiftDto`)
  - `POST /shifts/:shiftId/cover` (assignee only -> `200`, `ShiftDto`)
  - `DELETE /shifts/:shiftId/cover` (assignee only -> `200`, `ShiftDto`)
  - `POST /shifts/:shiftId/cover-offers` (member except assignee -> `201`, `CoverOfferDto`)
  - `GET /cover-offers?status=` (member; `OWNER`/`MANAGER` see all, `STAFF` see own only; capped at 100)
  - `POST /cover-offers/:offerId/withdraw` (offerer only -> `200`, `CoverOfferDto`)
  - `POST /cover-offers/:offerId/approve` (`OWNER`/`MANAGER` -> `200`, `CoverOfferDto`)
  - `POST /cover-offers/:offerId/decline` (`OWNER`/`MANAGER` -> `200`, `CoverOfferDto`)
- Shift DTOs (`GET /shifts`, `GET /shifts/:shiftId`, `POST /shifts`, `PATCH /shifts/:shiftId`) add `needsCover: boolean` and `pendingCoverOffer: { id, offererUserId, offererEmail, status } | null`.
- Added 5 `409` error codes to PRD Section 11: `COVER_ALREADY_REQUESTED`, `SHIFT_HAS_PENDING_SWAP`, `SHIFT_HAS_PENDING_COVER`, `SHIFT_NOT_OPEN`, `COVER_OFFER_PENDING`.
- Activity feed adds 5 event types (`14` total): `COVER_REQUESTED`, `COVER_OFFERED`, `COVER_APPROVED`, `COVER_DECLINED`, `COVER_CANCELLED`. Unknown event types already render safely in the app (`app/src/lib/activityText.ts`: `"Something changed in your team."`).
- **Roster cache (`rosterver:<teamId>`):** Not bumped by cover approvals or requests because roster membership and roles do not change; only `calver:<teamId>` is bumped after cover mutations (matching swap approvals under Decision 0049).

### Choices made where unspecified

1. `DELETE /teams/:teamId/shifts/:shiftId/cover` is allowed any time before `startsAt` (no 1-hour cut-off on cancelling one's own cover request), whereas requesting cover requires at least 1 hour remaining (`startsAt - now >= 60 minutes`).
2. `POST /shifts/:shiftId/cover` returns `200` with updated `ShiftDto` (not `201`) because it updates `shifts.cover_requested_at` rather than creating an offer resource.
3. Declining a cover offer keeps `shifts.cover_requested_at` intact (leaving the shift open for future offers), and cancelling a shift's cover via `DELETE /shifts/:shiftId/cover` cancels any `PENDING` offer on it atomically with `cause: 'REQUESTER'`.
4. `GET /shifts` and `GET /shifts/:shiftId` use `read` client routing unless the caller has active RYOW (`ryow:<userId>`).
5. `COVER_CANCELLED` supports causes `REQUESTER`, `OFFERER`, `SHIFT_CHANGED`, `SHIFT_DELETED`, `MEMBER_REMOVED`, allowing Part B UI to distinguish assignee cancel vs offerer withdrawal vs shift edit/delete vs removal.

## Consequences

- Both local shard databases (`rota_shard_0`, `rota_shard_1`) now include `cover_requested_at` and `cover_offers`; production Neon shards must have `20261216000000_shift_cover` applied before deploying the updated server.
- All cover mutations participate cleanly in restricted-mode blocking (`TEAM_RESTRICTED` `402`), role middleware, strict Zod validation, and `route-validation.test.ts`.
- PRD version advances from `1.22` to `1.23`, adding Shift Cover to Milestone 4 scope.

## Applying the migration to Neon (Angel only)

The agent ran no command against production or Neon. In a fresh PowerShell window at the repo root, with `server/.env.neon` holding the existing Neon URLs (`DATABASE_URL`, `DIRECT_URL`, `SHARD_0_URL`, `SHARD_0_DIRECT_URL`, `SHARD_1_URL`, `SHARD_1_DIRECT_URL`):

```powershell
$env:ENV_FILE = '.env.neon'
npm.cmd --prefix server run db:migrate:all
```

Confirm the printed Global, Shard 0, and Shard 1 hosts/database names match Neon, type `yes`, and verify `20261216000000_shift_cover` applies to both shards before deploying the server on Render.
