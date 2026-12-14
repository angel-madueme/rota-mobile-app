Rota `"Your invites"` screen (`app/src/app/invites.tsx`), opened from the first-run choice screen or any teamless tab empty state.

Layout from top to bottom:
1. Single-line `TopAppBar` (`64 dp`): title `"Your invites"`, `navIcon="arrow_back"` (`navLabel="Back"`) returning to the caller (`/start` or `/home/*`). Hardware back matches.
2. Pending invites list (`GET /api/v1/invites/pending`, pull-to-refresh):
   - Loading: two `92 dp` `Skeleton` cards.
   - Error (non-blocking above link input): compact `EmptyState` (`tone="error"`, `title="Could not load invites"`, `"Retry"` button).
   - Empty list: compact `EmptyState` (`icon="mail"`, `title="No invites yet"`, body `"Invites sent to your email show up here. Ask your manager to send one."`).
   - Invite row card (`cardSurface`, `outlineVariant` border, `cardRadius` `16 dp`): team name (`titleMedium`), role `StatusBadge` (`manager` or `staff`), and `"Accept"` `Button` (single-flight double-tap guard).
3. Divider and fallback invite link section below list: `TextField` labeled `"Paste invite link"` and full-width `size="large"` outlined `"Continue"` button reusing `parseInviteLinkInput` and `/invite`.
4. `Snackbar` for `404` (`"That invite is no longer available."`) and `410` (`"This invite link is no longer valid."`) accept outcomes after refreshing the list.
