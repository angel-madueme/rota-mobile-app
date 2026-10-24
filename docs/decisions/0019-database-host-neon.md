# 0019: Database Host Selection (Neon)

Status: accepted
Date: 2026-10-24

## Problem
The backend requires three PostgreSQL databases (`rota_global`, `rota_shard_0`, `rota_shard_1`) per PRD D-10. Decision 0001 established native local PostgreSQL for development and tests, deferring the choice of hosted PostgreSQL provider to deploy time. Milestone 0 deploy preparation requires selecting and verifying a hosted PostgreSQL host capable of holding all three databases.

## Options considered
1. **Render Postgres (Free tier)**:
   - 1 instance per workspace.
   - 1 GB storage.
   - Expires after 30 days, followed by a 14-day grace period before deletion.
2. **Supabase (Free tier)**:
   - 2 active projects.
   - 500 MB storage each.
   - Pauses after 1 week of low activity.
   - Extra databases created on the instance are not visible to the dashboard.
3. **Neon (Free tier)**:
   - No time limit (does not expire).
   - 1 GB storage per project.
   - 100 CU-hours per project per month.
   - Compute suspends after 5 minutes idle.
   - Additional databases supported via standard `CREATE DATABASE`.
   - Separate pooled and direct connection addresses provided natively.

## Decision
Neon: one project with three databases (`rota_global`, `rota_shard_0`, `rota_shard_1`), using pooled connection addresses for the running server and direct connection addresses for migrations.

## Why
- Render Postgres free tier expires after 30 days (plus 14 days grace period), which would require recreation or migration mid-project.
- Supabase free tier pauses after 1 week of low activity, provides only 500 MB per project, and extra databases are not visible in the dashboard.
- Neon free tier has no calendar expiration, provides 1 GB storage, automatically suspends compute after 5 minutes of inactivity (conserving the 100 CU-hours monthly allowance), allows creating all three databases on a single project via `CREATE DATABASE`, and provides both pooled and direct connection strings matching Prisma's requirements.

## Consequences
- Subject to Neon free-tier limits: 1 GB storage per project, 100 CU-hours per project per month, and compute suspension after 5 minutes of inactivity.
- Migrations run from the owner's computer against direct addresses through the guarded migration runner (`npm run db:migrate:all` with `ENV_FILE=.env.neon`).
- Secrets and connection strings reside only in the hosting dashboard (Render environment variables) and a gitignored local file (`server/.env.neon`), never committed to the repository or stored in the client app.
