# 0045: Removed-from-team Confirmation Dialog Replacing Toast Notice

Status: accepted  
Date: 2026-12-03  

## Context and Problem

This decision replaces the removed-person toast introduced in Decision 0043 (`"You are no longer a member of {team}."`). When Angel tested the multi-team removal flow on a physical Android phone (member of two teams, viewing Team B when the Owner of B removed her, navigating to Settings and back to Team), she landed on Team A without seeing `"You are no longer a member of {team}."`.

### Diagnosis of the Missing Toast

- **(a) Was the toast queued in that path?** It was queued **only** inside the `TeamScreen` `404` handler (`showToast("You are no longer a member of {cachedTeamName}.")` after `fetchMe` confirmed removal). However, if `GET /api/v1/me` refreshed while the user was in **Settings** (for example by opening the Team Switcher with `staleTime: 0` or when `useMeQuery`'s 5-minute `staleTime` expired in `HomeTabsLayout` / `SettingsScreen`), `useTeamRouteSync` saw that `activeTeamId` (Team B) was missing from `meData.memberships` and silently called `setActiveTeamId(teamA)` **without queuing any toast at all**. Returning to the Team tab then loaded Team A directly and never hit a `404` on Team B.
- **(b) Where was the queued toast rendered when another team existed, and was there a Snackbar on Team?** `TeamScreenContent` (`app/src/app/home/team.tsx`) did render `<Snackbar testID="team-snackbar" ... />` bound to `useToastStore((s) => s.message)`. However, `SettingsScreen` and `HomeTabsLayout` did not render `useToastStore`, and even when `team-snackbar` did render on Team A, `Snackbar` auto-dismisses after `durationMs = 5000` (5 seconds) and calls `clearToast()`.
- **(c) Did the `teamSwitchEpoch` remount of `TeamScreenContent` added in Phase 18a clear or hide it?** No. `useToastStore` lives in global Zustand state outside `TeamScreenContent`, so bumping `teamSwitchEpoch` (`setActiveTeamId(null)` then `setActiveTeamId(nextTeamId)`) remounted `TeamScreenContent` with `useToastStore.getState().message` still populated.
- **(d) Did a Phase 17b test cover the next-team path, and why did it pass?** Yes (`memberManage.test.tsx`, `"focus refetch reloads roster when returning to Team tab, and if 404 + user still has another team, switches to it with toast"`). It passed because it mounted `<TeamScreen />` alone (no `SettingsScreen` or `HomeTabsLayout` triggering an earlier `/me` sync), triggered the `404` handler synchronously on focus while `/me` was still unrefetched until the `404` check, stubbed `router.replace('/home/team')` as a no-op `jest.fn()`, and asserted `team-snackbar` immediately inside `settle()` (~60ms) before the 5-second auto-dismiss timer could fire.

## Decisions

### 1. Replace the Ephemeral Toast with a Modal Dialog (`RemovedFromTeamDialog`)

- Removed the `"You are no longer a member of {team}."` toast call in `team.tsx` and removed `create-team-snackbar` / `useToastStore` usage from `create-team.tsx`. (`Snackbar` itself remains in the design system and continues serving invite acceptance in `team.tsx` and team switching `"Switched to {team name}."` in `settings.tsx`).
- Added an in-memory Zustand store (`app/src/lib/removedNoticeStore.ts`) holding at most one `notice: { removedTeamName, nextTeamName } | null`, the last confirmed active `{ userId, teamId, teamName }` seen in `/me`, and a `team404CheckInFlight` coordination flag. Showing a new notice replaces any prior one so only one dialog can ever appear (showing the latest). Signing out (`status === 'signedOut'`) resets the store automatically.
- Built `RemovedFromTeamDialog` (`app/src/components/rota/people/RemovedFromTeamDialog.tsx`) using the shared `Dialog` component (`app/src/components/overlays/Dialog.tsx`):
  - Single button only (`dismissLabel=""`, `confirmLabel="Continue"`), `dismissible={false}`, no `onClose`/`onDismiss`, and no timeout. Tapping outside the backdrop or pressing Android hardware back does not dismiss it.
  - Tapping `"Continue"` calls `dismissNotice()`, clearing the notice so it does not reappear.
- Mounted the dialog above any team-switch remount boundary via `RemovedNoticeHost`:
  - At root level in `app/src/app/_layout.tsx` (active while `status === 'signedIn'` on `/home`, `/home/*`, and `/create-team`), preventing nested `HomeTabsLayout`, outer `TeamScreen`, and `CreateTeamScreen` from mounting duplicate dialogs via `RemovedNoticeHostContext`.
  - Fallback hosts in `HomeTabsLayout` (`app/src/app/home/_layout.tsx`), outer `TeamScreen` (outside `<TeamScreenContent key={contentKey}>` in `app/src/app/home/team.tsx`), and `CreateTeamScreen` (`app/src/app/create-team.tsx`) when rendered standalone outside `RootLayout`.
- Updated both removal paths so neither silent drop nor 404 misses the notice:
  1. **Team tab `404` path (`team.tsx`):** When `members` or `invites` `404` triggers fresh `GET /api/v1/me` (`staleTime: 0`) and `removedTeamId` is no longer present, clears `confirmedTeam` for `removedTeamId`, closes open sheets/dialogs, removes cached `members` and `invites` queries for `removedTeamId`, clears `activeTeamId`, switches to `resolveActiveMembership(freshMe, null)` (or routes to `/create-team`), and sets the removal dialog notice. If `/me` still lists `removedTeamId`, no dialog is shown.
  2. **Settings / `/me` sync path (`useTeamRouteSync.ts`):** When `meData` refreshes for the signed-in user while `activeTeamId` matches a previously `/me`-confirmed team that is now missing from `meData.memberships` (for example opening Switch Team in Settings after removal), clears cached `members` and `invites` queries for that team, resolves `resolveActiveMembership(meData, null)` (or `null` -> `/create-team`), sets `activeTeamId`, and triggers the same removal dialog. When `Settings` has the switcher sheet open (`switcherOpen && !removedNotice`), it yields cleanly to the dialog.

### 2. Approved User-Facing Copy

| Surface | Exact Copy |
|---|---|
| Dialog title | `You are no longer a member of {team name}` |
| Dialog body (another team exists) | `You are now in {next team name}.` |
| Dialog body (zero teams remain) | `You can create a team, or wait for a new invite.` |
| Dialog action button | `Continue` |

## Consequences

- Removed users cannot miss the notice due to a 5-second toast timeout, navigating via Settings before returning to the Team tab, `TeamScreenContent` remounting on `teamSwitchEpoch`, or routing to `/create-team`.
- Only one removal dialog is ever mounted and shown at a time across both the Team area and `/create-team`, and it remains visible until explicitly dismissed with `"Continue"`.
