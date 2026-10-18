---
name: sharding-and-read-routing
description: Use when setting up the global and shard Prisma clients, shard assignment and routing, read and write clients, read-your-own-writes, connection pool sizing, migrations across databases, or two-database operations in Rota.
---

# Skill: Sharding and read routing

| | |
|---|---|
| Rules to read first | `.agents/rules/database-and-sharding.md` (all), `.agents/rules/backend-architecture.md` (middleware, caching), `.agents/rules/testing.md` |
| PRD | FR-SYS-01, FR-SYS-02, FR-SYS-03, FR-PERM-02, D-05, D-10, R-03, R-05, IQ-07, section 10 |
| Related skills | `cursor-feed` (the main shard read), `ledger-and-subscription-state` (global writes) |
| Blocked by | **SPIKE S4** (two Prisma clients side by side) |
| Milestone | M0 (spike, routing function), M6 (proof) |

## The picture

| Where | What | Why |
|---|---|---|
| **Global DB** | users, sessions, tokens, devices, teams, memberships, invites, subscriptions, payment attempts, ledger, webhook events, idempotency keys, notification deliveries | Identity and money must stay atomic |
| **Shard 0, shard 1** | `shifts`, `swap_requests`, `activity_events` | The high-volume part, split by team |

Every database has a **write client** (primary) and a **read client**. The read client points to a replica if one exists, otherwise to a second connection string that points at the primary. The code path is the same either way.

## Step 0: SPIKE S4

Prove, with real output, in a decision record:

1. Two Prisma schemas (`prisma/global/schema.prisma`, `prisma/shard/schema.prisma`) each generate their own client into separate output folders. Follow the pinned Prisma version's docs for the `output` setting. Do not guess.
2. Both clients import and run side by side in one process.
3. One script migrates the global database and both shards (`npm run db:migrate:all`), using the **direct** connection strings (`DIRECT_URL`, `SHARD_n_DIRECT_URL`), from an empty state.
4. A query works through each client against the pooled strings. Confirm whether the pooled connection string needs extra Prisma settings (check the database provider and Prisma docs for connection limit and pooling parameters).

If S4 fails, stop and report.

## Step 1: The client registry (`server/src/lib/db.ts`)

```ts
// pattern, not yet run: adjust names to the generated clients
export type Mode = 'write' | 'read';

const clients = createClientsOnce(); // singleton, survives dev hot reload (keep it on globalThis in dev)

export function getGlobal(mode: Mode = 'write') { return clients.global[mode]; }

export function getShardClient(shardIndex: number, mode: Mode = 'write') {
  const shard = clients.shards[shardIndex];
  if (!shard) throw new Error(`unknown shard ${shardIndex}`); // never fall back to another shard
  return shard[mode];
}
```

Rules:

- **Singletons.** One client per (database, mode). No request creates a client.
- **Explicit `connection_limit`** per client (start at 10, adjust from measurements).
- If a read URL equals its write URL, **reuse the same client** instead of opening a second pool.
- `getShardClient` is the **only** way code gets a shard client. Services never import a generated shard client.
- Unknown shard index throws. It never "falls back".

## Step 2: Assigning and routing (verified)

A shard is chosen **once**, when the team is created, and the result is **stored** in `teams.shardIndex`. After that, always route by the stored value. This code was run: 10,000 random team ids split 5,003 and 4,997 between two shards, results are stable, and changing the shard count from 2 to 3 would re-route 638 of 1,000 teams. That last number is exactly why the index is stored: changing `SHARD_COUNT` must never silently move a team's data away from where it lives.

```ts
import { createHash } from 'node:crypto';

/** Deterministic: the same teamId always gives the same index, in every process. Used ONLY to assign a new team. */
export function assignShardIndex(teamId: string, shardCount: number): number {
  const digest = createHash('sha256').update(teamId).digest();
  return digest.readUInt32BE(0) % shardCount;
}

export type ReadKind = 'REPLICA_OK' | 'PRIMARY_ONLY';

/** Which connection a read should use. Pure, so it is easy to test. */
export function pickConnection(kind: ReadKind, ryowActive: boolean): 'primary' | 'read' {
  if (kind === 'PRIMARY_ONLY') return 'primary'; // auth, membership, seats, billing, ledger, webhooks, idempotency
  return ryowActive ? 'primary' : 'read';        // roster, calendar, feed, own shifts
}

/** Little's law: average concurrent queries = arrival rate x average time in the system. */
export function concurrentQueries(requestsPerSecond: number, queriesPerRequest: number, avgQuerySeconds: number): number {
  return requestsPerSecond * queriesPerRequest * avgQuerySeconds;
}

/** Total possible connections across all Prisma clients and instances. */
export function totalConnections(clients: number, limitPerClient: number, instances: number): number {
  return clients * limitPerClient * instances;
}
```

How repositories get the shard (this satisfies "repository functions take a `teamId` and resolve the client"):

- The team middleware already loads the team row from the primary on every request (it needs the status anyway). It builds `TeamScope = { teamId, shardIndex }`.
- Repository functions take a `TeamScope` (or `loadTeamScope(teamId)` in jobs) and call `getShardClient(scope.shardIndex, mode)`.
- `TeamScope` is created in exactly two places: the team middleware and `loadTeamScope`. No handler builds one by hand. Record this in a decision record, since it is a small refinement of the PRD wording.
- The hash function is a decision (SHA-256, first 4 bytes, modulo the shard count, as above). Record it, and test that it is deterministic.

Create-team flow: compute `shardIndex` with `assignShardIndex(teamId, SHARD_COUNT)`, insert the team with it, and nothing else is needed in the shards yet.

## Step 3: Read and write routing (FR-SYS-02)

`pickConnection` above encodes the rule:

| Read | Connection |
|---|---|
| Roster, shift calendar, activity feed, own shifts | **Read** client (replica-eligible) |
| Authentication, membership and role checks, seat counts, billing, ledger, webhook events, idempotency keys | **Always the primary** |
| Anything in the same request that follows a write by that user | Primary (the `ryow` key) |

**Read your own writes:**

1. After a user's write **commits**, set Redis `ryow:<userId>` with a 5-second TTL (`SET key 1 EX 5`).
2. At the start of a read request, check whether the key exists. If it does, replica-eligible reads use the primary for that user.
3. If Redis is down, treat it as "not set" for reads and log a warning. The cost is a brief stale read, never wrong data in billing or auth, because those always use the primary.

**Test the lag.** Do not rely on a real replica. Build a test where the read client points at a second test database that is copied from the primary by a `replicate()` helper that the test calls only after the "lag" has passed. Assert: the writer sees their own write at once (through `ryow`), and another user does not see it until `replicate()` runs. This is the PRD's required replication test.

`ARCHITECTURE.md` says what changes in production: the read URL points to a real replica.

## Step 4: Two-database operations (R-05, FR-SYS-03)

There are no cross-database transactions and no cross-database foreign keys. Any operation that touches the global DB and a shard runs in a **fixed order** with an **idempotent retry job**, and `SHARDING.md` documents each one.

**Example, removing a member (FR-TEAM-04):**

1. Global, one transaction: delete the membership. The person loses access on their next request.
2. Shard: unassign their future shifts, cancel their pending swap requests, write activity events.
3. If step 2 fails, a retry job finishes it. Running step 2 twice has no extra effect.

The order is chosen so a failure in the middle is safe: access is already gone, and the leftover work is only cleanup.

Document the known race: a shift could be created for a member just as they are removed (the service checked membership in the global DB, then wrote to the shard). Running the cleanup step again after a short delay (for example one minute) covers it. Record the choice.

Other places that cross the line and need a stated order: validating a shift assignee (read membership from global, then write the shard), and any "my shifts across all my teams" read (fan-out, below).

## Step 5: The proof script (FR-SYS-03)

`npm run shard:proof` (or a script in `scripts/`):

1. Create a number of teams. Print how many landed on each shard.
2. Create a shift and an activity event for a shard-0 team. Query shard 1 for that team's rows and show **zero** results. Query shard 0 and show the rows.
3. Save the real output in `docs/`.

## Step 6: Pooling, with arithmetic (FR-SYS-01)

Do not guess pool sizes. Little's law gives the number of queries running at once: **requests per second times queries per request times average query time in seconds**. The helper above is for the doc. Example with illustrative numbers only: 200 requests per second, 3 queries each, 20 ms average gives 12 concurrent queries. Then show the ceiling: clients (global write, global read, each shard's write and read, minus any reused) times the limit times the number of server instances must stay under the database's connection cap (check the hosted database plan's actual cap at deployment).

Put in `ARCHITECTURE.md`: the formula, your **measured** numbers from the k6 run, the chosen `connection_limit`, and the arithmetic. Say which numbers are measured and which are assumed.

## Step 7: `SHARDING.md` (what to write)

- Why `team_id` is the shard key, and what it keeps together (a team's schedule, swaps, and feed).
- How routing works, and why the index is stored (the 638 of 1,000 example is a good, honest illustration).
- How a very large team is handled: copy its data to a new shard, update its stored `shardIndex`. Documented, not built.
- The hot-shard risk.
- Which queries got harder: "all my shifts across all my teams" needs a fan-out to every shard that holds one of the user's teams (look up the user's teams in the global DB, group by `shardIndex`, query each shard, merge in application code); global reporting; any join between shard data and users.
- Every two-database operation, its order, and its retry job.
- The proof script output.
- Answer IQ-07 in your own explanation notes for Angel (do not write Angel's answer for him).

## Things that go wrong

| Trap | Fix |
|---|---|
| Recomputing the hash on every request | Use the stored `shardIndex` |
| Changing `SHARD_COUNT` on live data | Never, without a decision record and a migration plan |
| A query on a shard table without `teamId` | Repositories require the scope |
| A cross-database foreign key or transaction | Neither exists. Use order plus a retry job |
| Migrations on the pooled URL | Direct URL |
| Opening a second pool when read URL equals write URL | Reuse the client |
| Reading billing or membership from the read client | Primary only |
| `ryow` set before the commit | After the commit |
| Pool sized by feel | Show the arithmetic and the measurement |
| Making up replica behavior | Test with the `replicate()` helper |

## Tests to write

- `assignShardIndex` is deterministic and roughly even.
- Teams land on both shards, and shard 0 data is absent from shard 1 (the proof script, plus a test).
- Repositories always receive a scope, and a request for another team's id returns nothing.
- `pickConnection` for each read kind with and without `ryow`.
- Lagging replica: writer sees own write; another user sees it only after replication.
- Member removal: the cleanup step is idempotent (run twice), and works after a simulated failure between the two steps.
- `db:migrate:all` works from an empty state for all three databases.

## Evidence to put in your report

Real output of: the S4 spike, `db:migrate:all`, the proof script, the lag test, and (later) the pooling numbers.

## Done when

- No code path chooses a shard by hand or recomputes the hash for an existing team.
- Billing, auth, membership, and seat reads never touch a replica.
- The lag test, the proof script, and the migration script all produce real output saved in `docs/`.
