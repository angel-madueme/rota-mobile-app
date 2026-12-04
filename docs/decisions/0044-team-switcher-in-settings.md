# 0044: Team switcher in Settings and deferring copy invite link

- Status: Accepted (Phase 18a)
- Date: 2026-12-03
- Context: Milestone 2 (`FR-TEAM-05`, `Q-07`, `PRD Section 14.1`, `AGENTS.md Section 21`, Decisions `0039`, `0040`, `0043`)

## Decision 1: Place the team switcher in Settings, not in the Team header

`FR-TEAM-05` places switching between teams inside **Settings** (switching updates the active team context across tabs and clears stale team data/views). `Q-07` confirms Settings holds team switching and account actions rather than adding switcher chrome or a second navigation trigger in the Team tab `TopAppBar`. Section `14.1` lists Settings with profile and sign-out/account controls plus multi-team switching, while the Team tab `TopAppBar` remains `Team` with no action buttons.

### UI, cache, and state behavior

1. **Settings row (`app/src/app/home/settings.tsx`)**:
   - The active-team display keeps the existing `"Team"` label and team name (`testID="home-team-name"`).
   - When the user belongs to **two or more teams** (`memberships.length >= 2`), that row becomes a tappable button (`minHeight >= 48dp`, `accessibilityRole="button"`, `accessibilityLabel="Switch team, current team {team name}"`) with a trailing `chevron-right` icon.
   - When the user belongs to **only one team**, the row stays plain text with no chevron and no press handler.
2. **Modal switcher sheet (`app/src/components/rota/people/TeamSwitcherSheet.tsx`)**:
   - Opens a modal `BottomSheet` titled `"Switch team"` containing one `ListItem` per membership from `GET /api/v1/me`.
   - Each row renders the team name and a `StatusBadge` using the existing role tokens (`owner`, `manager`, `staff`).
   - The currently active team row carries `selected` state, a `check` trailing icon, and `accessibilityLabel="Current team"`.
   - Opening the sheet triggers `queryClient.fetchQuery({ queryKey: ME_QUERY_KEY, queryFn: fetchMe, staleTime: 0 })` so newly accepted invites, removals, or role changes appear immediately despite the 5-minute `useMeQuery` `staleTime`.
   - If cached `/me` data already exists, rows render immediately while the background refresh runs; if no cached rows exist while refreshing, `Skeleton` placeholder rows render.
3. **Refresh error rules**:
   - `401 UNAUTHENTICATED`: stay quiet in the switcher UI so `apiClient` handles session expiry cleanly.
   - Error with cached teams shown: keep the cached list rendered and usable, and show an inline error `Alert` above the list.
   - Error with nothing cached: render an `EmptyState` (`tone="error"`) inside the sheet with a `"Retry"` action that re-runs the `/me` fetch.
4. **Selection and cross-tab sync**:
   - Tapping another team resolves the membership through `resolveActiveMembership(latestMe, membership.teamId)`, updates `activeTeamId` via `useAuthStore.getState().setActiveTeamId(...)` (the single shared source of truth also used by the removed-person flow in `useTeamRouteSync`), closes the sheet, stays on Settings, and displays a `Snackbar`.
   - Tapping the already active team closes the sheet without modifying `activeTeamId` or showing a snackbar.
   - Changing `activeTeamId` increments `teamSwitchEpoch` in `authStore`, and `TeamScreen` keys `TeamScreenContent` on `${teamId}:${teamSwitchEpoch}` so any open sheet or dialog (`InviteSheet`, `ManageMemberSheet`, `remove-member-dialog`, `cancel-invite-dialog`) closes and resets on team switch while team-scoped queries (`teamQueryKeys.members(teamId)`, `teamQueryKeys.invites(teamId)`) prevent stale roster or pending-invite leakage.
5. **Create another team stays out of this screen**:
   - `FR-TEAM-01` and `PRD Section 14.1` confine Create Team to onboarding (no authenticated "Create another team" entry exists in the PRD), so none is added here.

### Approved user-facing copy

| Surface | Copy |
|---|---|
| Switcher sheet title | `"Switch team"` |
| Settings row accessibility label | `"Switch team, current team {team name}"` |
| Active team row accessibility label | `"Current team"` |
| Cached refresh failure alert | `"Could not refresh your teams. Check your connection and try again."` |
| Empty refresh failure title | `"Could not load teams"` |
| Empty refresh failure body | `"Check your connection and try again."` |
| Empty refresh failure action | `"Retry"` |
| Switch confirmation snackbar | `"Switched to {team name}."` |

---

## Decision 2: Deferred: copy invite link

Copying or sharing an invite link from the app is **not built in Phase 18a** because pre-implementation verification showed that the current server contract, invite storage, and mobile dependencies cannot support it cleanly as an app-only change:

### Verified findings

- **(a) Server storage and response shape:** The `Invite` table in `server/prisma/global/schema.prisma` stores only a SHA-256 `tokenHash`, never the plaintext invite token. `INVITE_SELECT` in `server/src/modules/invites/invites.repository.ts`, `InvitesService.createInvite`, `InvitesService.listPendingInvites` (`invites.service.ts`), and `docs/API-CONTRACT.md` Section `9.2` (`#6` and `#7`) return `{ id, teamId, email, role, expiresAt, createdAt }` with no raw token and no invite link on either `POST /api/v1/teams/:teamId/invites` or `GET /api/v1/teams/:teamId/invites`. The raw token exists only in memory during `createInvite` and is passed once to the background `EmailQueue` job (Decision `0039` Section `5`).
- **(b) Link format:** The invite link is two-part: the shareable HTTPS landing link sent in email templates (`server/src/lib/email/templates.ts`, `PRD FR-LINK-01`, `.agents/rules/security.md` Section `5`) is `${PUBLIC_BASE_URL}/l/invite?token=<encodedToken>`, and `/l/landing.js` (`server/src/routes/landing.ts`) redirects to the deep link `${scheme}://invite?token=<encodedToken>` (default `rota://invite?token=...`).
- **(c) Clipboard capability:** No clipboard package is present in `app/package.json`, `package-lock.json`, `app/app.json`, or `app/eas.json`. Configured plugins in `app/app.json` are `expo-router`, `expo-splash-screen`, `expo-notifications`, and `expo-secure-store`, and `app/eas.json` targets custom Android `developmentClient` builds. Adding a native clipboard library such as `expo-clipboard` requires dependency approval (`AGENTS.md Section 5.3`) plus a native rebuild.

### Options considered and costs

- **Option (i) Keep app-only for `POST` only (no DB change) or skip list copy:** Could return the HTTPS link once on `POST`, yet still changes the server contract, still fails to show/copy links for existing pending invites (`GET /invites`), and loses links across app restarts. Zero support for pending-invite rows in Team tab.
- **Option (ii) Server-stored recoverable link or token regeneration plus clipboard dependency:** Returning a link on `GET /invites` requires either persisting a recoverable/encrypted token (creating a sensitive bearer credential at rest in Postgres, whereas Decision `0039` intentionally stores only a one-way SHA-256 hash) or adding a regenerate-token endpoint (revoking previously emailed tokens whenever an Owner copies the link), plus approving and rebuilding for `expo-clipboard`.
- **Option (iii) Chosen deferral: build later as a dedicated server + app phase using the built-in Share sheet:** Revisit invite-link sharing in its own coordinated server and app phase where token-lifecycle/rotation semantics are decided cleanly under security rules (`AGENTS.md N-03` and `security.md`), and use React Native's built-in `Share` API instead of adding a new native clipboard package.

## Consequences

- Multi-team users can inspect all memberships and switch active teams directly in Settings without navigating away or restarting the app.
- Team data isolation (`teamQueryKeys` scoped by `teamId`) and modal/dialog cleanup (`teamSwitchEpoch`) prevent stale roster actions or role controls from carrying over across switches.
- Invite-link copying/sharing awaits a dedicated later phase (Option `(iii)`) with zero unapproved dependencies or uncontracted server workarounds in Phase 18a.
