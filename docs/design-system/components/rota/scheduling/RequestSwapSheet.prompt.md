Rota modal bottom sheet opened from `ShiftDetailSheet` so the current assignee of a future shift can choose a teammate to swap with and send a swap request (`app/src/components/rota/scheduling/RequestSwapSheet.tsx`).

```jsx
<RequestSwapSheet open={Boolean(requestSwapShift)} shift={requestSwapShift} teamTimeZone="America/New_York" currentUserId={currentUserId} members={members} submitting={isPending} onClose={close} onConfirm={confirmSwap} />
```

Renders inside a modal `BottomSheet` (`title="Request swap"`). Opening `RequestSwapSheet` closes `ShiftDetailSheet`. Content from top to bottom (`24 dp` horizontal padding matching the sheet title, `16 dp` vertical gap):
1. Outlined shift summary card (`cardSurface`, `1 dp` `outlineVariant`, `16 dp` `cardRadius`, `14 dp` padding, `2 dp` vertical gap): shift `title` (`titleMedium`, `onSurface`, `numberOfLines={2}`) and formatted time range (`bodyMedium`, `onSurfaceVariant`, `"ccc, d MMM yyyy · HH:mm - HH:mm"` with optional `" (ends next day)"` in `teamTimeZone`).
2. Search `TextField` (`label="Swap with"`, `leadingIcon="search"`, `placeholder="Search team member"`), disabled while `submitting`.
3. Bordered member picker card (`cardSurface`, `1 dp` `outlineVariant`, `16 dp` `cardRadius`) wrapping a vertical `ScrollView` (`maxHeight: 240`). Lists current team members excluding the requester (`member.userId !== currentUserId`), sorted alphabetically and filtered case-insensitively by email:
   - Each row is a `1`-line `ListItem` (`Divider` between rows) with a `32 dp` initial `Avatar` and member email (`headline`).
   - Selection uses `selected` fill only (`secondaryContainer`, no check tick).
   - Empty states (`20 dp` padding, `bodyMedium`, `onSurfaceVariant`): `"No other team members available to swap with."` when the team has no other members, or `"No team members match your search."` when search matches nobody.

Footer (`BottomSheet` `actions`): two equal-width `size="sheet"` buttons with a 12 dp gap: outlined `"Cancel"` (closes the sheet; disabled while `submitting`) and filled `"Send request"` (disabled until a member is selected or while `submitting`; shows `loading` while submitting). Sheet size uses a 48 dp minimum height and growing, wrapping labels as specified in Button.prompt.md. Send request sits on the right. Stack full width with Send request on top when either label wraps or font scale is 1.3 or larger. Outcomes do not show a success toast on Schedule; instead `ShiftCard` displays an optimistic `"Swap requested"` badge while the request settles to `"Awaiting approval"`. Swap failure snackbars are defined in `components/feedback/Snackbar.prompt.md`. Tokens: `surfaceContainerLow`, `sheetRadius`, `cardSurface`, `cardRadius`, `outlineVariant`, `secondaryContainer`, `onSurface`, `onSurfaceVariant`, `buttonFilledBg`, `buttonFilledLabel`, `spacing.space12`, `spacing.space16`, `spacing.space24`.
