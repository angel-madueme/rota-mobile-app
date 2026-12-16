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
3. Below the status strip on the `Pending` filter, when at least one pending cover offer exists (`GET /api/v1/teams/:teamId/cover-offers?status=PENDING`), displays a `"Cover offers"` section header followed by `CoverOfferCard` items (Approve/Decline for Managers and Owners, Withdraw offer/Approve if self-offering Manager, Withdraw offer for Staff). Hidden completely when empty so swap loading and empty states remain unchanged.
4. Swap list uses existing padding, status chips and pull-to-refresh. The Declined chip queries REJECTED for target declines and manager rejections.

## Consent and actions (decision 0053)

For PENDING cards, target identity takes precedence until acceptance:

- Target in any role, not yet accepted: Decline and Accept.
- Owner/Manager target after acceptance: Reject and Approve.
- Uninvolved Owner/Manager: Reject before acceptance, Reject and Approve after.
- Owner/Manager requester: Cancel before acceptance, Cancel and Approve after.
- Staff requester: Cancel only. Other Staff, including an accepted target: no actions.
- Resolved swaps: no actions.

Show `"Waiting for <email> to accept"` before acceptance and `"<email> accepted, waiting for approval"` after. REJECTED cards show `"Declined by <email>"`, using resolvedByUserId and the roster's Former team member fallback.

Never show three buttons. Two buttons share equal width. Accept or Approve is filled/right; Decline, Reject or Cancel is outlined with existing destructive text. Stack full width with the main action first on label wrap or font scale >= 1.3. Keep the wrap-aware Button mode and busy guard. Actions run directly with no confirmation dialog. A manager says Reject; a target says Decline.

States and copy:
- Loading: two `132 dp` full-width `Skeleton` cards (`12 dp` gap).
- Load error: `EmptyState` (`tone="error"`, `icon="error"`, `title="Could not load swap requests"`, filled `"Retry"` button, message from `mapSwapLoadError`).
- Empty states (`EmptyState`, `icon="swap_horiz"`):
  - `Pending` (`tone="primary"`): title `"No pending swaps"`, body `"New shift swap requests will appear here."`
  - `Approved` (`tone="neutral"`): title `"No approved swaps"`, body `"Approved swap requests will appear here."`
  - `Declined` (`tone="neutral"`): title `"No declined swaps"`, body `"Declined swap requests will appear here."`
  - `Cancelled` (`tone="neutral"`): title `"No cancelled swaps"`, body `"Cancelled swap requests will appear here."`
- Outcome `Snackbar` toasts (`"Swap accepted."`, `"Swap approved."`, `"Swap declined."`, `"Swap cancelled."`) and all swap error messages live in `components/feedback/Snackbar.prompt.md`.
