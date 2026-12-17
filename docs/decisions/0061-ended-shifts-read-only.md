# 0061: Ended Shifts Read-Only and Cover Cleanup Permissions

Status: accepted
Date: 2026-12-17

This decision amends part of Decision 0058 (`POST /cover-offers/:offerId/withdraw`, `POST /cover-offers/:offerId/decline`, and `DELETE /shifts/:shiftId/cover`).

## Context and Problem

Previously, the server allowed `PATCH /shifts/:shiftId`, `DELETE /shifts/:shiftId`, `POST /swaps/:swapId/accept`, and `POST /swaps/:swapId/approve` even after a shift's `endsAt` had passed, allowing historical schedule records to be modified or reassigned retroactively. Meanwhile, `cover.repository.ts` blocked `DELETE /shifts/:shiftId/cover`, `POST /cover-offers/:offerId/withdraw`, and `POST /cover-offers/:offerId/decline` once `startsAt <= now`, trapping stale `PENDING` cover offers and `needsCover` marks once a shift started or ended.

## Choices

### 1. Ended-shift definition and shared check
- A shift has ended when `endsAt <= now` (`hasShiftEnded(endsAt, now)` and `SHIFT_ENDED_MESSAGE = 'This shift has ended.'` in `server/src/modules/shifts/shifts.constants.ts`), evaluated using the server's injected `Clock` (`this.clock.now()`).
- In-progress shifts (`startsAt <= now < endsAt`) are **not** ended and remain allowed for shift edit, shift delete, swap accept, and swap approve.

### 2. Blocked vs unchanged vs allowed server actions
- **Blocked once `endsAt <= now` (`400 VALIDATION_ERROR`, `"This shift has ended."`):**
  - `PATCH /api/v1/teams/:teamId/shifts/:shiftId` (any field)
  - `DELETE /api/v1/teams/:teamId/shifts/:shiftId`
  - `POST /api/v1/teams/:teamId/swaps/:swapId/accept` (recipient consent)
  - `POST /api/v1/teams/:teamId/swaps/:swapId/approve` (Manager or Owner)
- **Unchanged (`startsAt <= now` stays blocked):**
  - `POST /api/v1/teams/:teamId/cover-offers/:offerId/approve` stays blocked from `startsAt` with `"Shift has already started"`.
  - `POST /swaps`, `POST /shifts/:shiftId/cover`, and `POST /shifts/:shiftId/cover-offers` continue to enforce future `startsAt` rules.
- **Allowed at any time (including started and ended shifts):**
  - `POST /swaps/:swapId/decline`, `POST /swaps/:swapId/reject`, `POST /swaps/:swapId/cancel`.
  - Amending Decision 0058: removed the `startsAt <= now` check from `cancelCoverRequestWithActivity` (`DELETE /shifts/:shiftId/cover`), `withdrawCoverOfferWithActivity` (`POST /cover-offers/:offerId/withdraw`), and `declineCoverOfferWithActivity` (`POST /cover-offers/:offerId/decline`) while preserving all ownership, permission, status, lock, and version guards.
  - Member-removal shard cleanup (`MembersRepository.cleanupRemovedMemberOnShard`) writes directly in its own shard transaction and never passes through the shift/swap/cover service guards, so clearing pending swaps, pending cover offers, and cover marks on ended shifts during removal stays unaffected.

### 3. Transaction lock placement and validation order
- The ended check runs **inside** the shard transaction **after** acquiring the shift row lock (`lockShiftForUpdate` -> `SELECT ... FROM shifts ... FOR UPDATE`) using the locked row's `endsAt`.
- Request authentication (`401`), team membership/isolation (`404`), role/ownership permission (`403`), and swap/cover state (`404`/`409`) retain their existing precedence so callers without access still receive `404` or `403`. Fixed shard lock order (`shift FOR UPDATE -> advisory lock -> swap/cover row`) is preserved cleanly.

### 4. Mobile app behavior
- `app/src/lib/shiftTime.ts` exports shared `SHIFT_ENDED_COPY`, `hasShiftStarted`, and `hasShiftEnded`. `shiftErrors.ts`, `swapErrors.ts`, and `coverErrors.ts` map `"This shift has ended."` cleanly without `"I"`-prefixed wording.
- `SwapCard`: hides `"Accept"` and `"Approve"` once `endsAt <= now`, shows `"This shift has ended."` on pending ended swaps, and keeps `"Decline"`, `"Reject"`, and `"Cancel"` under the existing two-button rules.
- `CoverOfferCard`: hides `"Approve"` once `startsAt <= now` while keeping `"Decline"` and `"Withdraw offer"`.
- `ShiftDetailSheet` stays unchanged (footer already hidden from `startsAt <= now`; header edit/delete icons hidden from `endsAt <= now`).

### 5. Later cleanup follow-up for expired pending requests
- When a background cleanup job ships in Milestone 4, a periodic sweep can cancel stale `PENDING` swaps and `PENDING` cover offers (and clear `coverRequestedAt`) whose shift `endsAt` is in the past, freeing users from having to manually cancel or decline leftover items after shifts finish.

## Consequences

- Historical shifts and their final assignees cannot be altered or reassigned after `endsAt` passes.
- Assigned members, offerers, targets, and managers can always clear stale pending swap requests and cover offers after a shift starts or ends.
- PRD advances from `1.23` to `1.24`. No database migration or schema change is needed.
