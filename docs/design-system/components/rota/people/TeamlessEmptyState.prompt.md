Rota teamless tab empty state (`app/src/components/rota/people/TeamlessEmptyState.tsx`), rendered by Schedule, Team, and Activity tabs when the signed-in user has zero memberships inside `/home`.

Layout inside `Screen` (`16 dp` outer horizontal `screenPadding`, `EmptyState` horizontal padding overridden to `0 dp` and `actionsRow` `width: '100%'` so buttons share the `16 dp` edge margin with the Create team form button):
- Per-tab copy:
  - Team: title `"No team yet"`, body `"Create a team or join one with an invite."`.
  - Schedule: title `"No schedule yet"`, body `"Once you have a team, your shifts will show up here."`.
  - Activity: title `"No activity yet"`, body `"Once you have a team, updates will show up here."`.
- Two full-width `size="large"` (`56 dp`) `Button` actions stacked vertically (`12 dp` gap):
  1. Filled `"Create a team"` navigating to `/create-team?from=<tab>`.
  2. Outlined `"Join a team"` navigating to `/invites?from=<tab>`.

Returning with the right circular `X` button (or hardware back) from Create team or Your invites returns to the tab that opened it. Settings remains usable with account details and Sign out when teamless.
