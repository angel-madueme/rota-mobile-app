# 0013: Pin Prisma Version

Status: accepted
Date: 2026-10-19

## Problem
Prisma ORM and CLI versions must be pinned to ensure deterministic builds, migrations, and runtime client generation across development, CI, and production.

## Options considered
1. Prisma 7.x: In Prisma 7, datasource `url` is no longer supported inside `schema.prisma` files and must be configured via `prisma.config.ts`. The Prisma 7 configuration setup was not explored in Milestone 0.
2. Prisma 6.19.3: The stable release of the Prisma 6 line, accepting datasource `url` and `directUrl` directly inside `schema.prisma` alongside separate generator outputs.

## Choice
Pin `prisma` and `@prisma/client` to `6.19.3`. Revisit Prisma 7 in Milestone 7.

## Why
Prisma 6.19.3 accepts datasource `url` and `directUrl` inside `schema.prisma` files (`prisma/global/schema.prisma` and `prisma/shard/schema.prisma`) without requiring `prisma.config.ts`, and reliably generates standalone clients into `src/generated/global` and `src/generated/shard`.

## Consequences
Both `prisma` and `@prisma/client` are locked to `6.19.3` in `server/package.json` and recorded in `AGENTS.md` section 5.4. Re-evaluate Prisma 7 in Milestone 7.

