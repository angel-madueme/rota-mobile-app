# 0018: Milestone 0 Server Deploy Preparation (Render)

Status: proposed
Date: 2026-10-22 (updated 2026-10-24)

## Problem
Milestone 0 Definition of Done (`docs/PRD.md` section 18, line 1021) and requirement `FR-DEL-03` (`DL-03`) require:
1. "A deployed backend with a working `/api/v1/health`."
2. "At deploy time, confirm the hosted database can hold three databases (decision record 0001)."
3. Preparing the repository and configuration so the Express backend can be deployed cleanly to Render without guessing infrastructure behaviors.

---

## Render Free-Tier Facts
Source: Official Render Documentation (`https://render.com/docs/free`, verified 2026-10-22).

- **Web Services**: Free web services sleep after 15 minutes without inbound traffic and take approximately 1 minute to wake on a new request. Accounts receive 750 free instance hours per month.
- **Port Blocking**: Outbound network traffic on SMTP ports 25, 465, and 587 is completely blocked on free web services.
- **PostgreSQL**: Free PostgreSQL provides 1 instance per workspace, 1 GB storage, no automatic backups, and expires 30 days after creation with an additional 14-day grace period before deletion.
- **Key Value (Redis)**: Free Key Value provides 1 instance per workspace with no disk persistence (in-memory only).
- **Multi-Database Support**: Whether one hosted PostgreSQL instance can hold three separate databases (`rota_global`, `rota_shard_0`, `rota_shard_1`) is NOT confirmed in Render's documentation and must be tested at deploy time.

---

## Findings & Architectural Implications

1. **SMTP Ports Blocked (Ports 25, 465, 587)**:
   - Outbound traffic to standard SMTP ports is blocked on Render free web services.
   - *Impact on Project*: In Milestone 1, sending email verification, magic links, invites, and password resets directly from the web service using Nodemailer over standard SMTP (decision D-06) will fail if running on Render free tier. Mitigation for Milestone 1 will require an API-based transport (e.g. HTTP API), custom ports if offered, running dispatch externally, or upgrading the service tier.
2. **Postgres 30-Day Expiry**:
   - Free PostgreSQL instances expire 30 days after creation.
   - *Impact on Project*: Completely sufficient for Milestone 0 deployment proof and initial testing, but the database will expire before final graduation submission unless upgraded or recreated.
3. **Key Value Lacks Persistence**:
   - Render Key Value is non-persistent (data is lost on restart or eviction).
   - *Impact on Project*: Acceptable for Milestone 0 and caching/rate limiting, but for BullMQ jobs introduced in Milestone 4 (scheduled renewals, webhook retries), unpersisted Redis risks losing queued jobs across restarts. A persistent Redis provider (e.g., Railway, per decision D-11) should be evaluated when Milestone 4 is reached.
4. **Service Sleep & Wake (~1 Minute Cold Start)**:
   - Free web services spin down after 15 minutes of inactivity.
   - *Impact on Project*: Aligns with risk R-04 in PRD section 19. Initial incoming requests or webhooks will encounter a ~1 minute wake delay. An external uptime ping will be used during active demonstration periods to keep the service warm.
5. **Three-Database Sharding Check**:
   - Render provisions a single database name per PostgreSQL instance by default. Whether `CREATE DATABASE` can create `rota_shard_0` and `rota_shard_1` on the same server instance must be tested at deploy time.
6. **Build Dependencies (`devDependencies`)**:
   - Verification proved that a clean clone requires `devDependencies` installed during build because `prisma` (used in `npm run db:generate:all`) and `typescript` (used in `npm run build`) are devDependencies.
7. **First Hosted Deploy Startup Failure (`ERR_MODULE_NOT_FOUND: dist/generated/global/index.js`)**:
   - *Incident*: The first hosted deploy build succeeded, but service startup (`npm start` -> `node dist/index.js`) crashed immediately with:
     `Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../dist/generated/global/index.js' imported from '.../dist/lib/db.js'`.
   - *Cause*: `prisma generate` creates plain JS, native engine binaries, and schemas in `src/generated/`. `tsc` only emits compiled `.ts` files into `dist/`, leaving `dist/generated/` completely missing.
   - *Fix*: Created a post-build copy step (`src/scripts/copy-generated.ts`) and verification script (`src/scripts/verify-dist.ts`), wired into `npm run build` (`tsc && node dist/scripts/copy-generated.js && node dist/scripts/verify-dist.js`). This copies all generated client assets to `dist/generated` and verifies module loading without modifying import paths.
   - *Lesson Learned*: The earlier clean build proof verified only that `tsc` compiled with exit code 0; it did not include starting or importing the compiled distribution output.

---

## What Was Done

1. **Deep Health Check Route**:
   - Updated `GET /health` and `GET /api/v1/health` in `server/src/routes/health.ts` (unauthenticated).
   - Runs four checks in parallel with an individual 3-second timeout:
     - `SELECT 1` on `rota_global` via `getGlobal('write')` (primary client)
     - `SELECT 1` on `rota_shard_0` via `getShardClient(0, 'write')` (primary client)
     - `SELECT 1` on `rota_shard_1` via `getShardClient(1, 'write')` (primary client)
     - Redis `PING` via `getRedis()` singleton
   - Uses existing singleton connections; opens zero new connections per request.
   - Returns HTTP 200 with:
     ```json
     {
       "status": "ok",
       "checks": {
         "database": {
           "global": "ok",
           "shard0": "ok",
           "shard1": "ok"
         },
         "redis": "ok"
       }
     }
     ```
   - When any check fails or times out, returns HTTP 503 with `"status": "degraded"` and `"fail"` for failed components.
   - Strict privacy: No error messages, database connection strings, credentials, or hostnames are included in responses or error logs.
   - Unit and integration tests in `server/test/health.test.ts` (10 tests) verify: all ok (200), single DB fail (503), Redis fail (503), timeout fail (503), no sensitive string leakage, and real service verification.
2. **Reverse Proxy Trust (`trust proxy`)**:
   - Configured `app.set('trust proxy', 1)` in `server/src/app.ts` because Render sits behind a reverse proxy.
   - Added automated tests in `server/test/health.test.ts` verifying `trust proxy` configuration and `X-Forwarded-For` header client IP resolution.
   - CORS remains in default permissive mode for web tooling, to be tightened in a future task.
3. **Clean Checkout Build Verification**:
   - Created a clean clone of the repo in the OS temporary directory.
   - Verified that `npm ci`, `npm run db:generate:all`, and `npm run build` cleanly generate clients and output `dist/index.js` (275 bytes).
   - Removed temporary clone and verified deletion.
4. **Environment Variables Template**:
   - Verified and sanitized `server/.env.example` so that all required production variables are listed under categorized headings with empty values (no real secrets or keys).
5. **Distribution Asset Copy and Startup Verification (`copy-generated` & `verify:dist`)**:
   - Implemented cross-platform copy step in `server/src/scripts/copy-generated.ts` using `node:fs` `cpSync(..., { recursive: true })` to copy `src/generated/` into `dist/generated/`.
   - Implemented verification script `server/src/scripts/verify-dist.ts` to confirm generated client files exist and import cleanly into memory without opening database connections.
   - Wired both into `npm run build` (`tsc && node dist/scripts/copy-generated.js && node dist/scripts/verify-dist.js`) and added `npm run verify:dist` script to `server/package.json`.

---

## Exact Deploy Plan (Render)

1. **Service Type**: Render Web Service
2. **Root Directory**: `server`
3. **Environment**: Node
4. **Build Command**: `npm install --include=dev && npm run db:generate:all && npm run build`
   *(The `--include=dev` flag ensures devDependencies such as `prisma` and `typescript` are installed at build time, which are needed to generate Prisma clients and compile TypeScript into `dist/`).*
5. **Start Command**: `npm start`
   *(Runs `node dist/index.js`).*
6. **Health Check Path**: `/api/v1/health`
7. **Production Environment Variables (Names Only)**:
   - `NODE_ENV` (`production`)
   - `PORT` (injected automatically by Render)
   - `PUBLIC_BASE_URL` (e.g. `https://<service-name>.onrender.com`)
   - `APP_SCHEME` (`rota`)
   - `DATABASE_URL` (global pooled connection URL)
   - `DIRECT_URL` (global direct connection URL)
   - `DATABASE_READ_URL` (global read URL, may match `DATABASE_URL`)
   - `SHARD_0_URL` (shard 0 pooled connection URL)
   - `SHARD_0_DIRECT_URL` (shard 0 direct connection URL)
   - `SHARD_0_READ_URL` (shard 0 read URL)
   - `SHARD_1_URL` (shard 1 pooled connection URL)
   - `SHARD_1_DIRECT_URL` (shard 1 direct connection URL)
   - `SHARD_1_READ_URL` (shard 1 read URL)
   - `SHARD_COUNT` (`2`)
   - `REDIS_URL` (Render Key Value or Railway Redis connection URL)
   - `JWT_ACCESS_SECRET` (production 32+ character random secret)
   - `RUN_WORKERS` (`true` for in-process background jobs)
   - `CACHE_ENABLED` (`true`)
8. **Initial Database Migration**:
   - Run `npm run db:migrate:all` once from the owner's computer against the hosted direct URLs for M0.

---

## Live Deploy Results Table

**Hosted Environment Details**:
- **API Web Service**: `https://rota-api-g0ec.onrender.com` (Render free web service, Frankfurt, service name `rota-api`).
- **Database**: Neon project `rota` in AWS Europe Central 1 (Frankfurt), Postgres 18, three databases (`rota_global`, `rota_shard_0`, `rota_shard_1`) created with `CREATE DATABASE`.
- **Redis**: Render Key Value `rota-redis`, Frankfurt, free, maxmemory policy `noeviction`.

| Criterion | Expected Behavior | Observed on Hosted Service | Result |
|---|---|---|---|
| **Hosted instance can hold three databases** | Single hosted PostgreSQL instance allows creating and connecting to `rota_global`, `rota_shard_0`, and `rota_shard_1` | Neon project `rota` in AWS Europe Central 1 (Frankfurt), Postgres 18, holds 3 databases (`rota_global`, `rota_shard_0`, `rota_shard_1`) created with `CREATE DATABASE`; tables verified in Neon SQL Editor (`rota_global` has `teams` and `_prisma_migrations`; each shard has `shifts` and `_prisma_migrations`) | **PASS** |
| **Migrations apply to all three** | `npm run db:migrate:all` runs from owner's machine and successfully applies all Prisma migrations to global and both shards | Run once from owner's PC against Neon direct addresses via `ENV_FILE=.env.neon` and migration guard; global applied `20261019150453_init_teams`, both shards applied `20261019150612_init_shifts` (shard 0 failed once with P1001, then succeeded on retry) | **PASS** |
| **Build and service startup** | Deployed web service builds cleanly and starts listening without module resolution failures | First deploy FAILED at startup with `ERR_MODULE_NOT_FOUND` for `dist/generated/global/index.js`; fixed by copying generated clients to `dist` and adding `verify:dist` to build (merge `86d7186`); second deploy build successful, live at 22:28 on 2026-10-23 | **FAIL (fixed)** |
| **/health returns 200 with all checks ok** | Calling `https://<render-url>/api/v1/health` returns HTTP 200 with all database and Redis checks `'ok'` | Live logs show "Server running on port 10000 in production mode", "Connected to Redis", Render health checks returning 200 (94 bytes) every 5s (~2.5s first request, ~6ms warm); browser confirmed `{"status":"ok","checks":{"database":{"global":"ok","shard0":"ok","shard1":"ok"},"redis":"ok"}}` | **PASS** |
| **PUBLIC_BASE_URL configuration** | Server environment contains canonical public URL for links and webhooks | The owner confirmed it is set in the Render Environment tab to `https://rota-api-g0ec.onrender.com` | **PASS** |
| **Production secret validation** | Server requires strong `JWT_ACCESS_SECRET` in production and rejects placeholder | The server started in production with a `JWT_ACCESS_SECRET` generated by Render (value never viewed) | **PASS** |
| **Free instance spin-down after 15 minutes** | Free web service sleeps after 15 minutes without inbound traffic | Last log line from old instance 22:43:01 on 2026-10-23 (15 minutes after deploy at 22:28) despite 5s Render health checks; confirms health checks do not keep free instance awake | **PASS** |
| **Exact cold start wake-up duration** | Sleeping free service wakes upon inbound request within ~1 minute | New instance booted at 04:39:23 on 2026-10-24 (running at 04:39:27, Redis connected 04:39:28); owner reported page load took "up to a minute" (user-reported, no stopwatch measurement) | **NOT CONFIRMED** |
| **Neon compute suspension during service sleep** | Serverless PostgreSQL suspends compute during inactivity to conserve monthly allowances | Neon compute suspended between ~22:45 and 04:39 (Neon monitoring chart); usage on 2026-10-24 05:22 was 0.23 CU-hours of the 100 CU-hours monthly free allowance | **PASS** |

---

## Consequences for the PRD (proposed, not applied)

*(No changes applied to `docs/PRD.md` or `AGENTS.md` at this stage per N-20. The following proposals resulting from the Milestone 0 hosted deployment are recorded for Owner approval):*

- **D-05 database host becomes Neon** (Render free Postgres expires after 30 days); needs a new decision record (0019).
- **A sleeping free instance runs no in-process workers or cron**, so renewals, reminders, and other background jobs only run while the server is awake. Needs a plan before Milestone 4 (options to evaluate later: external keep-alive, paid instance, catch-up job on wake).
- **Wake-up delay of about a minute**: the mobile app needs a patient loading state and timeouts, and the server must be woken before demos.
- **Flutterwave webhooks can arrive at a sleeping server**: rely on provider retries, always re-verify with the verify endpoint, keep handlers idempotent, and reconcile on wake. Revisit in Milestone 5.
- **Render free Key Value has no persistence**: BullMQ jobs are lost on restart; matters from Milestone 4.
- **Render blocks outbound SMTP ports 25, 465 and 587 on free instances**: revisit the email decision at Milestone 1.
- **JWT_ACCESS_SECRET is now required in production** (at least 32 characters, not the dev placeholder).
- **Free web service hours (750 per month) are shared across the Render workspace**, which also holds another service.
