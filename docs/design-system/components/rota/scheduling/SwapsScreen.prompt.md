Rota Swaps screen (`app/src/app/swaps.tsx`), pushed at `/swaps` from the Schedule top app bar (`swap_horiz` icon button). Available to Owner, Manager, and Staff (not a bottom navigation tab). Hardware Back navigates back.

```jsx
<SwapsScreen />
```

Layout from top to bottom:
1. Two-line `TopAppBar` (`80 dp` height so the title starts `18 dp` below the status bar): `navIcon="arrow_back"` (`navLabel="Back"`), `title="Swaps"` for Owner/Manager or `"My requests"` for Staff, and `subtitle` set to the active team name.
2. Status filter strip (`surface`, `1 dp` bottom `outlineVariant`): horizontal `ScrollView` (`16 dp` horizontal / `10 dp` vertical padding, `8 dp` gap) with four fill-only filter `Chip` controls (`type="filter"`, full pill radius, `1 dp` `outlineVariant` stroke when unselected, `secondaryContainer` fill only when selected, no tick):
   - `"Pending"` (selected by default)
   - `"Approved"`
   - `"Declined"`
   - `"Cancelled"`
3. Scrollable list (`16 dp` padding, `12 dp` vertical gap) with pull-to-refresh (`RefreshControl`) rendering `SwapRequestCard` (`SwapCard`) items for the selected status. At most two actions run directly on tap with no confirmation dialogs. Owner/Manager: Reject and Approve on another person's request, Cancel and Approve on their own. Staff requesters: Cancel only; other Staff: none. Owner/Manager targets follow the role rule. Resolved cards show none. Two actions share equal width with Approve right, then stack full width with Approve first on label wrap or font scale >= 1.3 (see [SwapRequestCard](../people/SwapRequestCard.prompt.md)); missing or removed members display as `"Former team member"`.

States and copy:
- Loading: two `132 dp` full-width `Skeleton` cards (`12 dp` gap).
- Load error: `EmptyState` (`tone="error"`, `icon="error"`, `title="Could not load swap requests"`, filled `"Retry"` button, message from `mapSwapLoadError`).
- Empty states (`EmptyState`, `icon="swap_horiz"`):
  - `Pending` (`tone="primary"`): title `"No pending swaps"`, body `"New shift swap requests will appear here."`
  - `Approved` (`tone="neutral"`): title `"No approved swaps"`, body `"Approved swap requests will appear here."`
  - `Declined` (`tone="neutral"`): title `"No declined swaps"`, body `"Declined swap requests will appear here."`
  - `Cancelled` (`tone="neutral"`): title `"No cancelled swaps"`, body `"Cancelled swap requests will appear here."`
- Outcome `Snackbar` toasts (`"Swap approved."`, `"Swap declined."`, `"Swap cancelled."`) and all swap error messages live in `components/feedback/Snackbar.prompt.md`.
