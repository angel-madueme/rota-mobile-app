# Cleanup round before M4

## Done

Work stayed on `fix/cleanup-round-before-m4`. At takeover, `git log main..HEAD` was empty. All inherited edits were unstaged.

| Item | Inherited changed files |
|---|---|
| 2 | `app/src/components/containment/ListItem.tsx`, `app/src/app/home/team.tsx`, `app/test/teamTab.test.tsx`, `docs/design-system/components/containment/ListItem.prompt.md` |
| 3 | `server/src/routes/me.ts`, `server/test/teams.test.ts` |
| 4 | `app/test/authScreens.test.tsx`, `app/test/smoke.test.tsx`, `server/test/signup-unverified-replacement.test.ts` |
| Owner's separate work | `docs/LEARNING-LOG.md`, left unstaged and untouched |

Item 2 retained the inherited implementation. The row already has `alignItems: 'center'`. A bare StatusBadge overrides that with `alignSelf: 'flex-start'`. The new trailing wrapper contains that override, allowing the wrapper to center against the text block. Colors, text, size and padding stay unchanged. Every trailing usage was checked: pending invites, the roster's badge group, and TeamSwitcherSheet's badge wrapper. String and number trailing content keeps its original rendering path. The regression test checks the actual row and wrapper layout styles. TeamSwitcherSheet's existing tests also run.

Item 3 retained `requireAuthChain()`, which returns `[requireAuth(options), perUserRateLimit]`. JWT validation and revocation checking therefore remain identical. The profile handler and its response are unchanged. The added rejection is the shared `429 RATE_LIMITED` with `Retry-After`; the limiter fails open on Redis failure. Tests seed the real Redis counter at 599 and check request 600 succeeds and request 601 is rejected. The outage test rejects Redis `eval`, matching the existing limiter outage testing approach.

Additional files changed during review: `docs/API-CONTRACT.md` belongs to Item 3; `app/test/firstRunChoice.test.tsx` and this report belong to Item 4. Temporary diagnostic scripts are removed before delivery.

### Contract exception and app response

Reason for the old `/me` exception: **none found**. The surrounding section, decision-folder searches, and `git log -p -S 'currently remains on' -- docs/API-CONTRACT.md` were reviewed. Commit `3c1801635c189f9707985e87e51e3b7c78ed185b` introduced the descriptive sentence without a rationale. The approved contract edit removes it and explicitly lists `/me` in section 3.1. PRD was not edited.

The app response was traced through `apiClient.ts`, `queryClient.ts`, `index.tsx`, `login.tsx`, `useTeamRouteSync.ts`, `home/_layout.tsx`, and the tab screens. A 429 becomes an ApiError with Retry-After. Query defaults do not retry 4xx responses. Sign-in establishes the session and enters Home independently of `/me`. The root gate routes to Home even if membership lookup fails. Home releases its cold-start Splash or sign-in spinner when the query is in its error state. Without cached membership data, Schedule and the other data tabs show their existing load error and Retry action. With cached data, it remains available. The first-run membership decision stays pending until a later successful fetch, then existing routing resumes. There is no automatic retry at Retry-After. This was a source review, not an Android-device 429 injection. No app behavior change was made for Item 3.

### Item 4 diagnoses

| Problem | Evidence and action |
|---|---|
| Parallel server files | Setup loads the same local database and Redis targets in every worker and sets connection limits per client, without per-worker database or Redis namespaces. Prisma registries are per process, so pools multiply with workers. Some auth fixtures clean records by suite-wide email prefixes. A complete parallel-files failure was not reproduced or attributed to one cause in this round. Full isolation needs an audit of fixture ownership, cleanup, rate-limit keys, worker pool limits and client teardown. That broader change was deferred; the requested serial-file command was retained. |
| Smoke hang | The inherited explicit query-client clear was retained. The smoke suite passed and exited with open-handle detection. |
| Auth-screen hang | Sections HomeScreen, MagicScreen, ResetScreen and NotFoundScreen were run separately. Only HomeScreen stayed alive. Timer instrumentation captured 86400000 ms timers from TanStack Query `Query.scheduleGc`, including `removeObserver` after logout/cache clearing. The test-only correction sets gcTime to Infinity for this suite, which explicitly clears queries, restores the original defaults afterward, and awaits query cancellation during teardown. Inherited unmounts before replacing renderers were retained. The inherited ACTIVE_HANDLES debug output was removed. No production auth code changed. |
| Additional full-app worker leak | A temporary async-hooks timer trace found six surviving 86400000 ms query GC timers in `firstRunChoice.test.tsx`. Its intermediate renders cleared the cache inside the same `act` that unmounted the component. Passive observer cleanup then scheduled timers for queries already removed from the cache. The correction moves cache clearing after awaited unmount cleanup. No assertions or app code change. |
| Parallel invite accept | The existing full-file repetitions include the simultaneous same-token requests and assert statuses `[200, 410]`, `TOKEN_USED`, and one membership row. No invite race was reproduced. The test and production code were left unchanged rather than guessing at a fix. |
| Slow signup replacement | This file performs real cost-12 bcrypt hashing and comparisons across multi-request security scenarios. A local timing probe measured a hash plus comparison between 745 and 1423 ms under concurrent test load. The inherited explicit 30-second budgets were retained and explained in a comment. Assertions, real password checks and production transaction deadlines are unchanged. The reported timeout was not reproduced, so these budgets are a contention allowance, not proof of an eliminated race or a verified original timeout cause. |

The initial complete app run passed its assertions but reported a worker being force exited. It was treated as a diagnostic run, not clean teardown evidence. All auth-screen sections together subsequently passed and exited. Built-in full-suite open-handle detection passed assertions but hung without identifying a handle. A temporary per-suite native timer trace then located the first-run suite leak described above.

The first full app attempt after both corrections overlapped the final targeted repetitions. It failed with `Exceeded timeout of 15000 ms for a test` in cover's six-mutation invalidation case and onboarding's Login-button case. The subsequent cover cases reported `Can't access .root on unmounted test renderer`, following the timed-out overlapping act. A shell command during this run also stalled for about 27 seconds. This is evidence of a host pause and concurrent test load, not proof of a specific application defect. No assertions or timeouts in those files were changed. That failed attempt is retained in the results below; final full runs were then isolated from other test processes.

The third scheduled isolated app run produced no summary before a clock jump from the evening of December 18 to just after midnight December 19. The bounded runner's wall-time deadline stopped it. That interruption is not counted as a test pass or as evidence of a Jest leak. Only that interrupted run was repeated; the final table uses the two completed isolated runs and the completed replacement run.

## Requirements covered

FR-SYS-05 and PRD 12.5 for the shared authenticated rate limit; existing Team UI and test-evidence requirements, including N-15 and N-17. No new feature scope.

## Case-to-test table

| Case | Test or verification |
|---|---|
| Two-line pending invite pill centers against text | `app/test/teamTab.test.tsx`: vertically centers the pending invite role pill |
| Existing team switcher trailing badges | `app/test/teamSwitcher.test.tsx` |
| `/me` counter boundary and Retry-After | `server/test/teams.test.ts`: 600/min, 601st returns 429 |
| `/me` Redis limiter outage | `server/test/teams.test.ts`: fails open when Redis is unavailable |
| Authentication unchanged | Existing unauthenticated `/me` test and full server auth suites; middleware-chain source review |
| `/me` 429 routing | Source trace described above; no device injection performed |
| Smoke teardown | `app/test/smoke.test.tsx` with `--detectOpenHandles` |
| Auth-screen teardown | Individual sections, repeated HomeScreen runs and complete `authScreens.test.tsx` with `--detectOpenHandles` |
| First-run suite teardown | Repeated `app/test/firstRunChoice.test.tsx` runs before and after the unmount/clear ordering correction |
| Same invite accepted concurrently | `server/test/invite-accept.test.ts`: serializes two parallel accepts of the same token |
| Unverified signup replacement and concurrency | `server/test/signup-unverified-replacement.test.ts` |

## How Angel can verify manually

1. Open Team with pending Staff and Manager invites. Check pills against the two-line email/expiry block, then check roster badges and Switch team rows.
2. On the local test API, fill a test user's shared user limiter, request `/api/v1/me`, and check `429 RATE_LIMITED` plus `Retry-After`. Avoid doing this against a deployed API.
3. On an Android development build, simulate `/me` returning 429 after sign-in and cold start. Check that loading ends, Retry is available, and successful retry restores normal routing.

## Deviations and choices

- Retained correct inherited work and made no change to `invites.tsx` or `YourInvitesScreen.prompt.md`.
- Used suite-local gcTime Infinity because cache cleanup is explicit; production caching is unchanged.
- Kept real bcrypt work and the inherited per-case deadlines. Did not lower bcrypt cost or mock password security.
- Did not refactor whole-suite parallel isolation or change invite production logic without a reproduced failure.
- Used a temporary bounded Jest runner to distinguish passing assertions from natural exit. It stops only its own spawned process after a completed test summary if that process stays alive. Hung baseline runs were stopped, not counted as clean passes.
- After the contention failure, ran final complete app suites sequentially without other test processes. Did not retry silently or alter the unrelated cover/onboarding assertions.
- Sandbox denied esbuild config access and Git index writes. Tests and the explicitly scoped commits were retried with escalation. No service, system setting, dependency, migration or deployment was changed.
- The root `check` wrapper was not used because it invokes default test parallelism. Its typecheck and lint constituents were run separately, and full suites use the requested worker settings.
- Android visual verification and 429 injection were not run on a device in this environment.

## Questions and risks

Parallel server-file safety and the original invite/signup flakes remain unproven. Passing repetitions do not establish that arbitrary CPU load or worker counts are safe. No production race was reproduced in the reviewed invite path.

One bounded parallel diagnostic ran `auth-signup.test.ts`, `signup-unverified-replacement.test.ts`, and `invite-accept.test.ts` with `--maxWorkers=3 --minWorkers=3`. It passed; this does not prove the entire server suite safe with unrestricted parallel files. Baseline server repetitions used the inherited working tree, including its expanded signup deadlines; they were not runs of main's original deadlines.

The initial sandbox failures were:

```text
X [ERROR] Cannot read directory "../../..": Access is denied.
X [ERROR] Could not resolve "C:\\Users\\AngelMadueme\\Desktop\\Rota-mobile-app\\server\\vitest.config.ts"
fatal: Unable to create 'C:/Users/AngelMadueme/Desktop/Rota-mobile-app/.git/index.lock': Permission denied
```

## Commands run and results

The verification tables below are generated from captured command output.

Environment: Windows, native local PostgreSQL and WSL2 Redis, guarded by the existing local-only test setup. Runs were performed December 18 and 19, 2026 (Africa/Lagos). Main baseline counts are those supplied by the owner; main was not checked out or modified.

Commands: `npm.cmd --prefix server test -- --fileParallelism=false`; `npm.cmd --prefix app test -- --maxWorkers=2`. Targeted app exit checks use the same installed Jest executable directly from the app directory, with `--runInBand --detectOpenHandles`, under a bounded runner.

### Full server suites

| Run | Passed files or suites | Passed tests | Seconds | Exit |
|---|---|---|---|---|
| 1 | 44 | 665 | 382.12 | Natural, code 0 |
| 2 | 44 | 665 | 368.43 | Natural, code 0 |
| 3 | 44 | 665 | 382.44 | Natural, code 0 |

### Final full app suites

| Run | Passed files or suites | Passed tests | Seconds | Exit |
|---|---|---|---|---|
| 1 | 32 | 619 | 213.449 | Natural, code 0 |
| 2 | 32 | 619 | 223.037 | Natural, code 0 |
| 3 | 32 | 619 | 204.05 | Natural, code 0 |

### Earlier complete app diagnostic runs

| Run | Passed files or suites | Passed tests | Seconds | Exit |
|---|---|---|---|---|
| 1 | 32 | 619 | 220.857 | See teardown diagnosis above; worker warning |
| 2 | 32 | 619 | 430.236 | See teardown diagnosis above |
| 3 | 32 | 619 | 390.864 | See teardown diagnosis above; worker warning |

The overlapping-load full app attempt failed and was not counted among the final verification runs:

```text
Test Suites: 2 failed, 30 passed, 32 total
Tests:       4 failed, 615 passed, 619 total
Snapshots:   0 total
Time:        259.034 s, estimated 402 s
Ran all test suites.
```

### Server files before review

| Run | Passed files or suites | Passed tests | Seconds | Exit |
|---|---|---|---|---|
| 1 | 2 | 23 | 47.89 | Natural, code 0 |
| 2 | 2 | 23 | 48.16 | Natural, code 0 |
| 3 | 2 | 23 | 47.18 | Natural, code 0 |
| 4 | 2 | 23 | 40.64 | Natural, code 0 |
| 5 | 2 | 23 | 39.01 | Natural, code 0 |

### Server files after review

| Run | Passed files or suites | Passed tests | Seconds | Exit |
|---|---|---|---|---|
| 1 | 2 | 23 | 47.10 | Natural, code 0 |
| 2 | 2 | 23 | 46.25 | Natural, code 0 |
| 3 | 2 | 23 | 46.24 | Natural, code 0 |
| 4 | 2 | 23 | 48.26 | Natural, code 0 |
| 5 | 2 | 23 | 45.96 | Natural, code 0 |

Each server repetition ran the whole invite-accept and signup-unverified-replacement files, including their concurrency cases.

### HomeScreen before correction

| Run | Passed files or suites | Passed tests | Seconds | Exit |
|---|---|---|---|---|
| 1 | 1 | 3 | 70.872 | Hung after assertions; stopped |
| 2 | 1 | 3 | 51.22 | Hung after assertions; stopped |
| 3 | 1 | 3 | 39.07 | Hung after assertions; stopped |
| 4 | 1 | 3 | 42.051 | Hung after assertions; stopped |
| 5 | 1 | 3 | 46.105 | Hung after assertions; stopped |

### HomeScreen after correction

| Run | Passed files or suites | Passed tests | Seconds | Exit |
|---|---|---|---|---|
| 1 | 1 | 3 | 52.121 | Natural, code 0 observed by runner |
| 2 | 1 | 3 | 43.155 | Natural, code 0 observed by runner |
| 3 | 1 | 3 | 45.519 | Natural, code 0 observed by runner |
| 4 | 1 | 3 | 43.532 | Natural, code 0 observed by runner |
| 5 | 1 | 3 | 42.973 | Natural, code 0 observed by runner |

HomeScreen selection deliberately excludes the other auth tests with `-t`; those are exercised in the complete app suites. The first baseline row includes temporary timer-stack instrumentation.

### First-run suite before correction

| Run | Passed files or suites | Passed tests | Seconds | Exit |
|---|---|---|---|---|
| 1 | 1 | 10 | 53.257 | Hung after assertions; stopped |
| 2 | 1 | 10 | 49.207 | Hung after assertions; stopped |
| 3 | 1 | 10 | 49.522 | Hung after assertions; stopped |
| 4 | 1 | 10 | 51.925 | Hung after assertions; stopped |
| 5 | 1 | 10 | 50.038 | Hung after assertions; stopped |

### First-run suite after correction

| Run | Passed files or suites | Passed tests | Seconds | Exit |
|---|---|---|---|---|
| 1 | 1 | 10 | 62.3 | Natural, code 0 |
| 2 | 1 | 10 | 53.645 | Natural, code 0 |
| 3 | 1 | 10 | 53.366 | Natural, code 0 |
| 4 | 1 | 10 | 79.988 | Natural, code 0 |
| 5 | 1 | 10 | 51.467 | Natural, code 0 |

### Inherited smoke correction reviewed

| Run | Passed files or suites | Passed tests | Seconds | Exit |
|---|---|---|---|---|
| 1 | 1 | 1 | 68.629 | Natural, code 0 observed by runner |
| 2 | 1 | 1 | 54.638 | Natural, code 0 observed by runner |
| 3 | 1 | 1 | 46.406 | Natural, code 0 observed by runner |
| 4 | 1 | 1 | 66.769 | Natural, code 0 observed by runner |
| 5 | 1 | 1 | 54.972 | Natural, code 0 observed by runner |

`npm.cmd --prefix server run typecheck`, `npm.cmd --prefix server run lint`, `npm.cmd --prefix app run typecheck`, and `npm.cmd --prefix app run lint` passed with exit code 0. App checks were rerun after the final test edits. `git diff --check` passed.

## Changed files

Source changes from main, excluding the owner's learning log:

| File | Added lines | Removed lines |
|---|---|---|
| app/src/app/home/team.tsx | 2 | 0 |
| app/src/components/containment/ListItem.tsx | 9 | 3 |
| app/test/authScreens.test.tsx | 23 | 0 |
| app/test/firstRunChoice.test.tsx | 6 | 4 |
| app/test/smoke.test.tsx | 5 | 0 |
| app/test/teamTab.test.tsx | 41 | 0 |
| docs/API-CONTRACT.md | 3 | 1 |
| docs/design-system/components/containment/ListItem.prompt.md | 1 | 1 |
| server/src/routes/me.ts | 2 | 2 |
| server/test/signup-unverified-replacement.test.ts | 10 | 7 |
| server/test/teams.test.ts | 41 | 1 |

This report is the additional evidence document. Raw diagnostic logs remain local and gitignored. Temporary tracing and runner scripts were removed before delivery.
