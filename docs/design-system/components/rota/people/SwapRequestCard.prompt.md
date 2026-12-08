Rota single-shift swap request card (`SwapCard` in `app/`) plus `EmployeeRow` and `TeamInviteCard`.

```jsx
<SwapRequestCard id={swap.id} status={swap.status} shift={swap.shift} requesterUserId={swap.requesterUserId} targetUserId={swap.targetUserId} requesterEmail={requesterEmail} targetEmail={targetEmail} createdAt={swap.createdAt} teamTimeZone="America/New_York" currentUserId={currentUserId} canManage={canManage} activeAction={activeAction} onApprove={approveSwap} onReject={rejectSwap} onCancel={cancelSwap} />
```

Outlined card (`cardSurface`, `1 dp` `outlineVariant`, `cardRadius` `16 dp`, `16 dp` padding, `10 dp` vertical gap). Content from top to bottom:
1. Badge row (`flexWrap: 'wrap'`, `8 dp` gap): `StatusBadge` (`size="small"`): `PENDING` (`swap-pending`, `"Awaiting approval"`), `APPROVED` (`swap-approved`, `"Approved"`), `REJECTED` (`swap-rejected`, `"Declined"`), or `CANCELLED` (`swap-cancelled`, `"Cancelled"`). When `currentUserId === targetUserId`, adds a second `StatusBadge` (`status="mine"`, `label="Offered to you"`, `size="small"`).
2. Single shift summary: when `shift` is present, shows `title` (`titleMedium`, `onSurface`) and `bodyMedium` 24-hour time formatted in `teamTimeZone` as `"ccc, d MMM yyyy · HH:mm - HH:mm"` with `" (ends next day)"` when crossing midnight (comma after weekday). When `shift` is `null` (shift was deleted), shows `"Shift no longer exists"` (`titleMedium`, `onSurfaceVariant`). There is no second shift (`toShift`) or swap reason field.
3. People box (`surfaceContainerLow`, `shape.medium` `12 dp`, `10 dp` padding, `8 dp` gap): `"From:"` and `"To:"` rows (`labelMedium` label in `onSurfaceVariant`, `24 dp` initial `Avatar`, `bodyMedium` email). Missing or removed members display `"Former team member"`.
4. Requested timestamp (`bodySmall`, `onSurfaceVariant`): `"Requested <ccc, d MMM yyyy> · <HH:mm>"` in `teamTimeZone`.
5. Action row (only when `status === 'PENDING'`; no confirmation dialogs on any swap action):
   - Owner or Manager (`canManage`): side-by-side equal-width `"Reject"` (`outlined`, `destructive`, `size="medium"`) and `"Approve"` (`filled`, `size="medium"`).
   - Requester (`currentUserId === requesterUserId`): equal-width `"Cancel"` (`outlined`, `destructive`, `size="medium"`). When one card is in flight (`activeAction` non-null), its tapped button shows `loading` and sibling buttons are disabled.

Tokens: `cardSurface`, `outlineVariant`, `cardRadius`, `surfaceContainerLow`, `shape.medium`, `onSurface`, `onSurfaceVariant`, `swapPendingBg`, `swapPendingFg`, `swapApprovedBg`, `swapApprovedFg`, `swapRejectedBg`, `swapRejectedFg`, `swapCancelledBg`, `swapCancelledFg`, `shiftMineBg`, `shiftMineFg`, `buttonFilledBg`, `buttonFilledLabel`, `buttonDestructiveBg`, `buttonDestructiveLabel`. Also exports `EmployeeRow` and `TeamInviteCard`.
