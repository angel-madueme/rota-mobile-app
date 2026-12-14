Rota teamless tab empty state (`app/src/components/rota/people/TeamlessEmptyState.tsx`), rendered by the Team tab (and shared with Schedule and Activity tabs) when the signed-in user has zero memberships inside `/home`.

Layout inside `Screen` below the tab's `TopAppBar` (`"Schedule"`, `"Team"`, or `"Activity"`):
- `EmptyState` (`icon="users"`, title `"You are not on a team yet"`, body `"Create a team or join one with an invite."`).
- Two full-width `size="large"` (`56 dp`) `Button` actions stacked vertically (`12 dp` gap):
  1. Filled `"Create a team"` navigating to `/create-team?from=<tab>`.
  2. Outlined `"Join a team"` navigating to `/invites?from=<tab>`.

Returning with `X` from Create team or Back from Your invites returns to the tab that opened it. Settings remains usable with account details and Sign out when teamless.
