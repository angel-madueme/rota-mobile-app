# Milestone 2 Exit Note: Teams, Roles, Invites, and Permissions

Date: 2026-12-05  
Status: Closed  

## Done
- Team creation (`POST /api/v1/teams`), profile and team listing (`GET /api/v1/me`), team details and settings updates (`GET/PATCH /api/v1/teams/:teamId`), and member roster viewing (`GET /api/v1/teams/:teamId/members`) with curated IANA time zone selection and the Create Team onboarding flow (including invite waiting guidance and shared Sign out).
- Invite lifecycle across server and app (`POST/GET/DELETE /api/v1/teams/:teamId/invites`, `POST /api/v1/invites/preview`, `POST /api/v1/invites/accept`, `GET /l/invite` landing page, `/invite` preview and accept screens, pending invite persistence across login/signup) with live 5-seat cap enforcement (`D-20`), duplicate pending invite refresh without extra seats, `SELECT ... FOR UPDATE` concurrency locking, and fail-closed Redis rate limits.
- Owner-only member management on server and app (`PATCH/DELETE /api/v1/teams/:teamId/members/:userId`, Team tab roster controls, `ManageMemberSheet`, remove confirmation dialog) enforcing single-Owner protections (`D-01`), immediate `404 NOT_FOUND` revocation on removed members' next team request, and the non-dismissible `RemovedFromTeamDialog` modal notice (Decision `0045`).
- Settings team switcher (`TeamSwitcherSheet`, `teamSwitchEpoch` remounting, team-scoped query caches) while shipping only `Team` and `Settings` tabs until Schedule and Activity ship (Decisions `0038`, `0044`), alongside newest-signup-wins protection against unverified sign-up account hijacking (Decision `0041` Rule 1).
- PRD-driven permission matrix (`76` tests in `permission-matrix.test.ts`) and cross-team and cross-shard isolation (`5` tests in `cross-team-isolation.test.ts`) pass with zero PRD discrepancies; all server tests (`34` files, `470` tests, Vitest and Supertest) and app tests (`22` suites, `392` tests, Jest) pass with typecheck and lint clean.

## Deferred to Later Milestones
- **FR-TEAM-04 shift, swap, and activity cleanup (Milestone 3)**: Unassigning future shifts, cancelling pending swap requests, writing `activity_events` rows on member removal, and invalidating `roster:<teamId>` caches wait until shard schedule and activity tables ship in Milestone 3 (Decisions `0042`, `0043`). `Schedule` and `Activity` navigation tabs also ship in Milestone 3 (Decision `0038`).
- **Roster cache and `ryow:` tracking on invite accept (Milestone 3 / Milestone 6)**: Hooking `roster:<teamId>` invalidation and `ryow:<userId>` read-your-own-writes markers into invite acceptance waits until caching and read-replica routing ship in Milestones 3 and 6 (Decision `0039`).
- **Foreground refresh, push invalidation, and stale unverified cleanup (Milestone 4)**: App-wide `AppState` foreground refetch, push notifications for role changes and removals, scheduled cleanup of expired unverified accounts (Decision `0041`), and `FR-AUTH-04` logout push-token removal wait until background jobs and push arrive in Milestone 4 (Decisions `0041`, `0042`, `0043`).
- **Initial team `PENDING_PAYMENT` status and team status gate (Milestone 5)**: `TEAM_INITIAL_STATUS` remains `'ACTIVE'` in Milestone 2; flipping it to `'PENDING_PAYMENT'`, resetting the database column default, and mounting team status gate middleware run in Milestone 5 when billing routes exist (Decision `0035`, `docs/PRD.md` Section 18 `Milestones`, `M5 Gate`).
- **Unverified magic link password clearing and `/auth/resend-verification` (Decision `0041` Rule 2)**: Clearing `passwordHash` when a `MAGIC` token verifies an unverified user waits until `POST /api/v1/auth/resend-verification` ships separately from `/auth/magic-link`.
- **Copy invite link (later coordinated server and app phase)**: Deferred because invites store only a SHA-256 hash and no clipboard dependency is installed; a dedicated server and app phase will define link lifecycle rules and use React Native's built-in `Share` sheet (Decisions `0039`, `0044`).
- **FR-SYS-08 Sentry error reporting (Milestone 7)**: Server and mobile Sentry instrumentation waits for Milestone 7 hardening (`docs/PRD.md` Section 18 `Milestones`, `M7` Hardening and delivery).

## Still Open
- Formalizing `ManageMemberSheet`, `TeamSwitcherSheet`, and `RemovedFromTeamDialog` component notes under `docs/design-system/` remains a design-system documentation follow-up for Angel.
- Remove selection ticks from design-system files (`SegmentedButton`, `SelectField`, `Chip`, `ListItem` note, plan card in `MoreScreens`). The app no longer shows them.

## Known issues
- Server tests must run with `--fileParallelism=false`. The default parallel run fails with a database connection error.
- `authScreens.test.tsx` and `smoke.test.tsx` leave Jest hanging after all tests pass (message: `Jest did not exit one second after the test run has completed`). The tests themselves pass.
