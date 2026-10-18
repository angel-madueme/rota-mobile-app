---
name: cursor-feed
description: Use when building the activity feed API, its index, the 10,000-row seed, EXPLAIN ANALYZE evidence, page-1 caching, or the app's infinite scroll list in Rota.
---

# Skill: Cursor feed

| | |
|---|---|
| Rules to read first | `.agents/rules/database-and-sharding.md` (sections 3, 6, 8, 9), `.agents/rules/backend-architecture.md` (caching), `.agents/rules/mobile-app.md` (section 5), `.agents/rules/testing.md` |
| PRD | FR-FEED-01 to 04, FR-SYS-04 (feed page 1 cache), FR-SYS-09, IQ-01, brief items PG-01 to PG-06 |
| Related skills | `sharding-and-read-routing` (which client to read from) |
| Milestone | M3 (feed), M6 (cache and load test) |

## What you are building

`GET /api/v1/teams/:teamId/activity?limit=&cursor=` returns activity events, newest first, using **cursor pagination on `(created_at, id)`**. Data lives in the team's **shard** database. All team members can read it.

## Why a cursor and not offset (IQ-01)

Offset pagination counts rows from the top. If new events arrive between two page requests, every row shifts down and page 2 repeats rows from page 1. A cursor says "continue after this exact row", so new rows at the top cannot disturb it. Identical timestamps need a tie-breaker, which is why the cursor carries both `created_at` and `id`.

## Step 1: Table, in two migrations (so you can show before and after)

1. Migration A: create `activity_events` (`id`, `teamId`, `type`, `actorId`, `subjectId`, `payload`, `createdAt timestamp(3)`) **without** the feed index. (The shift and swap indexes can already exist.)
2. Seed (Step 5), then capture `EXPLAIN (ANALYZE, BUFFERS)` of the feed query. Save it.
3. Migration B: add the index `(team_id, created_at DESC, id DESC)`.
4. Capture `EXPLAIN (ANALYZE, BUFFERS)` again. Save both outputs in `docs/` with a two-line explanation (FR-FEED-02).

`created_at` is `timestamp(3)`: millisecond precision, stored in UTC. Use `@db.Timestamp(3)` in the Prisma schema and keep the database session on UTC.

## Step 2: The cursor (verified)

The cursor is an opaque base64url string that holds the last row's `created_at` (as an ISO string with milliseconds) and `id`. The client never decodes it. The server **validates after decoding**: a bad cursor is `400 VALIDATION_ERROR`.

This code was run: ties on one timestamp lose and repeat nothing, new events between pages do not disturb page 2, offset pagination does repeat rows in the same scenario, and a garbage cursor is rejected.

```ts
export interface Cursor { createdAt: Date; id: string }
export function encodeCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify({ t: c.createdAt.toISOString(), i: c.id })).toString('base64url');
}
export function decodeCursor(raw: string): Cursor {
  let parsed: any;
  try { parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')); } catch { throw new Error('bad cursor'); }
  const d = new Date(parsed?.t);
  if (typeof parsed?.i !== 'string' || parsed.i.length === 0 || parsed.i.length > 64 || Number.isNaN(d.getTime())) throw new Error('bad cursor');
  return { createdAt: d, id: parsed.i };
}
// in-memory model of the SQL for a demo of offset vs cursor
type Row = { id: string; createdAt: Date };
const cmp = (a: Row, b: Row) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
export function pageByCursor(rows: Row[], limit: number, cursor?: Cursor) {
  const sorted = [...rows].sort(cmp);
  const after = cursor ? sorted.filter(r => r.createdAt.getTime() < cursor.createdAt.getTime() || (r.createdAt.getTime() === cursor.createdAt.getTime() && r.id < cursor.id)) : sorted;
  const slice = after.slice(0, limit + 1);
  const hasMore = slice.length > limit;
  const items = slice.slice(0, limit);
  return { items, next: hasMore ? encodeCursor({ createdAt: items[items.length - 1].createdAt, id: items[items.length - 1].id }) : null };
}
export function pageByOffset(rows: Row[], limit: number, offset: number) { return [...rows].sort(cmp).slice(offset, offset + limit); }
```

The in-memory `pageByCursor` and `pageByOffset` are a model for a demo test of IQ-01. In the real code the database does the work.

## Step 3: The query (verified)

```sql
SELECT id, team_id, type, actor_id, subject_id, payload, created_at
FROM activity_events
WHERE team_id = $1
  AND (created_at, id) < ($2::timestamp(3), $3)   -- omit this line on the first page
ORDER BY created_at DESC, id DESC
LIMIT $4                                          -- limit + 1
```

This was run on PGlite (PostgreSQL compiled to WebAssembly) with 12,000 events, many sharing a timestamp: walking every page of 20 returned 12,000 rows and 12,000 unique ids. Without the feed index the plan was a sequential scan plus a sort (about 15 ms on that sample). With the index it was an index scan (about 0.2 ms). Your numbers on PostgreSQL will differ. Record your own.

Implementation rules:

- Use `$queryRaw` with tagged-template parameters (never string concatenation). Check the Prisma docs for how `Date` parameters are sent, and keep the explicit `::timestamp(3)` cast so the comparison is on the exact stored precision.
- Fetch `limit + 1`. If you get more than `limit` rows, there is a next page. Return only `limit` rows and build `nextCursor` from the last **returned** row. Otherwise `nextCursor` is `null`.
- Default `limit` 20, max 50 (Zod).
- `teamId` comes from the verified membership. A repository function `listActivity(teamId, ...)` requires it (N-05).
- Read client or write client? The feed is a **replica-eligible** read (use the read client), and falls back to the primary while the user's `ryow:<userId>` key exists. See `sharding-and-read-routing`.
- Suggested response shape (the PRD does not fix one, record it): `{ data: { items: [...], nextCursor: string | null } }`.

## Step 4: Page-1 cache (M6)

Only the **first page** is cached (FR-SYS-04):

| Key | TTL | Invalidated when |
|---|---|---|
| `feed:<teamId>:p1` | 15 s | A new activity event is written for the team |

- Cache only when there is no cursor and the limit is the default (20). Later pages are never cached.
- Delete the key **after** the transaction that wrote the event commits.
- Use the shared cache helper. `CACHE_ENABLED=false` must give identical results, only slower. The load test measures both.
- Test: write an event, and the next page-1 read includes it.

## Step 5: The seed (FR-FEED-03)

`npm run db:seed`:

- At least **10,000** activity events spread over several teams and several months, plus realistic shifts, members, and swaps.
- **Repeatable:** a fixed random seed, and it clears or skips what it created before.
- Routes each team's data to the right shard using the team's stored `shardIndex`.
- Includes bursts of events with **identical timestamps** on purpose, so ties are exercised.
- Inserts in batches. Do not put bulk data in migrations.

## Step 6: The app (FR-FEED-04)

```ts
// pattern: TanStack Query v5 style, check the pinned version's docs
const q = useInfiniteQuery({
  queryKey: keys.activity(teamId),
  queryFn: ({ pageParam }) => api.get(`/teams/${teamId}/activity`, { limit: 20, cursor: pageParam }),
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (last) => last.nextCursor ?? undefined,
});

// FlashList
onEndReached={() => { if (q.hasNextPage && !q.isFetchingNextPage) q.fetchNextPage(); }}
onEndReachedThreshold={0.5}
```

- Items = flatten the pages. Give every item a stable key (the event id). Watch for the same event appearing twice after a refresh and de-duplicate by id.
- The guard (`hasNextPage` and `isFetchingNextPage`) is what stops duplicate requests on fast scroll (PG-05).
- Pull to refresh refetches from page 1.
- States from the design system: loading skeleton, empty, error with retry, and the end of list ("You are all caught up"). A footer spinner while the next page loads.
- The cursor is passed back unchanged.

## Things that go wrong

| Trap | Fix |
|---|---|
| Cursor holds only a timestamp | Always `(created_at, id)` |
| Cursor loses milliseconds | Use the ISO string with ms, and `timestamp(3)` in the column |
| Prisma and raw SQL disagree on precision | One test with many events in the same millisecond |
| `ORDER BY` differs from the comparison direction | Both `DESC`, tuple compared with `<` |
| Returning `limit + 1` rows to the client | Return `limit`, use the extra only to set `nextCursor` |
| Offset anywhere | Never |
| Index missing or in the wrong order | `(team_id, created_at DESC, id DESC)` |
| Trusting a decoded cursor | Validate shape, date, and id length |
| Caching later pages or forgetting invalidation | Page 1 only, 15 s, delete on new event |
| Calling `fetchNextPage` without the guard | The guard above |
| Using a replica right after the user wrote | `ryow` key sends them to the primary |

## Tests to write

- Many events with **identical timestamps**: walk all pages, nothing lost, nothing repeated.
- New events inserted between page 1 and page 2 do not change page 2.
- Same-millisecond rows across the Prisma and raw SQL boundary.
- Bad cursor gives `400 VALIDATION_ERROR`. `limit` above 50 is rejected. Default is 20.
- A user from another team gets `404`. A non-member gets `404`.
- Page-1 cache: fresh after a new event; identical results with `CACHE_ENABLED=false`.
- An IQ-01 demo test that shows offset repeating rows and the cursor not repeating them.

## Evidence to put in your report

- Real test output.
- The two `EXPLAIN (ANALYZE, BUFFERS)` outputs (before and after the index) on the 10,000-row seed, saved in `docs/`, with the two-line explanation.
- Seed script output (row counts per shard).
- On the phone: a screen recording or exact steps showing scroll, pull to refresh, the end state, and the error state.

## Done when

- Angel can explain, with your tests, why offset fails and why the cursor needs `id`.
- The index exists, and the saved `EXPLAIN` shows the difference.
- Fast scrolling sends no duplicate requests.
