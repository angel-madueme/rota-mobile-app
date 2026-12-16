# 0059: Shift Cover (Part B: App Screens, Sheet Header Actions, Badges, and Activity Copy)

Status: accepted
Date: 2026-12-16

## Problem

Milestone 4 Part A (Decision 0058) added shift cover and open-shift offers on the server. Part B brings shift cover into the mobile app (`ScheduleScreen`, `ShiftCard`, `ShiftDetailSheet`, `SwapsScreen`, and `ActivityScreen`) while preserving existing accessibility, token contrast, copy, and sheet layout constraints:

1. Putting Edit and Delete in the `ShiftDetailSheet` footer alongside cover and swap actions would produce 3 to 5 footer buttons, violating the sheet max-two-buttons rule (`SheetActions`).
2. `ShiftCard` and `ShiftDetailSheet` use `StatusBadge` pills (not 48 dp filter chips), and the existing light `shiftUnassigned` pair (`#ECEDF4` / `#64748B`) measured `4.08:1` (below `4.5:1`).
3. Cover activity sentences carry `<when>` in the team time zone while `ActivityRow` still shows `occurredAt` below the sentence.

## Options considered

1. **Sheet buttons:** Keep Edit/Delete in the sticky footer (creating up to 5 stacked buttons) vs. move `Edit shift` and `Delete shift` to two `48 dp` header `IconButton`s (`pencil` and `trash`) so the sticky footer holds at most 2 swap/cover actions via `SheetActions` (chosen).
2. **Manager-as-assignee with a pending offer:** Show 3 cover buttons (`Cancel cover request`, `Decline`, `Approve`) vs. give `pendingCoverOffer` manager/offerer actions precedence (`Decline` + `Approve`, or `Withdraw offer` + `Approve` when the manager is also the offerer; chosen).
3. **Badges and tokens:** Reuse `StatusBadge` (`small` on `ShiftCard`, `medium` in `ShiftDetailSheet`), replace `"Unassigned"` with `"Open"` only on future unassigned shifts (`startsAt > now`), alias three existing container pairs with `>= 4.5:1` contrast, and darken light `shiftUnassignedFg` one tonal step to `tonalPalettes.neutralVariant[40]` (`#575F6B`, `5.53:1`).

## Choice

### Screens and navigation

- **Schedule (`app/src/app/home/schedule.tsx`) and `ShiftCard`:** Passes `needsCover`, `pendingCoverOffer`, `assigneeUserId`, and `currentUserId` to `ShiftCard` and `ShiftDetailSheet`. Cover actions from `ShiftDetailSheet` invalidate `shifts`, `coverOffers`, `swaps`, and `activity` queries and display outcome `Snackbar` messages (`"Cover requested."`, `"Cover request cancelled."`, `"Cover offer sent."`, `"Cover offer withdrawn."`, `"Cover offer approved."`, `"Cover offer declined."`).
- **`BottomSheet` and `ShiftDetailSheet` (`ShiftDetailSheet.tsx`):**
  - Managers and Owners (`canManage`) receive two `48 dp` `IconButton`s in the sheet header (`accessibilityLabel="Edit shift"` with `pencil`, and `"Delete shift"` with `trash`), keeping the existing delete confirmation `Dialog`.
  - Footer uses `<SheetActions>` (`size="sheet"`, `48 dp` min height, `12 dp` gap, stacks full width with the primary button first on label wrap or `fontScale >= 1.3`) and renders **at most two buttons**, only when the shift has not started (`startsAt > now`) and has no pending swap:
    - Assigned user, no cover requested, `startsIn >= 60 min`: `"Ask for cover"` (tonal secondary) and `"Request swap"` (tonal primary). Inside 60 minutes: `"Request swap"` alone.
    - Assigned non-manager, cover requested (with or without an offer), or Manager/Owner with no pending offer: `"Cancel cover request"` (outlined destructive).
    - Pending offer viewed by `OWNER`/`MANAGER` (including when assigned to that manager/owner): `"Decline"` and `"Approve"`; if that manager/owner is also the offerer, `"Withdraw offer"` and `"Approve"` (matching the server's self-approve rule in `cover.service.ts`). Managers also see `"Waiting for approval: <offererEmail> offered to cover"`.
    - Pending offer viewed by non-manager offerer: `"Withdraw offer"`.
    - Pending offer viewed by another non-manager: no footer button, `"Offer pending"` badge only.
    - Other member viewing an open shift (`assigneeUserId === null` or `needsCover`) with no pending offer: `"Offer to cover"` (filled).
- **`SwapsScreen` (`app/src/app/swaps.tsx`) and `CoverOfferCard` (`CoverOfferCard.tsx`):** When `statusFilter === 'PENDING'` and pending cover offers exist (`GET /api/v1/teams/:teamId/cover-offers?status=PENDING`), renders a `"Cover offers"` section above swaps using `CoverOfferCard` (`Approve` + `Decline` and waiting line for Managers/Owners, `Withdraw offer` + `Approve` when manager is offerer, `Withdraw offer` for Staff). Hidden when empty without disturbing `No pending swaps` or loading/error states.

### Copy and button labels

`"Ask for cover"` and `"Offer to cover"` replace earlier product-doc first-person button names (such as `"I can't make it"` or `"I'll take it"`), following Rota's copy rule that app UI never starts a sentence with `"I"` and button labels use verb-and-object sentence case (`design-system.md` section 6).

### Badge priority and semantic tokens

- `resolveShiftBadges` (`StatusBadge.tsx`) renders `"Your shift"` when `isMine`, plus at most one cover badge only when `startsAt > now`: **`"Offer pending"`** (`offer-pending`) > **`"Needs cover"`** (`needs-cover`) > **`"Open"`** (`open`). Started or past unassigned shifts keep **`"Unassigned"`** (`unassigned`).
- Added semantic token aliases (zero new hex values) in `app/src/theme/colors.ts` and `docs/design-system/tokens/colors.css`:
  - `shiftOfferPendingBg` / `shiftOfferPendingFg` = `swapPendingBg` / `swapPendingFg` (`#FFE4C6` / `#643F00` light `7.62:1`; `#523200` / `#FFDDB6` dark `8.96:1`).
  - `shiftNeedsCoverBg` / `shiftNeedsCoverFg` = `infoContainer` / `onInfoContainer` (`#E3E7FF` / `#003EA6` light `7.65:1`; `#003289` / `#DBE1FF` dark `8.93:1`).
  - `shiftOpenBg` / `shiftOpenFg` = `surfaceContainerHigh` / `onSurface` (`#ECEDF4` / `#0F172A` light `15.29:1`; `#272A2F` / `#E1E2E8` dark `11.14:1`).
- Updated light `shiftUnassignedFg` in `app/src/theme/colors.ts` and `docs/design-system/tokens/product.css` from `#64748B` (`4.08:1`) to existing tonal step `neutralVariant[40]` (`#575F6B`, `5.53:1` on `#ECEDF4`), keeping dark `shiftUnassignedFg` at `#BFC7D5` (`8.46:1`).

### Activity copy and error messages

- `describeActivity` (`app/src/lib/activityText.ts`) accepts `teamTimeZone` (passed by `ActivityRow`) and formats `<when>` via `formatActivityShiftWhen` as `"Wed 9 Dec, 09:00 - 17:00"` (no year) while keeping the row's occurred-at timestamp below unchanged and falling back safely to `"a team member"`, `"the shift"`, and `"the scheduled time"` if any payload field is missing.
- `app/src/lib/coverErrors.ts` maps `SHIFT_OVERLAP`, `COVER_OFFER_PENDING`, `SHIFT_NOT_OPEN`, `SHIFT_HAS_PENDING_SWAP`, `SHIFT_HAS_PENDING_COVER` (also added to `app/src/lib/swapErrors.ts`), `COVER_ALREADY_REQUESTED`, `ALREADY_RESOLVED`, `VALIDATION_ERROR`, `FORBIDDEN`, `NOT_FOUND`, `RATE_LIMITED`, and `TEAM_RESTRICTED` (`402`) into plain copy with zero exposed server codes.

### Choices made where unspecified

1. Moved `Delete shift` warning check to also append `" Any pending cover request for this shift will be cancelled."` when deleting a shift that has active cover or a pending cover offer.
2. When no `"Your shift"` or swap badge applies on a future assigned shift, only the cover badge (`Needs cover` or `Offer pending`) shows; assigned shifts without cover show no cover badge.
3. Showing the `"Cover offers"` section in `SwapsScreen` only under the default `Pending` chip so historical filter chips (`Approved`, `Declined`, `Cancelled`) stay focused on swap history.

## Consequences

- `ShiftDetailSheet` always stays within the max-two-button footer rule across all roles, offer states, and `fontScale >= 1.3`.
- All four shift unassigned and cover pill states exceed WCAG AA `4.5:1` contrast in both light and dark themes.
- No server files, migrations, or `docs/PRD.md` needed changes (`PRD` `FR-COVER-*` already matched Part A/B rules).
