M3 snackbar for brief, low-priority confirmations with one optional action. Uses a 12 dp corner radius (`--rota-snackbar-radius` / medium shape token, `4 dp` in stock M3), with `16 dp` horizontal side margins (`screenPadding`) and `16 dp` bottom offset built into the shared `Snackbar` overlay wrapper.

```jsx
<Snackbar message="Shift deleted." action="Undo" />
```

## Swap snackbars and error messages

All swap outcome toasts and plain-English error messages live here as the single copy list (`app/src/app/swaps.tsx`, `app/src/app/home/schedule.tsx`, `app/src/lib/swapErrors.ts`). Raw server codes never appear to users.

- Success outcomes on Swaps screen:
  - Approve: `"Swap approved."`
  - Reject: `"Swap declined."`
  - Cancel: `"Swap cancelled."`
  - Request swap (Schedule): no success toast; instead `ShiftCard` shows an immediate optimistic `"Swap requested"` badge, settling to `"Awaiting approval"`.
- Swap mutation errors (`mapSwapMutationError`):
  - `ALREADY_RESOLVED` (409): `"This swap request has already been resolved."`
  - `SHIFT_OVERLAP` (409): `"This person already has a shift at that time."`
  - `REQUEST_IN_PROGRESS` or other `409`: safe server message if plain language (no uppercase `ERROR_CODE`), otherwise `"A swap request is already in progress for this shift."`
  - `TEAM_RESTRICTED` (402): `"This team subscription is restricted. Only billing actions are available."`
  - `FORBIDDEN` (403):
    - `create`: `"You can only request a swap for your own shift."`
    - `cancel`: `"Only the person who requested this swap can cancel it."`
    - `approve` or `reject`: `"You do not have permission to resolve swap requests."`
  - `NOT_FOUND` (404):
    - `create`: `"That shift is no longer available."`
    - `approve`, `reject`, or `cancel`: `"That swap request is no longer available."` (and removed-from-team check runs first)
  - `VALIDATION_ERROR` (400): safe server message if plain language, otherwise `"Check the swap request details and try again."`
  - `RATE_LIMITED` (429): `"Too many requests. Try again in {retry}."` (falls back to `"a moment"` when `retryAfter` is missing)
  - Network or unknown fallbacks:
    - `create`: `"Could not send swap request. Try again."`
    - `approve`: `"Could not approve swap. Try again."`
    - `reject`: `"Could not decline swap. Try again."`
    - `cancel`: `"Could not cancel swap. Try again."`
  - `401` (`UNAUTHENTICATED` / `TOKEN_REUSED`): quiet (`null` / no snackbar; handled by auth refresh/sign-out)
- Swaps list load errors (`mapSwapLoadError`, shown in `EmptyState` body):
  - `RATE_LIMITED` (429): `"Too many requests. Wait {retry} and try again."` (falls back to `"a moment"`)
  - `401` (`UNAUTHENTICATED` / `TOKEN_REUSED`): quiet (`null`)
  - Network or other errors: `"Could not load swap requests right now. Check your connection and try again."`


