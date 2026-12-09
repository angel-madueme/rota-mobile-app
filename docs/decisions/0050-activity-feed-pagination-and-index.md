# 0050: Activity Feed Keyset Pagination, Visibility, Local Seed, and Index Proof

Status: accepted
Date: 2026-12-08

## Problem

Phase 24 delivers FR-FEED-01 to FR-FEED-03 and extends FR-PERM-01, FR-PERM-02, FR-SEC-03 and FR-SYS-05 coverage to the feed. Base main commit: adccaa376f7a2c4fdafcc7d90d7f239d39b90b1a, "Merge Phase 23: member removal cleanup and roster cache".

Activity events already exist on both shards. Before this phase they have only activity_events_pkey, so a team feed must scan unrelated rows and sort. New events arriving between requests must not shift subsequent pages.

## Options considered

1. Offset pagination. Rejected because newly inserted rows shift page boundaries, causing repeats or gaps.
2. Team-scoped keyset pagination on created_at and id (chosen). The timestamp orders events and id breaks timestamp ties.
3. Staff-only filtering. Not added: PRD FR-FEED-01 defines a team-only query and FR-PERM-01 permits every member to view the feed. The existing design-system rule section 9 explicitly says, "Every role sees the same feed, because the feed is scoped by team, not by role."
4. Feed caching in this phase. Deferred: accepted decision 0046 keeps first-page feed caching, read routing and read-your-own-writes in M6.

## Choice

### Route, position and response

GET /api/v1/teams/:teamId/activity follows requireAuthChain (authentication and the existing 600 requests/minute per-user limit), path validation, requireTeamContext, strict query validation, service, and repository. The membership lookup uses the primary global database before any events query. The repository requires TeamScope and uses only the team's stored shardIndex and verified teamId.

All roles receive the same team events. There is no Staff filter and no extra Staff index. The query reads the shard primary in M3, with no feed cache. Default limit is 20 and maximum is 50, as required by FR-FEED-01. Invalid limits, repeated query parameters, unknown query fields, invalid cursors and altered cursors return 400 VALIDATION_ERROR (the request was invalid).

The existing success envelope contains data with items and nextCursor. Each item contains only id, type, occurredAt (the stored createdAt as ISO UTC) and the stored JSON payload. All seven existing event types are unchanged. No user lookup, name resolution or payload rewriting occurs. Removed members retain their stored email snapshots. Empty and final pages have nextCursor null.

The cursor format is base64url of canonical JSON with exactly t (millisecond ISO UTC timestamp) and i (id), followed by a dot and a base64url HMAC-SHA256 signature. The signature uses the existing JWT_ACCESS_SECRET with the explicit domain prefix rota.activity.cursor.v1 plus a null byte. No new environment variable is introduced. It contains no team id or event payload. The signature detects alteration; it grants no access. An intact cursor can be reused on another team's URL as a position within that team's feed. Secret rotation invalidates previous cursors, which return the same safe validation error.

The server validates canonical encoding, signature, strict position shape, real timestamp and id before using the cursor. It fetches limit + 1 rows, returns limit, and encodes the last returned row only when the extra row exists. No OFFSET is used.

The timestamp parameter is UTC ISO text cast explicitly to timestamp(3). Passing a JavaScript Date directly through that cast shifted the comparison under the local PostgreSQL session time zone during the first focused test run. Binding UTC text avoids that conversion. Timestamp-tie tests cover the Prisma insert/raw-query boundary. Id order follows the database collation; test fixtures use unambiguous tied ids.

activity_events.created_at is timestamp(3) without time zone (milliseconds), declared in server/prisma/shard/schema.prisma:59 and server/prisma/shard/migrations/20261205152500_m3_swap_requests_activity_events_and_shift_check/migration.sql:31; normal server event writes supply the injected clock value explicitly, while CURRENT_TIMESTAMP is only the fallback when omitted, so JavaScript Date, the three-digit UTC ISO cursor and the timestamp(3) query preserve the full stored precision.

After the signing secret changes, an already issued cursor returns 400 VALIDATION_ERROR (the request was invalid); the app must discard that cursor and start again from page one without a cursor.

These cursor encoding, response field names, validation details and secret-rotation behavior fill gaps in the PRD under the Phase 24 task defaults. Page size, order, all-role visibility and M6 cache timing are already settled by the documents.

### Index and migration

New shard migration: 20261208180000_activity_feed_index.

It creates one B-tree index named activity_events_team_id_created_at_id_idx on (team_id, created_at DESC, id DESC). The Prisma shard schema declares the same index. No applied migration was edited. The existing shifts schema test now checks both the original primary key and the new composite definition on both shards, retaining all prior shift and swap assertions.

### Local seed and repeatable commands

The commands below are run from the repository root in PowerShell. Each command must finish before the next.

1. npm.cmd --prefix server run db:seed:activity -- setup
2. npm.cmd --prefix server run db:seed
3. npm.cmd --prefix server run db:seed:activity -- before
4. npm.cmd --prefix server run db:seed:activity -- index
5. npm.cmd --prefix server run db:seed:activity -- after
6. npm.cmd --prefix server run db:seed:activity -- teardown

The actual seed run used npm.cmd --prefix server run db:seed:activity -- seed, which invokes the same seed action as db:seed.

Setup creates only rota_phase24_global, rota_phase24_shard_0 and rota_phase24_shard_1. It deploys the existing migrations through Phase 23 from a temporary copy without the new index migration. Index uses the existing db:migrate:all runner on those fixed local databases, including both shards. Teardown drops only those three fixed names. The seed may be rerun within this throwaway set; it resets its fixture tables and uses a fixed byte source for nanoid ids, a fixed anchor, and fixed payloads.

Every configured database URL is checked before opening an admin connection. Only PostgreSQL URLs on localhost or 127.0.0.1 are accepted. Hosts containing neon.tech and query parameters that could override the connection host are rejected. The database-name allowlist prevents targeting normal project databases. No seed action is part of the default test run. The separate migrate-local action validates every configured database host, then invokes db:migrate:all on the existing local database set for integration tests.

Actual additive migration test commands:

- npm.cmd --prefix server run db:seed:activity -- index
- npm.cmd --prefix server run db:seed:activity -- migrate-local

Both succeeded locally. No production or Neon command was run.

Seed output:

    Seeded team 0: 10000 events on shard 0
    Seeded team 1: 1000 events on shard 0
    Seeded team 2: 1000 events on shard 0
    Seeded team 3: 1000 events on shard 0
    Seeded team 4: 1000 events on shard 1
    Seeded team 5: 1000 events on shard 1
    Seeded 15000 events, 600 shifts, 600 swaps, 18 members over 90 days; ANALYZE completed.

All seven event types have stored shift or swap payloads and email snapshots. Events occur in timestamp bursts across 90 days. Shift durations are eight hours, within shifts_duration_check. Each team routes by its stored shardIndex. Shard 0 contains 13000 events, so its measured team filter excludes 3000 unrelated rows. Shard 1 contains the remaining 2000.

### Measured results

Environment: native local PostgreSQL 18 on Windows. One warm-up of each exact query, then one recorded EXPLAIN (ANALYZE, BUFFERS), with default planner settings. ANALYZE runs after seeding and before each measurement phase. The runner imports buildActivityQuery from the actual repository. It obtains the deep cursor by walking 180 pages of 50 returned rows, reaching row 9000 without OFFSET.

| Index state | Page | Plan nodes | Rows examined | Rows fetched | Shared buffers | Execution time |
|---|---|---|---|---|---|---|
| Before | First | Limit, Sort, Seq Scan | 13000; 10000 pass filter | 21 | 667 hits | 6.788 ms |
| Before | Deep | Limit, Sort, Seq Scan | 13000; 1000 pass filter | 21 | 667 hits | 40.421 ms |
| After | First | Limit, Index Scan | 21 | 21 | 7 hits | 0.055 ms |
| After | Deep | Limit, Index Scan | 21 | 21 | 5 hits | 0.050 ms |

The 21st row only determines whether another page exists; the API returns 20. After the index, neither plan contains Seq Scan or Sort. PostgreSQL can seek directly to the team and cursor position in feed order, then stop after 21 rows. First and deep pages cost about the same in this local sample. These are measured warm local plans, not production latency promises.

### Raw EXPLAIN plan lines

Before, first page:

```text
Limit  (cost=1099.12..1099.17 rows=21 width=314) (actual time=6.747..6.751 rows=21.00 loops=1)
  Buffers: shared hit=667
  ->  Sort  (cost=1099.12..1124.12 rows=10000 width=314) (actual time=6.745..6.747 rows=21.00 loops=1)
        Sort Key: created_at DESC, id DESC
        Sort Method: top-N heapsort  Memory: 35kB
        Buffers: shared hit=667
        ->  Seq Scan on activity_events  (cost=0.00..829.50 rows=10000 width=314) (actual time=0.018..4.005 rows=10000.00 loops=1)
              Filter: (team_id = 'Qr6BwIjQDCznjE8trOaT4'::text)
              Rows Removed by Filter: 3000
              Buffers: shared hit=667
Planning Time: 0.100 ms
Execution Time: 6.788 ms
```

Before, deep page:

```text
Limit  (cost=1019.15..1019.20 rows=21 width=314) (actual time=40.378..40.387 rows=21.00 loops=1)
  Buffers: shared hit=667
  ->  Sort  (cost=1019.15..1021.67 rows=1007 width=314) (actual time=40.376..40.380 rows=21.00 loops=1)
        Sort Key: created_at DESC, id DESC
        Sort Method: top-N heapsort  Memory: 35kB
        Buffers: shared hit=667
        ->  Seq Scan on activity_events  (cost=0.00..992.00 rows=1007 width=314) (actual time=32.838..39.592 rows=1000.00 loops=1)
              Filter: ((team_id = 'Qr6BwIjQDCznjE8trOaT4'::text) AND (ROW(created_at, id) < ROW(('2026-09-18T12:18:09.076Z'::cstring)::timestamp(3) without time zone, 'FX3n6g3CZ36fBKP8bNUh8'::text)))
              Rows Removed by Filter: 12000
              Buffers: shared hit=667
Planning Time: 0.125 ms
Execution Time: 40.421 ms
```

After, first page:

```text
Limit  (cost=0.41..7.07 rows=21 width=314) (actual time=0.032..0.039 rows=21.00 loops=1)
  Buffers: shared hit=7
  ->  Index Scan using activity_events_team_id_created_at_id_idx on activity_events  (cost=0.41..3173.41 rows=10000 width=314) (actual time=0.031..0.036 rows=21.00 loops=1)
        Index Cond: (team_id = 'Qr6BwIjQDCznjE8trOaT4'::text)
        Index Searches: 1
        Buffers: shared hit=7
Planning Time: 0.111 ms
Execution Time: 0.055 ms
```

After, deep page:

```text
Limit  (cost=0.42..48.29 rows=21 width=314) (actual time=0.029..0.035 rows=21.00 loops=1)
  Buffers: shared hit=5
  ->  Index Scan using activity_events_team_id_created_at_id_idx on activity_events  (cost=0.42..2296.13 rows=1007 width=314) (actual time=0.028..0.033 rows=21.00 loops=1)
        Index Cond: ((team_id = 'Qr6BwIjQDCznjE8trOaT4'::text) AND (ROW(created_at, id) < ROW(('2026-09-18T12:18:09.076Z'::cstring)::timestamp(3) without time zone, 'FX3n6g3CZ36fBKP8bNUh8'::text)))
        Index Searches: 1
        Buffers: shared hit=5
Planning Time: 0.120 ms
Execution Time: 0.050 ms
```

## Consequences

The feed preserves snapshots and timestamp precision, scopes every page to a verified team, and has stable page boundaries when newer events arrive. The composite index adds write and storage cost in exchange for direct ordered reads. Cursor signing reuses the existing secret with domain separation; key rotation requires clients to restart pagination. No new dependency, event type, Staff filter, feed cache, replica routing or app work was added.

The new server/scripts directory receives its own TypeScript check through tsconfig.scripts.json without changing build output paths. Local seed guards have automated tests. The existing route validation audit includes the feed.

## Verification

All commands finished before another test run began. No existing test was removed, disabled or weakened. The shifts schema assertion was expanded to require the new index alongside its primary key and all prior constraints.

| Command | Observed result |
|---|---|
| npm.cmd --prefix server test -- --fileParallelism=false (baseline) | 569 passed in 38 files; 336.78 seconds |
| npm.cmd --prefix server test -- --fileParallelism=false test/activity.test.ts test/route-validation.test.ts (successful focused run) | 29 passed in 2 files; 5.81 seconds |
| npm.cmd --prefix server run typecheck | Exit 0, including the new scripts check |
| npm.cmd --prefix server run lint | Exit 0, no warnings |
| npm.cmd --prefix server test -- --fileParallelism=false (final) | 609 passed in 40 files; 254.26 seconds; no failures or skips |
| npm.cmd --prefix server run db:seed:activity -- setup / seed / before / index / after / migrate-local | Each action finished with exit 0 on local databases only |
| npm.cmd --prefix server run db:seed:activity -- teardown | Exit 0; removed only the three fixed throwaway databases |

### Coverage

All feed tests below are in server/test/activity.test.ts.

| Required case | Exact test name |
|---|---|
| First, middle, final pages and equal timestamps | walks first, middle and last pages with timestamp ties, no gaps and no duplicates |
| Insert between pages | keeps page two stable when a new event arrives after page one |
| Default and maximum limits, final cursor | uses default 20 and maximum 50 with the cursor from the last returned row |
| Above maximum and malformed limits | rejects invalid limit %j with VALIDATION_ERROR (table cases: 51, 0, -1, 1.5, abc, empty, 1e1, leading space, oversized integer) |
| Bad cursor and strict query shape | rejects malformed cursor or strict query %j |
| Tampered cursor | rejects altered position, altered signature and signed invalid position |
| Cursor from another team | uses another team cursor only as a position on the requested team and shard |
| Non-member and signed-out caller, no events query | rejects non-members and signed-out callers before any events query |
| Owner visibility | shows the same complete team feed to Owner on both shards |
| Manager visibility | shows the same complete team feed to Manager on both shards |
| Staff visibility | shows the same complete team feed to Staff on both shards |
| Removed people's snapshots, exact payload | returns only stored payload and email snapshots without user lookups |
| Empty feed | returns an empty feed and null next cursor |
| Rate limit, no events query | returns RATE_LIMITED before events access when the per-user bucket is full |
| Allowed error vocabulary and no leaked internals | All rejection cases assert the exact PRD code; returns INTERNAL without database error details |

The 12 new seed guard cases are in server/test/activity-seed-guard.test.ts. Existing route-validation.test.ts audits the feed's validation middleware. Existing shifts.test.ts checks the exact composite index on both shards. The existing permission-matrix, cross-team-isolation, shifts, swaps and member-removal suites also pass in the final run.

### Failed and cancelled attempts

- The first branch-creation attempt failed with "Unable to create .../.git/index.lock: Permission denied". The approved retry created feat/m3-activity-feed-api from main.
- Two sandbox test attempts failed during Esbuild startup with "Cannot read directory ../../..: Access is denied" and could not resolve vitest.config.ts. Neither executed tests. Approved retries ran against the local test guard.
- A stalled apply_patch call was cancelled before it wrote files. A subsequent file existence check confirmed no new cursor file. PowerShell writes completed the edits.
- The first executed focused run had 7 failures and 22 passes. The page walk timed out at 15000 ms because the Date-to-timestamp cursor comparison repeated pages. Other failures exposed the expected-order mismatch between JavaScript string comparison and PostgreSQL collation. UTC text parameters and unambiguous tied fixture ids fixed both causes.
- The next focused run failed fixture setup with "ReferenceError: eventPrefix is not defined", automatically leaving 28 feed cases unrun and passing only the route audit. A too-wide text replacement had changed a membership id line. That line was corrected. The following focused run passed all 29 tests.
- Two exploratory reads targeted absent server/scripts and server/src/lib/db-env.ts paths. The new scripts directory was created, and the existing config was read from server/src/config/db-env.ts.
- One optional Windows listener inventory returned exit 1 without a diagnostic. The PostgreSQL service inventory showed Running, and real database, Redis and health integration tests passed.

No test process was killed. The only cancelled operation was the stalled file-edit call. No system configuration or service setting was changed.
