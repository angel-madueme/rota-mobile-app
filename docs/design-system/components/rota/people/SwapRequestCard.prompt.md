Rota single-shift swap request card (`SwapCard` in `app/`) plus `EmployeeRow` and `TeamInviteCard`.

```jsx
<SwapCard swap={swap} teamTimeZone="America/New_York" currentUserId={currentUserId} resolveMemberEmail={resolveMemberEmail} canManage={canManage} activeAction={activeAction} onAccept={acceptSwap} onDecline={declineSwap} onApprove={approveSwap} onReject={rejectSwap} onCancel={cancelSwap} />
```

Outlined card (`cardSurface`, `1 dp` `outlineVariant`, `cardRadius` `16 dp`, `16 dp` padding, `10 dp` vertical gap). Content from top to bottom:

1. Badge row (`flexWrap: 'wrap'`, `8 dp` gap): `StatusBadge` (`size="small"`): `PENDING` (`swap-pending`, `"Awaiting approval"`), `APPROVED` (`swap-approved`, `"Approved"`), `REJECTED` (`swap-rejected`, `"Declined"`), or `CANCELLED` (`swap-cancelled`, `"Cancelled"`). When `currentUserId === targetUserId`, adds a second `StatusBadge` (`status="mine"`, `label="Offered to you"`, `size="small"`).
2. Single shift summary: when `shift` is present, shows `title` (`titleMedium`, `onSurface`) and `bodyMedium` 24-hour time formatted in `teamTimeZone` as `"ccc, d MMM yyyy · HH:mm - HH:mm"` with `" (ends next day)"` when crossing midnight (comma after weekday). When `shift` is `null` (shift was deleted), shows `"Shift no longer exists"` (`titleMedium`, `onSurfaceVariant`). There is no second shift (`toShift`) or swap reason field.
3. People box (`surfaceContainerLow`, `shape.medium` `12 dp`, `10 dp` padding, `8 dp` gap): `"From:"` and `"To:"` rows (`labelMedium` label in `onSurfaceVariant`, `24 dp` initial `Avatar`, `bodyMedium` email). Missing or removed members display `"Former team member"`.
4. Requested timestamp (`bodySmall`, `onSurfaceVariant`): `"Requested <ccc, d MMM yyyy> · <HH:mm>"` in `teamTimeZone`.
## Consent and actions (decision 0053)

For PENDING cards, target identity takes precedence until acceptance:

- Target in any role, not yet accepted: Decline and Accept.
- Owner/Manager target after acceptance: Reject and Approve (or Reject only if shift has ended).
- Uninvolved Owner/Manager: Reject before acceptance, Reject and Approve after (or Reject only if shift has ended).
- Owner/Manager requester: Cancel before acceptance, Cancel and Approve after (or Cancel only if shift has ended).
- Staff requester: Cancel only. Other Staff, including an accepted target: no actions.
- Resolved swaps: no actions.

When a `PENDING` swap's shift has ended (`endsAt <= now`), `"Accept"` and `"Approve"` are hidden, `"This shift has ended."` is displayed (`bodySmall`, `onSurfaceVariant`), and `"Decline"`, `"Reject"`, and `"Cancel"` remain available under the same two-button rules. Otherwise, show `"Waiting for <email> to accept"` before acceptance and `"<email> accepted, waiting for approval"` after. REJECTED cards show `"Declined by <email>"`, using resolvedByUserId and the roster's Former team member fallback.

Never show three buttons. Two buttons share equal width. Accept or Approve is filled/right; Decline, Reject or Cancel is outlined with existing destructive text. Stack full width with the main action first on label wrap or font scale >= 1.3. Keep the wrap-aware Button mode and busy guard. Actions run directly with no confirmation dialog. A manager says Reject; a target says Decline.

Source: `app/src/components/rota/scheduling/SwapCard.tsx`.

Tokens: `cardSurface`, `outlineVariant`, `cardRadius`, `surfaceContainerLow`, `shape.medium`, `onSurface`, `onSurfaceVariant`, `swapPendingBg`, `swapPendingFg`, `swapApprovedBg`, `swapApprovedFg`, `swapRejectedBg`, `swapRejectedFg`, `swapCancelledBg`, `swapCancelledFg`, `shiftMineBg`, `shiftMineFg`, `buttonFilledBg`, `buttonFilledLabel`, `buttonDestructiveBg`, `buttonDestructiveLabel`. Also exports `EmployeeRow` and `TeamInviteCard`.
