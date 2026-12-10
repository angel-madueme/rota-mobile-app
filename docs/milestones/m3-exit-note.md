# Milestone 3 Exit Note: Shifts, Swaps, and Activity Feed

Date: 2026-12-10

Status: Closed

## Done

- **Phase 19:** Shifts CRUD API, team/shard scope, overlap and duration checks, atomic activity snapshots, versioned calendar cache, and per-user limits on authenticated team/invite routes. Added shard tables for swaps and activity (decisions [0046](../decisions/0046-m3-plan.md) and [0047](../decisions/0047-shifts-rules-activity-events-and-calendar-cache.md)).
- **Phase 20:** Online Schedule, Monday-first day strip, My shifts filter, team-zone times, and shift detail/create/edit/delete flows. Schedule became the signed-in entry tab.
- **Phase 21:** Swap request/list/approve/reject/cancel API, version checks, approval-time overlap checks, consistent lock order, and automatic cancellation on shift time/assignee changes or deletion ([0048](../decisions/0048-swaps-rules-locks-auto-cancel-and-events.md)).
- **Phase 22:** Request swap sheet, status filters, direct swap actions, optimistic updates with rollback, and plain error messages.
- **Phase 23:** Immediate membership revocation and seat release, retry-safe future-shift unassignment and pending-swap cancellation, preserved history, and versioned roster cache ([0049](../decisions/0049-member-removal-cleanup-and-roster-cache.md)).
- **Phase 24:** All-role team activity API with signed keyset cursors, stable timestamp/id order, stored email snapshots, and a local 10,000-event team seed plus 5,000 other-team events. Recorded before/after EXPLAIN plans and added the composite feed index. Confirmed millisecond cursor precision and secret-rotation reset behavior ([0050](../decisions/0050-activity-feed-pagination-and-index.md)).
- **Phase 25:** FlashList Activity tab, refresh and paging recovery, query invalidation and removal cleanup, release-build readiness, and polish. Added between-row dividers, Schedule/Team/Activity/Settings order, and at most two responsive swap actions ([0051](../decisions/0051-activity-flash-list.md), [0052](../decisions/0052-owner-tab-order-and-polish.md)). The design-system Markdown now reflects the shipped app.
- **Checks:** Recorded passing baselines are server **609 tests in 40 files** and app **519 tests in 30 suites**, with typecheck and lint passing in the phase checks. Runtime checks were not rerun for this docs-only closeout.
- **Phone:** Angel confirmed that the Milestone 3 checklist passed on a real Android phone using the preview APK.
- **Production migrations:** Angel confirmed both Milestone 3 migrations are applied to all Neon shards: `20261205152500_m3_swap_requests_activity_events_and_shift_check` and `20261208180000_activity_feed_index`. No production command was run for this closeout.

## Deferred to Later Milestones

- **Milestone 4:** Persist upcoming shifts for offline viewing and move member-removal cleanup to BullMQ. In-process cleanup cannot recover automatically from a crash between databases; an Owner retry can finish it today ([0046](../decisions/0046-m3-plan.md), [0049](../decisions/0049-member-removal-cleanup-and-roster-cache.md)). Notification deep links also need a shift-detail endpoint and an explicit PRD/API update ([0047](../decisions/0047-shifts-rules-activity-events-and-calendar-cache.md)).
- **Milestone 6:** First-page feed caching, five-second read-your-own-writes tracking and read-replica routing ([0046](../decisions/0046-m3-plan.md), [0050](../decisions/0050-activity-feed-pagination-and-index.md)). The Activity app has no persisted offline feed.
- **Later coordinated work:** Copy invite link remains a separate server/app phase. The per-user rate-limit review of `server/src/routes/me.ts` remains tracked in [0046](../decisions/0046-m3-plan.md). Unchanged earlier deferrals remain in the [Milestone 2 exit note](m2-exit-note.md).

## Still Open

Nothing open within Milestone 3. Deferred work is listed above.

## Known issues

- Server tests need `--fileParallelism=false`; the default parallel run can fail with database connection errors.
- `authScreens.test.tsx` and `smoke.test.tsx` can leave Jest hanging after all tests pass. Jest can also report a worker teardown warning. These are recorded test-runner issues, not failed assertions.
