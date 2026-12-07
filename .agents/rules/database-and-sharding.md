# Rule: Database and sharding

| | |
|---|---|
| Version | 1.1 (audited against PRD v1.2 and AGENTS.md v1.4) |
| Applies when | You touch Prisma schemas, migrations, repositories, indexes, seed data, shard routing, read/write clients, pooling, transactions, or locks |
| PRD requirements | Section 10 (data model), FR-SYS-01, FR-SYS-02, FR-SYS-03, FR-FEED-01 to 03, FR-PERM-02, FR-BILL-07 (trigger), D-05, D-10 |
| AGENTS.md rules | N-02, N-05, N-09, N-14 |
| Also read | `.agents/skills/sharding-and-read-routing`, `.agents/skills/cursor-feed` |

---

## 1. Two kinds of database, three connections

| Database | Holds |
|---|---|
| Global (`rota_global`) | `users`, `user_settings`, `auth_sessions`, `refresh_tokens`, `one_time_tokens`, `devices`, `teams`, `memberships`, `invites`, `subscriptions`, `payment_attempts`, `ledger_entries`, `webhook_events`, `idempotency_keys`, `notification_deliveries` |
| Shard 0 and shard 1 (`rota_shard_0`, `rota_shard_1`) | `shifts`, `swap_requests`, `activity_events` |

- All databases are PostgreSQL (D-05). Never SQLite.
- Two Prisma schemas: `server/prisma/global/schema.prisma` and `server/prisma/shard/schema.prisma`. Two generated clients. The shard client is instantiated once per shard database.
- Billing and seat limits stay in the global DB so they stay atomic (D-10).
- **No foreign keys across databases.** Cross-database references are plain id columns that the application checks. Shard tables store `teamId` with no FK to `teams`.
- **No cross-database transactions.**

### 1.1 Local first, hosted at deploy (decision record 0001)

All databases are PostgreSQL. Development and tests run on PostgreSQL installed natively on Angel's Windows PC (no Docker), with three databases on one server: `rota_global`, `rota_shard_0`, `rota_shard_1`. The hosted database for the deployed demo is chosen at deploy time (candidate: Render PostgreSQL free tier). Whether one hosted instance can hold three databases is verified at deploy time.

Table details (columns, indexes, constraints) are in PRD section 10. Follow them exactly. A new table or column needs approval (N-16).

---

## 2. Shard routing (FR-SYS-03)

- Shard key is `team_id`.
- When a team is created: `shardIndex = hash(teamId) mod SHARD_COUNT`, **stored on the team row**. The stored value is the source of truth.
- Always route by the **stored** `shardIndex`. The hash only assigns new teams, so changing `SHARD_COUNT` later never silently re-routes an existing team. Never recompute the hash in a handler.
- Application code gets a client only through `getShardClient(shardIndex)`, and repositories receive a `teamId` and resolve the right client. No service imports a shard Prisma client directly. No code picks a shard by hand.
- Use a stable, deterministic hash (the same input always gives the same index across processes and restarts). Pin the choice in a decision record and test it.
- A script proves teams land on both shards and that a shard-0 team's data is absent from shard 1.
- Moving a very large team to its own shard means copying its data and updating its stored `shardIndex`. It is documented, not built.

### 2.1 Operations that touch both sides

Fixed order plus an idempotent retry job. `SHARDING.md` documents each one.

Example, removing a member:

1. Global: delete the membership (the member loses access on their next request).
2. Shard: unassign their future shifts, cancel their pending swaps, write activity events.
3. If step 2 fails, a retry job finishes it. Running step 2 twice must be safe.

Pick the order so a failure in the middle leaves a state that is safe and recoverable (here, access is already gone). Write the reasoning for each such operation.

### 2.2 Known hard queries (document, do not hide)

"All my shifts across all my teams" needs a fan-out to every shard the user belongs to. Global reporting and any join between shard data and users are done in application code. Write these in `SHARDING.md` with the hot-shard risk and why `team_id` was chosen (IQ-07).

---

## 3. Data access rules (FR-PERM-02)

- Every repository function for team data requires `teamId`. There is **no function that fetches by id alone.** A query is `WHERE id = $1 AND team_id = $2`.
- An id from another team returns "not found" (the route maps it to `404`).
- Repositories return plain data, not Prisma-specific types, where they cross the module boundary.
- Never build SQL by string concatenation. Use Prisma's API, or parameterized raw queries (`$queryRaw` with tagged templates) when cursor row comparisons, explicit row locks (`FOR UPDATE`), or transaction-scoped advisory locks (`pg_advisory_xact_lock`) need them (each lock helper must stay small and cite its decision record).
- Money columns are integers (`amountCents`, `baseCents`). Never `Decimal`, never `Float`.
- Ids are `nanoid` strings generated in the application.
- Timestamps are `timestamp(3)` in UTC.
- Emails are stored lowercased with a unique index on the lowercased value.

---

## 4. Transactions and locks

- Wrap multi-step writes on one database in a transaction.
- **Team row lock** (`SELECT ... FOR UPDATE` on the `teams` row in the global DB) is taken by: invite creation (seat check plus insert), confirming a billing change, applying a webhook, and the renewal job. One lock for all billing changes.
- Conditional updates (`UPDATE ... WHERE status = 'X'` and check the affected row count) are the tool for races: payment attempts, swap approval (version column), refresh token rotation, webhook job application.
- Unique partial indexes enforce "only one" rules in the database, not only in code:
  - `payment_attempts`: unique on `teamId` where `status = 'INITIATED'`.
  - `swap_requests`: unique on `shiftId` where `status = 'PENDING'`.
- **Shard lock order (decision 0048):** acquire shard locks strictly in order: (1) `shifts` row `FOR UPDATE`, (2) assignee advisory lock (`acquireAssigneeShiftLock`), (3) `swap_requests` row; never take an earlier step while holding a later one.
- Contended shard transactions set explicit `maxWait` and `timeout` values (`SHARD_TRANSACTION_OPTIONS`, decision 0048).
- Keep transactions short. No network calls (provider, email, Redis) inside a transaction, except the lock itself.
- Activity events for shifts and swaps are written in the **same shard transaction** as the change.
- Membership lookups, seat counts, billing, ledger, webhook events, and idempotency keys always read the **primary**.

---

## 5. Pooling (FR-SYS-01)

- The app connects with the **pooled** connection string. Migrations use the **direct** string (locally, both may be the same string; if the hosted provider has no managed pooler, the direct string serves both).
- Each Prisma client (global, shard 0, shard 1) has an explicit `connection_limit`. Starting value: 10 per client, then adjust from measurements.
- Clients are **singletons**. No request ever creates a client. Hot reload in dev must not create new ones.
- The limit is justified with a calculation, not a guess: concurrent queries is roughly requests per second times average query time (Little's law). Put the calculation, the measured numbers from the load test, and the chosen limit in `ARCHITECTURE.md`.
- Show the arithmetic that total possible connections (clients times limit times instances) stays under the database's connection cap. Check the hosted plan's actual cap at deployment.

---

## 6. Read and write routing (FR-SYS-02)

- Each database exposes a **write client** (primary) and a **read client**. With a replica, the read client uses it. Without one, the read client uses a second connection string pointing at the primary. The code path is identical. `ARCHITECTURE.md` says what changes in production.
- Env: `DATABASE_READ_URL`, `SHARD_n_READ_URL` (may equal the primary URL).
- Reads that go to the **read client**: roster, shift calendar, activity feed, own shifts.
- Reads that **always use the primary**: authentication, membership and role checks, seat counts, billing, ledger, webhook events, idempotency keys.
- **Read your own writes:** after a user writes, set Redis key `ryow:<userId>` with a 5-second TTL. While it exists, that user's reads go to the primary. Set it after the commit.
- Required test: a deliberately lagging read client proves the writer sees their own write immediately and another user may briefly see old data.

---

## 7. Migrations

- `npm run db:generate` generates both Prisma clients. `npm run db:migrate:all` migrates the global DB and every shard with the direct URLs.
- Migrations are committed with the code that needs them. **Never edit an applied migration.** Add a new one.
- Never run a destructive migration (drop column, drop table, type change that loses data) without Angel's approval.
- The ledger trigger is created in a migration: it raises an error on `UPDATE` and `DELETE` of `ledger_entries`. Never disable it, in tests either. Tests that need a clean ledger use a fresh database or unique team ids.
- Partial unique indexes and the trigger are raw SQL in a migration. Keep them in the migration history so a fresh database gets them.
- Check that `db:migrate:all` works on a fresh database, from zero.

---

## 8. Indexes (PRD section 10)

| Table | Index |
|---|---|
| `users` | unique lowercased `email` |
| `auth_sessions` | `userId` |
| `refresh_tokens` | unique `tokenHash` |
| `one_time_tokens` | unique `tokenHash` |
| `devices` | unique `(userId, deviceId)`, `expoPushToken` |
| `teams` | `ownerId` |
| `memberships` | unique `(teamId, userId)`, `userId` |
| `invites` | unique `tokenHash`, `(teamId, email)` |
| `payment_attempts` | `(teamId, status)`, unique partial `teamId` where `INITIATED` |
| `ledger_entries` | `(teamId, createdAt)` |
| `webhook_events` | unique `(provider, providerEventId)` |
| `idempotency_keys` | unique `(userId, key)` |
| `notification_deliveries` | `(userId, createdAt)` |
| `shifts` | `(teamId, startsAt)`, `(teamId, assigneeUserId, startsAt)` |
| `swap_requests` | unique partial `shiftId` where `PENDING`, `(teamId, status, createdAt)` |
| `activity_events` | `(teamId, createdAt DESC, id DESC)` |

A new list query needs an index, and the PR says which index serves it.

---

## 9. The activity feed query (FR-FEED-01, FR-FEED-02, FR-FEED-03)

```sql
SELECT ... FROM activity_events
WHERE team_id = $1 AND (created_at, id) < ($2, $3)
ORDER BY created_at DESC, id DESC
LIMIT $limit + 1
```

- The first page omits the cursor condition.
- Fetch `limit + 1`. If you got more than `limit` rows, there is a next page and the cursor is built from the last row you return.
- The cursor is an opaque string encoding the last item's `created_at` and `id`. Validate it after decoding. A bad cursor is `400 VALIDATION_ERROR`.
- `created_at` is `timestamp(3)`. **The cursor carries the exact stored value.** Raw SQL and Prisma must agree on precision, or rows in the same millisecond can be skipped. A test covers it.
- Default `limit` 20, max 50.
- Tests: many events with **identical timestamps** lose nothing and repeat nothing across pages; new events inserted between page requests do not disturb page 2.
- `docs/` holds `EXPLAIN (ANALYZE, BUFFERS)` output **before and after** the index on the 10,000-row seed, with a two-line explanation.
- The seed script creates at least 10,000 activity events over several teams and months, plus shifts, members, and swaps. It is repeatable, runs against the shards, and is run through `npm run db:seed`. Do not put bulk data into migrations.

---

## 10. `SHARDING.md` must contain

Why `team_id`. How routing works and why the index is stored. How a very large team is handled. The hot-shard risk. Which queries became harder. Each two-sided operation with its order and retry job. The proof script and its output.

---

## 11. Reject if

- [ ] Any database other than PostgreSQL, or a second ORM, appears.
- [ ] A repository function for team data can run without `teamId`, or fetches by id alone.
- [ ] A foreign key or transaction crosses databases.
- [ ] Shard routing is recomputed from the hash instead of read from the stored `shardIndex`.
- [ ] A service picks a shard by hand or imports a shard client directly.
- [ ] A money column is not an integer.
- [ ] A Prisma client is created per request, or a connection limit is missing.
- [ ] Migrations run on the pooled URL, or an applied migration was edited.
- [ ] The ledger trigger is missing, disabled, or bypassed.
- [ ] A "only one" rule exists in code but not as a unique (partial) index.
- [ ] A race (invite seats, attempt, swap approval, token rotation) has no lock or conditional update.
- [ ] A network call happens inside a transaction.
- [ ] Auth, membership, seat counts, billing, ledger, webhook events, or idempotency keys are read from a replica or cache.
- [ ] `ryow` is not set after writes, or there is no lagging-replica test.
- [ ] The feed uses offset pagination, a timestamp-only cursor, or returns an unvalidated cursor.
- [ ] The feed index is missing or `EXPLAIN ANALYZE` before/after is missing.
- [ ] A list query has no supporting index.
- [ ] A two-sided operation has no stated order and no safe retry.
