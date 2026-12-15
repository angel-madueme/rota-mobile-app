Rota `"Your invites"` screen (`app/src/app/invites.tsx`), opened from the first-run choice screen or any teamless tab empty state.

Layout from top to bottom inside `<GradientBackground>` and `<KeyboardAwareScreen style={{ backgroundColor: 'transparent' }}>`:
1. No `TopAppBar`. `FirstRunHeader` renders:
   - Right-aligned `48 x 48 dp` circular close button (`accessibilityLabel="Close"`, `cardSurface` fill, `1 dp` `outlineVariant` stroke, `onSurface` `close` icon) returning to the caller (`/start` or `/home/*`). Hardware back matches.
   - Title `"Your invites"` (`headlineLarge`, `onBackground`, aligned at `insets.top + 72 dp`) and supporting text `"Accept an invite to join a team."` (`bodyLarge`, `onPrimaryContainer`).
2. Pending invites list (`GET /api/v1/invites/pending`, pull-to-refresh):
   - Loading: two `92 dp` `Skeleton` cards.
   - Error (non-blocking above paste card): compact `EmptyState` (`onGradient`, `tone="error"`, `title="Could not load invites"`, `"Retry"` button).
   - Empty list: compact `EmptyState` (`onGradient` with `cardSurface` icon circle and `onPrimaryContainer` description, `icon="mail"`, `title="No invites yet"`, body `"Invites sent to your email show up here. Ask your manager to send one."`).
   - Invite row card (`cardSurface`, `outlineVariant` border, `cardRadius` `16 dp`): team name (`titleMedium`), role `StatusBadge` (`manager` or `staff`), and `"Accept"` `Button` (single-flight double-tap guard).
3. No divider above paste section. Paste invite card (`cardSurface`, `1 dp` `outlineVariant` border, `cardRadius` `16 dp`, `cardPadding` `16 dp`, `12 dp` gap):
   - `TextField` labeled `"Paste invite link"` (default opaque card tokens, without `onGradient`).
   - Full-width `size="sheet"` (`48 dp`) `variant="tonal"` `"Continue"` button reusing `parseInviteLinkInput` and `/invite`.
4. `Snackbar` for `404` (`"That invite is no longer available."`) and `410` (`"This invite link is no longer valid."`) accept outcomes after refreshing the list.
