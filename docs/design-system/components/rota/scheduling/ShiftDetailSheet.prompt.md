Rota modal bottom sheet showing read-only shift details, cover and swap status badges, manager edit/delete header icon buttons, and up to two cover/swap footer buttons (`SheetActions`).

```jsx
<ShiftDetailSheet shift={selectedShift} teamId={teamId} teamTimeZone="America/New_York" contextDayKey={selectedDateKey} currentUserId={currentUserId} assigneeEmail={assigneeEmail} canManage={canManage} pendingSwap={pendingSwap} swapTargetEmail={swapTargetEmail} onClose={onClose} onEdit={onEdit} onRequestSwap={onRequestSwap} onCoverSuccess={onCoverSuccess} onDeleted={onDeleted} onNotFound={onNotFound} />
```

Renders inside a modal `BottomSheet` (`title="Shift details"`). When `canManage` is true (Owner or Manager) and the shift has not ended (`endsAt > now`), the sheet header places two `48 dp` `IconButton` controls on the right: pencil (`accessibilityLabel="Edit shift"`) and trash (`accessibilityLabel="Delete shift"`). In-progress shifts (`startsAt <= now < endsAt`) keep both icons; ended shifts (`endsAt <= now`) and Staff see no header action buttons.

All body content (date row, time range, status badges, optional error `Alert`, and details card) shares the `24 dp` horizontal padding of the title so left and right edges align cleanly (`paddingHorizontal: 0` on the inline date row). Content from top to bottom:
1. Full date row (`leadingIcon="calendar"`, `lines={1}`), formatted `"Monday, 7 December 2026"` in the team time zone.
2. `TimeRange` (`size="large"`, 24-hour times, duration, and `"Ends next day"` / `"Started previous day"` hint when applicable) followed by a wrapping badge row (`8 dp` gap):
   - Role/unassigned `StatusBadge` (`size="medium"`): `"Your shift"` (`mine`) when `shift.assigneeUserId === currentUserId`, or `"Unassigned"` (`unassigned`) only on started/past unassigned shifts.
   - At most one future cover `StatusBadge` (`size="medium"`, only when `startsAt > now`): `"Offer pending"` (`offer-pending`) > `"Needs cover"` (`needs-cover`) > `"Open"` (`open`, replacing `"Unassigned"` on future unassigned shifts).
   - Optional pending swap `StatusBadge` (`size="medium"`, `status="swap-pending"`) when `pendingSwap` is present: `"Swap requested"` while `pendingSwap.isOptimistic`, else `"Awaiting approval"`.
3. Optional inline error `Alert` (`tone="error"`) on delete or cover errors (`400` cut-off/started, `402 TEAM_RESTRICTED`, `403`, `409` conflicts, `429`, or network errors; `404` triggers `onNotFound` back to Schedule and `401` stays quiet).
4. Outlined details card (`cardSurface`, `1 dp` `outlineVariant`, `16 dp` `cardRadius`, `width: '100%'`) with `Divider`-separated rows:
   - `Shift` (`overline="Shift"`, `headline={shift.title}`, `leadingIcon="badge"`)
   - `Assigned to` (`overline="Assigned to"`, `headline={assigneeEmail ?? 'Unassigned'}`, `Avatar` `size={32}` with initial when assigned, or `leadingIcon="person_off"` when unassigned)
   - `Cover offer` (for Managers/Owners on future shifts with a `PENDING` cover offer: `leadingIcon="hourglass_top"`, `overline="Cover offer"`, `headline={"Waiting for approval: " + offererEmail + " offered to cover"}`, `lines={3}`)
   - `Swap` (only when `pendingSwap` is present; `leadingIcon="swap_horiz"`, `overline="Swap"`, `headline={"Swap with " + (swapTargetEmail ?? "Former team member")}`, `lines={2}`)
   - `Note` (only when non-empty; `overline="Note"`, `headline={shift.note}`, `leadingIcon="sticky_note_2"`)

Footer (`BottomSheet` `actions` via `SheetActions`, **max two buttons**, hidden completely on started shifts or shifts with a pending swap):
- Every footer `Button` uses `size="sheet"`: `48 dp` minimum height, `24 dp` horizontal padding, `14/20 sp` Semibold, full pill radius, `18 dp` icon, `8 dp` icon gap, and `8 dp` vertical padding. When two buttons appear, they share width equally with a `12 dp` gap, and stack full width with the `primary` button first when either label wraps or `fontScale >= 1.3`.
- Future shift rules (`startsAt > now` and `!pendingSwap`), using only `filled` (`primary`) and `outlined` (`secondary`, matching Cancel in `RequestSwapSheet`) buttons (no tonal purple):
  - Pending offer (`pendingCoverOffer.status === 'PENDING'`):
    - Manager/Owner (not offerer, including on their own shift): `"Decline"` (outlined) and `"Approve"` (filled primary).
    - Manager/Owner who is also the offerer: `"Withdraw offer"` (outlined) and `"Approve"` (filled primary).
    - Non-manager offerer: `"Withdraw offer"` (outlined, full width).
    - Non-manager assignee (`needsCover`): `"Cancel cover request"` (outlined, full width).
    - Other non-manager: no footer button (only the `"Offer pending"` chip).
  - No pending offer, assignee viewing:
    - Cover requested (`needsCover`): `"Cancel cover request"` (outlined, full width).
    - No cover requested, `startsIn >= 60 min`: `"Ask for cover"` (outlined secondary) and `"Request swap"` (filled primary) inside `SheetActions` (Request swap first when stacked). Inside 60 minutes: `"Request swap"` alone (filled, full width).
  - No pending offer, other member viewing an open shift (`assigneeUserId === null` or `needsCover`): `"Offer to cover"` (filled, full width).

Tapping header `"Delete shift"` opens the confirmation `Dialog` (`icon="delete"`, `title="Delete this shift?"`, `confirmLabel="Delete shift"`, `dismissLabel="Cancel"`), appending `" Any pending swap request for this shift will be cancelled."` or `" Any pending cover request for this shift will be cancelled."` when active. Tokens: `surfaceContainerLow`, `sheetRadius`, `cardSurface`, `cardRadius`, `outlineVariant`, `shiftMineBg`, `shiftMineFg`, `shiftUnassignedBg`, `shiftUnassignedFg`, `shiftOfferPendingBg`, `shiftOfferPendingFg`, `shiftNeedsCoverBg`, `shiftNeedsCoverFg`, `shiftOpenBg`, `shiftOpenFg`, `swapPendingBg`, `swapPendingFg`, `onSurface`, `onSurfaceVariant`, `errorContainer`, `onErrorContainer`, `textPrimaryAccessible`, `buttonFilledBg`, `buttonFilledLabel`, `buttonDestructiveBg`, `buttonDestructiveLabel`, `spacing.space12`, `spacing.space16`, `spacing.space24`.
