# 0013: Pin Prisma Version

Status: proposed
Date: 2026-10-19

## Problem
Prisma ORM and CLI versions must be pinned to ensure deterministic builds, migrations, and runtime client generation across development, CI, and production.

## Options considered
1. Prisma 7.x (or 8.x-rc): Removed datasource `url` and `directUrl` from `schema.prisma`, requiring `prisma.config.ts` and separate adapter harnesses, which conflicts with Rota's dual-schema multi-database routing.
2. Prisma 6.19.3: The latest stable release of the Prisma 6 line, supporting native `url` and `directUrl` configuration directly in `schema.prisma` alongside separate generator outputs.

## Choice
Pin `prisma` and `@prisma/client` to `6.19.3`.

## Why
Prisma 6.19.3 natively supports dual schema definitions (`prisma/global/schema.prisma` and `prisma/shard/schema.prisma`), direct and pooled URLs via environment variables, and standalone client generation into `src/generated/global` and `src/generated/shard`.

## Consequences
Both `prisma` and `@prisma/client` are locked to `6.19.3` in `server/package.json`.
