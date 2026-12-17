Rota cover offer card (`CoverOfferCard` in `app/src/components/rota/scheduling/CoverOfferCard.tsx`) shown inside the `"Cover offers"` section on `SwapsScreen`.

```jsx
<CoverOfferCard offer={offer} teamTimeZone="America/New_York" currentUserId={currentUserId} resolveMemberEmail={resolveMemberEmail} canManage={canManage} activeAction={activeAction} onApprove={approveOffer} onDecline={declineOffer} onWithdraw={withdrawOffer} />
```

Outlined card (`cardSurface`, `1 dp` `outlineVariant`, `cardRadius` `16 dp`, `16 dp` padding, `10 dp` vertical gap). Content from top to bottom:

1. Badge row: `StatusBadge` (`size="small"`, `status="offer-pending"`, label `"Offer pending"`).
2. Single shift summary: when `offer.shift` is present, displays `title` (`titleMedium`, `onSurface`) and `bodyMedium` 24-hour shift window formatted with `formatSwapShiftWhen` (`"ccc, d MMM yyyy · HH:mm - HH:mm"` + `" (ends next day)"` if crossing midnight) in `teamTimeZone`. When `offer.shift` is `null`, displays `"Shift no longer exists"` (`titleMedium`, `onSurfaceVariant`).
3. Offerer box (`surfaceContainerLow`, `shape.medium` `12 dp`, `10 dp` padding): `24 dp` initial `Avatar` and resolved email (`"Former team member"` if no longer in the team roster).
4. Manager waiting line (`canManage === true`): `"Waiting for approval: <offererEmail> offered to cover"` (`bodySmall`, `onSurfaceVariant`). Hidden from Staff.
5. Requested timestamp (`bodySmall`, `onSurfaceVariant`): `"Requested <ccc, d MMM yyyy> · <HH:mm>"` in `teamTimeZone`.
6. Wrap-aware action row (max two `size="medium"` buttons, equal width horizontally, stacked full width with `Approve` first on wrap or `fontScale >= 1.3`, busy guard, no confirmation dialog):
   - Manager or Owner (`canManage && !isOfferer`): `"Decline"` (outlined destructive) and `"Approve"` (filled, right/top; `"Approve"` hidden once `startsAt <= now`, leaving `"Decline"` full width).
   - Manager or Owner who is also the offerer (`canManage && isOfferer`): `"Withdraw offer"` (outlined destructive) and `"Approve"` (filled, right/top; `"Approve"` hidden once `startsAt <= now`, leaving `"Withdraw offer"` full width).
   - Staff offerer (`!canManage && isOfferer`): `"Withdraw offer"` (outlined destructive, full width, stays visible after `startsAt <= now`).
   - Resolved offers: no actions.

Tokens: `cardSurface`, `outlineVariant`, `cardRadius`, `surfaceContainerLow`, `shape.medium`, `onSurface`, `onSurfaceVariant`, `shiftOfferPendingBg`, `shiftOfferPendingFg`, `buttonFilledBg`, `buttonFilledLabel`, `buttonDestructiveBg`, `buttonDestructiveLabel`.
