Rota modal bottom sheet showing read-only shift details, pending swap status, and `"Request swap"` when a user taps a shift on Schedule.

```jsx
<ShiftDetailSheet shift={selectedShift} teamId={teamId} teamTimeZone="America/New_York" contextDayKey={selectedDateKey} currentUserId={currentUserId} assigneeEmail={assigneeEmail} canManage={canManage} pendingSwap={pendingSwap} swapTargetEmail={swapTargetEmail} onClose={onClose} onEdit={onEdit} onRequestSwap={onRequestSwap} onDeleted={onDeleted} onNotFound={onNotFound} />
```

Renders inside a modal `BottomSheet` (`title="Shift details"`). All body content (date row, time range, status badges, optional error `Alert`, and details card) shares the `24 dp` horizontal padding of the title so the left and right edges align with the title and footer buttons (`paddingHorizontal: 0` on the inline date row). Content from top to bottom:
1. Full date row (`leadingIcon="calendar"`, `lines={1}`), formatted `"Monday, 7 December 2026"` in the team time zone.
2. `TimeRange` (`size="large"`, 24-hour times, duration, and `"Ends next day"` / `"Started previous day"` hint when applicable) followed by a wrapping badge row (`8 dp` gap):
   - Optional `StatusBadge` (`size="medium"`): `"Your shift"` (`mine`) for any role (Owner, Manager, or Staff) when `shift.assigneeUserId === currentUserId`, or `"Unassigned"` (`unassigned`) when `shift.assigneeUserId === null`.
   - Optional pending swap `StatusBadge` (`size="medium"`, `status="swap-pending"`) when `pendingSwap` is present: displays `"Swap requested"` while `pendingSwap.isOptimistic` is true, or `"Awaiting approval"` once confirmed.
3. Optional inline error `Alert` (`tone="error"`) on delete failures (403, 429, or network/server errors; 404 triggers `onNotFound` back to Schedule and 401 stays quiet).
4. Outlined details card (`cardSurface`, `1 dp` `outlineVariant`, `16 dp` `cardRadius`, `width: '100%'`) with `Divider`-separated rows:
   - `Shift` (`overline="Shift"`, `headline={shift.title}`, `leadingIcon="badge"`)
   - `Assigned to` (`overline="Assigned to"`, `headline={assigneeEmail ?? 'Unassigned'}`, `Avatar` `size={32}` with initial when assigned, or `leadingIcon="person_off"` when unassigned)
   - `Swap` (only when `pendingSwap` is present; `leadingIcon="swap_horiz"`, `overline="Swap"`, `headline={"Swap with " + (swapTargetEmail ?? "Former team member")}`, `lines={2}`)
   - `Note` (only when non-empty; `overline="Note"`, `headline={shift.note}`, `leadingIcon="sticky_note_2"`)

Footer (`BottomSheet` `actions`):
- `"Request swap"` button (`leadingIcon="swap_horiz"`, `fullWidth`) renders whenever `isMine` is true, the shift starts in the future (`startsAt > now`), and `pendingSwap` is null. Tapping it opens `RequestSwapSheet`.
- Every footer Button uses `size="sheet"`: 48 dp minimum height, 24 dp horizontal padding, 14/20 sp Semibold, full pill radius, 18 dp icon, 8 dp icon gap and 8 dp vertical padding. Labels wrap and the height grows with text.
- Owner and Manager (`canManage === true`): two equal-width buttons with a 12 dp gap, outlined destructive `"Delete"` (`leadingIcon="delete"`) and filled `"Edit shift"` (`leadingIcon="edit"`). Edit shift sits on the right. Stack full width with Edit shift on top when either label wraps or font scale is 1.3 or larger. When Request swap is also shown, it stays above these actions with the existing 10 dp gap.
- Request swap is tonal purple (`secondaryContainer` background, `onSecondaryContainer` label and icon) for Owner, Manager and Staff. Its size, label, icon and full width are the same for every role. Staff otherwise see no footer buttons.

Tapping `"Delete"` opens a destructive confirmation `Dialog` (`icon="delete"`, `title="Delete this shift?"`, `confirmLabel="Delete shift"`, `dismissLabel="Cancel"`). Its body reads `"{title} on {Monday, 7 December 2026} will be permanently removed."`, and appends `" Any pending swap request for this shift will be cancelled."` when `pendingSwap` is present. Tokens: `surfaceContainerLow`, `sheetRadius`, `cardSurface`, `cardRadius`, `outlineVariant`, `shiftMineBg`, `shiftMineFg`, `shiftUnassignedBg`, `shiftUnassignedFg`, `swapPendingBg`, `swapPendingFg`, `onSurface`, `onSurfaceVariant`, `errorContainer`, `onErrorContainer`, `secondaryContainer`, `onSecondaryContainer`, `buttonFilledBg`, `buttonFilledLabel`, `buttonDestructiveBg`, `buttonDestructiveLabel`, `spacing.space10`, `spacing.space12`, `spacing.space16`, `spacing.space24`.
