# 0014: Spike S4 Multi-Database Prisma Sharding Proof

Status: accepted
Date: 2026-10-19

## Problem
PRD requirement FR-SYS-03 (D-10) specifies a multi-database architecture: a global database (`rota_global`) holding identity, teams, and billing, plus two shard databases (`rota_shard_0`, `rota_shard_1`) holding operational data (shifts, swaps, activity), routed by `hash(teamId) mod SHARD_COUNT`. SPIKE S4 requires proving that two Prisma clients can generate, migrate, and query side-by-side in a single Node process against real PostgreSQL databases without client collisions or data leakage.

## What was tried
1. **Dual Schemas & Isolated Client Generation:**
   - Global schema: `server/prisma/global/schema.prisma` defining `teams` with stored `shardIndex`. Output: `src/generated/global`.
   - Shard schema: `server/prisma/shard/schema.prisma` defining `shifts` with `teamId`. Output: `src/generated/shard`.
2. **Unified Sequential Migration (`npm run db:migrate:all`):**
   - Created a cross-platform runner (`src/scripts/migrate-all.ts`) applying pending migrations in deterministic order: `rota_global` -> `rota_shard_0` -> `rota_shard_1` using `DIRECT_URL`, `SHARD_0_DIRECT_URL`, and `SHARD_1_DIRECT_URL`.
3. **Deterministic Routing:**
   - Implemented `assignShardIndex(teamId, shardCount)` in `src/lib/shard-routing.ts` using SHA-256 digest modulo `shardCount`. Unit tests verified stability and roughly uniform distribution across 1,000 generated IDs.
4. **Data Layer Registry (`src/lib/db.ts`):**
   - Singleton client registry providing `getGlobal(mode)` and `getShardClient(shardIndex, mode)` with explicit connection limits (`connection_limit=10`), write/read client separation, and deduplication when read URL equals write URL.
5. **Spike Proof Script (`src/scripts/spike-s4-proof.ts`):**
   - Created 20 teams in `rota_global` and inserted shifts into the assigned shard database.
   - Read back data through read client connections.
   - Tested cross-shard isolation: queried the alternate shard for each created shift ID to verify zero rows returned.
   - Executed concurrent queries across all three databases simultaneously using `Promise.all`.

## Real Output
- **Migration:** All three databases migrated cleanly in sequence with exit code 0.
- **Spike Proof Results:**
  ```
  Total teams created:  20
  Landed on Shard 0:    13 (65.0%)
  Landed on Shard 1:    7 (35.0%)
  Cross-shard checks:   20/20 verified 100% isolated
  Concurrent count query results:
    global.team.count():      40
    shard_0.shift.count():    20
    shard_1.shift.count():    20
  ✔ SPIKE S4 PROOF COMPLETED SUCCESSFULLY: All assertions passed.
  ```
- **Automated Tests:** 11 Vitest tests across 3 test suites passed, including deterministic routing, 1,000-id distribution check, read/write client resolution, and cross-shard isolation.

## What it means for the PRD
- Proves D-10, FR-SYS-01, FR-SYS-02, and FR-SYS-03.
- Two generated Prisma clients operate side-by-side in a single Node process without symbol collision or query routing corruption.
- Shards remain strictly isolated.

## Recommendation
- Adopt the dual-schema structure and generated client registry in `server/src/lib/db.ts`.
- Retain `npm run db:migrate:all` and `npm run db:generate:all` as standard workflow scripts.
- Note: `server/src/generated/` is gitignored. Every fresh clone and every deploy build must run `db:generate:all` before building.
- Note: The spike script (`src/scripts/spike-s4-proof.ts`) automatically cleans up its own test data upon completion (deleting all `spike_team_*` teams and shifts across `rota_global`, `rota_shard_0`, and `rota_shard_1`), leaving zero test rows in the databases.

