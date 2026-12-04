# 0043: Member Role Change and Removal in the Mobile App

Status: accepted  
Date: 2026-12-03  

## Context and Problem

Phase 17a shipped the Owner-only server endpoints (`PATCH /api/v1/teams/:teamId/members/:userId` and `DELETE /api/v1/teams/:teamId/members/:userId`). Phase 17b connects the Expo mobile app (`app/`) so the Owner can change a member's role or remove a member from the Team tab, updates the `409 SEAT_LIMIT_REACHED` invite guidance to mention removing a member, and defines how a removed member learns they are no longer part of a team without adding polling or background foreground listeners.

## Decisions

### 1. Owner-Only Entry Point on the Team Tab

- On `TeamScreen` (`app/src/app/home/team.tsx`), only the team `OWNER` can tap member rows, and only for members where `member.userId !== currentUserId` and `member.role !== 'OWNER'`.
- Tappable rows use `ListItem` with `accessibilityRole="button"`, `accessibilityLabel="Manage member {email}"`, `trailingIcon="chevron-right"` alongside the existing `StatusBadge` role pill, and a minimum 56dp height (`>= 48dp`).
- Non-tappable rows (the Owner's own row, and every row for `MANAGER` or `STAFF` viewers) pass no `onPress`, no `accessibilityLabel`, and no `trailingIcon`, rendering a plain non-interactive `View` with no button semantics or chevron.

### 2. ManageMemberSheet and Remove Confirmation Dialog

- Tapping a manageable member opens `ManageMemberSheet` (`app/src/components/rota/people/ManageMemberSheet.tsx`), composed from shared `BottomSheet`, `SegmentedButton`, `Alert`, and `Button` components without editing `docs/design-system/`:
  - Header title `"Manage member"` with the full wrapped member email below it (`numberOfLines` unset so long addresses wrap at `fontScale >= 1.3`).
  - `SegmentedButton` pre-selected to the member's current role with `Manager` and `Staff` options only (never `Owner`).
  - Destructive outlined `Button` (`variant="outlined"`, `size="large"`, `fullWidth`, `destructive`, `leadingIcon="delete"`) labelled `"Remove from team"` separated from the pinned footer by body spacing (`theme.spacing.space16`).
  - Pinned footer primary `Button` (`variant="filled"`, `size="large"`, `fullWidth`) labelled `"Save changes"`, disabled whenever no role change is pending or an action is in flight, with loading state and synchronous ref lock against double-taps during `PATCH`.
- Tapping `"Remove from team"` opens a shared `Dialog`:
  - Title: `"Remove {email}?"`
  - Body: `"This member will lose access to {team}. They can be invited again."`
  - Dismiss button: `"Keep member"` (closes the dialog only, sends nothing, and keeps `ManageMemberSheet` open).
  - Confirm button: `"Remove"` (`destructive`, loading state + synchronous ref lock during `DELETE`).
- Per `.agents/rules/mobile-app.md` Section 6, role changes and member removals never perform optimistic updates; cached queries (`members` on save; both `members` and `invites` on removal) refetch only after server `200 OK`.

### 3. Approved User-Facing Copy

| Surface / Condition | Exact Copy |
|---|---|
| Row accessibility label (Owner only) | `Manage member {email}` |
| Sheet title | `Manage member` |
| Role segmented options | `Manager`, `Staff` |
| Save button | `Save changes` |
| Save button accessibility label | `Save role changes for {email}` |
| Destructive sheet button | `Remove from team` |
| Remove button accessibility label | `Remove {email} from team` |
| Remove dialog title | `Remove {email}?` |
| Remove dialog body | `This member will lose access to {team}. They can be invited again.` |
| Remove dialog confirm / dismiss | `Remove` / `Keep member` |
| Role updated snackbar | `Role updated.` |
| Member removed snackbar | `{email} removed.` |
| `401 UNAUTHENTICATED` (save or remove) | Quiet (handled by session expiry) |
| `404 NOT_FOUND` (save or remove) | `That member is no longer on the team.` |
| `403 FORBIDDEN` (save or remove) | `You can't change this member.` |
| `429 RATE_LIMITED` (`retryAfter > 0`) | `Too many attempts. Try again in {retry}.` |
| `429 RATE_LIMITED` (missing or `0` `Retry-After`) | `Too many attempts. Try again in a moment.` |
| Save fallback error (network, timeout, `503`, `500`, `400`, other) | `Could not update the role. Try again.` |
| Remove fallback error (network, timeout, `503`, `500`, `400`, other) | `Could not remove the member. Try again.` |
| `409 SEAT_LIMIT_REACHED` (invite with pending invites) | `Your team is full. Cancel an invite or remove a member to make room.` |
| `409 SEAT_LIMIT_REACHED` (invite with no pending invites) | `Your team is full. Remove a member to make room.` |
| Removed member toast (`members`/`invites` `404` confirmed against `/me`) | `You are no longer a member of {team}.` |

### 4. Removed Person's Experience and Focus Refetch

Superseded by 0045 for the notice shown after removal.

- Because the app previously had no focus refetch on the Team tab and no foreground/polling refresh loop, `TeamScreen` adds a focus refetch of the roster (`membersQuery.refetch()`) using a safe `useFocusEffect` wrapper skipped during initial mount loading. No polling or `AppState` foreground listener was added.
- When either the roster query (`GET /api/v1/teams/:teamId/members`) or the pending invites query (`GET /api/v1/teams/:teamId/invites`) fails with `404 NOT_FOUND` (regardless of whether stale cached data exists), `TeamScreen` captures `{team}` from the cached `/me` membership before refetching `GET /api/v1/me`:
  - If `GET /api/v1/me` no longer includes `teamId`: closes open sheets and dialogs, removes cached `members` and `invites` queries for `teamId`, clears `activeTeamId`, queues `"You are no longer a member of {team}."`, and either switches `activeTeamId` to the next remaining membership (`resolveActiveMembership(freshMe, null)`) on `/home/team` or routes to `/create-team` when zero memberships remain.
  - `CreateTeamScreen` (`app/src/app/create-team.tsx`) renders `Snackbar` bound to `useToastStore` so the removal notice is visible when a zero-team user lands there.
  - If `GET /api/v1/me` still lists `teamId`, no loop or removal transition runs; the existing error state stays unchanged until manual retry or focus refetch.

### 5. Deferred to Milestone 3 and Phase 18+

- Server-side cascade cleanup of future shift assignments, pending swap requests, activity feed events, and roster cache invalidation remains deferred to Milestone 3 (decision `0042`).
- App-wide foreground (`AppState`) refetch, push-triggered team membership invalidation, and multi-team switcher UI (as other tabs ship) remain deferred to Milestone 3 / Phase 18+.
- Formalizing `ManageMemberSheet` into `docs/design-system/components/rota/people/` remains a design-system proposal outside Phase 17b scope.
