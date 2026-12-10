# 0053: Swap Consent

Status: accepted
Date: 2026-12-10

## Problem

A manager can assign a swapped shift to someone who never agreed. Angel approved target consent before approval.

## Options considered

1. Add a terminal decline status. Rejected: REJECTED already backs the Declined chip.
2. Keep four statuses and add nullable targetAcceptedAt (chosen).

## Choice

This amends 0048 and 0052. Their earlier endpoint and button rules are historical. The current API has seven swap endpoints: request, list, accept, decline, approve, reject and cancel. It extends 0047 and 0050 to nine event types. Decision 0049's cleanup still cancels all PENDING swaps, accepted or not.

Only the target may Accept or Decline in any role. Other team members receive 403 FORBIDDEN (signed in but not allowed); non-members and cross-team ids receive 404 NOT_FOUND (does not exist or you cannot see it). Requester-cancel visibility stays unchanged.

First Accept keeps PENDING, sets targetAcceptedAt using the injected clock, increments version and writes one SWAP_ACCEPTED event atomically. Repeat Accept on accepted PENDING returns success without a write or event. Resolved swaps return 409 ALREADY_RESOLVED (already decided). First Accept re-checks overlap; Approve checks it again.

Decline before acceptance sets REJECTED, resolvedAt and resolvedByUserId, writes SWAP_DECLINED and leaves the shift unchanged. Decline after acceptance returns 409 ALREADY_RESOLVED (already decided); ask the requester to cancel. Manager Reject and requester Cancel remain allowed while PENDING before and after acceptance. Approve before acceptance returns 409 SWAP_NOT_ACCEPTED (the target has not accepted yet).

Preserve lock order: shift rows FOR UPDATE, target advisory lock when needed, then swap row and conditional version update. Shift time/assignee edits, deletion and member removal cancel accepted PENDING requests too. Title/note-only edits keep acceptance.

Migration 20261210120000_swap_consent adds only nullable target_accepted_at timestamp(3) to both shards. Existing rows remain null. No global migration, enum or index change. The agent runs it locally only. API targetAcceptedAt is ISO UTC or null.

New events reuse SwapActivityPayload with target actor and email snapshots. App sentences are `"<target> accepted the swap request for <title>."` and `"<target> declined the swap request for <title>."` Existing Activity time/roster helpers apply.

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


## Consequences

Approval fixtures must accept first. Replace the old button expectations while keeping overlap, permissions, isolation, rollback and races. No push, dependency, cache, cursor or index changes. PRD version becomes 1.20 without expanding its audit statement.

## Coverage

| Required case | Exact test name | File |
|---|---|---|
| Target roles, acceptance, idempotency, approval gate, snapshots | lets only the %s target accept once with one snapshot event and no shift move | server/test/swap-consent.test.ts |
| Target decline, history and terminal responses | lets the %s target decline into REJECTED history without moving the shift | server/test/swap-consent.test.ts |
| Sign-in, permissions, isolation and rate limits | %s enforces target-only 403, team isolation 404, sign-in and rate limits | server/test/swap-consent.test.ts |
| Both overlap checks, retry and decline after acceptance | rechecks overlap on first Accept and Approve but not on an idempotent retry | server/test/swap-consent.test.ts |
| Manager rejection and requester cancellation | %s stays allowed before and after acceptance | server/test/swap-consent.test.ts |
| Event failure rollback | %s rolls back consent, version and event on snapshot failure | server/test/swap-consent.test.ts |
| Accept races with each action and shift writes | serializes Accept against %s with consistent state and exactly one event per transition | server/test/swap-consent.test.ts |
| Decline races with each resolution and shift writes | serializes Decline against %s without moving the shift or duplicating resolution | server/test/swap-consent.test.ts |
| Additive migration and precision | applies the additive migration to existing rows and preserves millisecond precision | server/test/swap-consent.test.ts |
| Title edits preserve acceptance; time edits cancel | keeps consent on title-only edits and cancels accepted pending swaps on time changes | server/test/swap-consent.test.ts |
| Strict inputs | %s rejects unknown body and query fields without a write | server/test/swap-consent.test.ts |
| Accepted button matrix | shows only the allowed actions for %s as %s | app/test/swapCardActions.test.tsx |
| Unaccepted button matrix | shows unaccepted consent actions for %s as %s | app/test/swapCardActions.test.tsx |
| Large text and no ticks | stacks Accept first at font scale %s without truncation or ticks | app/test/swapCardActions.test.tsx |
| Actual wrapping and consent callbacks | stacks Accept first when its label wraps and calls only consent callbacks | app/test/swapCardActions.test.tsx |
| Waiting, accepted and declined-by text | shows waiting, accepted and declined-by email copy with removed-person fallback | app/test/swapCardActions.test.tsx |
| Calls, duplicate-tap guard and invalidation | sends target %s once and invalidates swaps and activity | app/test/swapsScreen.test.tsx |
| New Activity sentences and avatars | renders %s; uses the target avatar and roster fallback for %s | app/test/activityText.test.ts |
| Safe consent errors | maps missing acceptance and blocked target decline without raw codes | app/test/swapErrors.test.ts |

In the test names, HTTP 403 means signed in but not allowed; 404 means the resource does not exist or is hidden; 409 means the current state conflicts with the request.

Parameter cases cover all specified roles and each named action. Existing approval, overlap, membership, cleanup, cache and isolation tests remain, with consent added to approval fixtures.

## Applying the migration to Neon (Angel only)

The agent ran no production command. Use a fresh PowerShell window at the repo root, with these commits available for deployment. Put the existing Neon configuration in an ignored server/.env.neon file. It needs DATABASE_URL, DIRECT_URL, SHARD_0_URL, SHARD_0_DIRECT_URL, SHARD_1_URL and SHARD_1_DIRECT_URL. Keep direct URLs on direct endpoints. Do not paste credentials into chat.

```powershell
$env:ENV_FILE = '.env.neon'
npm.cmd --prefix server run db:migrate:all
```

The runner prints Global, Shard 0 and Shard 1 hosts/database names without credentials. Verify the three intended distinct Neon targets, then type yes. Do not pass --yes. Expect 20261210120000_swap_consent on both shards and no new global migration. Deploy the server with regenerated Prisma clients before releasing the app. Existing PENDING requests then need target acceptance.

## Verification

All test runs finished or were stopped before another test run began. No production command ran.

| Command | Observed result |
|---|---|
| npm.cmd --prefix server run db:generate:all | Exit 0; generated clients remain ignored |
| npm.cmd --prefix server run db:seed:activity -- migrate-local | Exit 0 through the existing local-host guard; both local shards migrated |
| npm.cmd --prefix server test -- --fileParallelism=false | Final: 639 passed in 41 files; exit 0; 356.45 seconds |
| npm.cmd --prefix server run typecheck | Exit 0 |
| npm.cmd --prefix server run lint | Exit 0, no warnings |
| npm.cmd --prefix app test -- --maxWorkers=2 | Final elevated run: 539 passed in 30 suites; exit 0; 448.442 seconds |
| npm.cmd --prefix app run typecheck | Exit 0 after the final fixture assertion |
| npm.cmd --prefix app run lint | Exit 0, no warnings after the final fixture assertion |

The passing app run printed the known worker-teardown warning: "A worker process has failed to exit gracefully and has been force exited." Jest finished with exit 0. No timeout, worker-count, test-selection or assertion setting was loosened. The agent did not run the new flow on a phone.

Code commits: 3bb3f19 (server) and 66d584c (app). Initial docs sync: 375f793. Documentation stays in separate commits.

### Failed and cancelled attempts

- A docs orchestration script had SyntaxError: Unexpected identifier 'PENDING' before any write. A later write to the protected backend rule returned EPERM; the approved elevated retry completed only the authorized error-list sync.
- Read-only searches used several absent setup/config/test paths. Correct paths were found from the file inventory.
- The first local migration command stopped during tsx startup with uv_os_get_passwd returned ENOMEM (not enough memory), before database access. The existing local-host-guarded elevated retry succeeded.
- The first sandboxed server test attempt could not load vitest.config.ts: Cannot read directory "../../..": Access is denied. No tests ran.
- The next focused server run had 182 passes and one failure. Its exact swap-response expectation lacked targetAcceptedAt: null. The expectation was extended without removing prior assertions.
- An initial server lint run had seven unused-import warnings in the new fixture harness. Those imports were removed. Final server lint had no warnings.
- The first full server run had 633 passes and six failures in four older suites. Five failures said Test timed out in 15000ms. The invite race returned [201, 500] instead of [201, 409]. Here 201 means created, 500 means the server failed, and 409 means a seat-limit conflict. No code or test limits in those suites changed. All 50 tests in the four suites passed on diagnostic recheck; the full rerun passed all 639 tests.
- A read-only Windows resource query returned Access denied (HRESULT 0x80041003). Its stalled counter query was cancelled. No system settings changed.
- The first full sandboxed app attempt produced 530 passes and nine failures across 30 suites. An existing Swaps screen test exceeded 15000 ms, followed by overlapping act() calls and Can't access .root on unmounted test renderer. Its stalled process was stopped.
- The second sandboxed full app attempt timed out in the first unchanged Schedule navigation case and cascaded into renderer errors. It was stopped without a final test summary. Neither attempt changed the worker limit, timeouts or test coverage.

### Implementation details where the task was silent

- Accept and Decline wait for server confirmation, matching the existing resolution mutations. Only request creation stays optimistic.
- Accept is filled and Decline outlined/destructive, reusing the existing main/secondary action styles. Waiting/accepted text appears on every PENDING card. Existing PENDING badge styling stays.
- New toast/fallback copy uses the existing short style: Swap accepted.; Could not accept swap. Try again.; and a plain missing-acceptance message. No raw error code is shown.
- Both new routes reject unknown body/query fields with a strict empty Zod schema. They require no request body.
- Response transactions take the target advisory lock for both Accept and Decline when the shift exists. No earlier lock tier is acquired after a later tier.
- The new app mutations invalidate swaps and activity. They do not invalidate the unchanged shift data. Other devices use the existing focus refresh and pull-to-refresh; no polling was added.

## Files changed

Line counts describe the final files, not the size of each diff. The learning log is excluded and untouched.

| File | Lines |
|---|---|
| .agents/rules/backend-architecture.md | 187 |
| AGENTS.md | 743 |
| app/src/app/swaps.tsx | 503 |
| app/src/components/rota/scheduling/SwapCard.tsx | 302 |
| app/src/lib/activityText.ts | 87 |
| app/src/lib/swapErrors.ts | 173 |
| app/src/lib/swaps.ts | 333 |
| app/test/activityText.test.ts | 78 |
| app/test/swapCardActions.test.tsx | 178 |
| app/test/swapErrors.test.ts | 141 |
| app/test/swapsScreen.test.tsx | 1395 |
| docs/API-CONTRACT.md | 1385 |
| docs/PRD.md | 1288 |
| docs/decisions/0048-swaps-rules-locks-auto-cancel-and-events.md | 47 |
| docs/decisions/0052-owner-tab-order-and-polish.md | 40 |
| docs/decisions/0053-swap-consent.md | 171 |
| docs/design-system/components/rota/people/SwapRequestCard.prompt.md | 30 |
| docs/design-system/components/rota/scheduling/ActivityScreen.prompt.md | 41 |
| docs/design-system/components/rota/scheduling/SwapsScreen.prompt.md | 39 |
| docs/design-system/guidelines/coverage.md | 113 |
| docs/design-system/readme.md | 130 |
| docs/design-system/ui_kits/rota-android/README.md | 22 |
| server/prisma/shard/migrations/20261210120000_swap_consent/migration.sql | 2 |
| server/prisma/shard/schema.prisma | 64 |
| server/src/modules/activity/activity.types.ts | 90 |
| server/src/modules/swaps/swaps.repository.ts | 650 |
| server/src/modules/swaps/swaps.routes.ts | 148 |
| server/src/modules/swaps/swaps.schema.ts | 37 |
| server/src/modules/swaps/swaps.service.ts | 362 |
| server/test/activity.test.ts | 246 |
| server/test/permission-matrix.test.ts | 1337 |
| server/test/phase23-removal-roster-cache.test.ts | 1038 |
| server/test/route-validation.test.ts | 186 |
| server/test/swap-consent.test.ts | 400 |
| server/test/swaps.test.ts | 1269 |
