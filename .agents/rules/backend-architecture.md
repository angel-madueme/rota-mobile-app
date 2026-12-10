# Rule: Backend architecture

| | |
|---|---|
| Version | 1.1 (audited against PRD v1.4 and AGENTS.md v1.9) |
| Applies when | You write or change anything in `/server` that is not purely database schema: routes, middleware, services, repositories, jobs, caching, errors, logging, config |

| PRD requirements | Section 11 (API), FR-SYS-04 to 08, FR-SEC-03, FR-SHIFT-03, FR-ENG-07 |
| AGENTS.md rules | N-01, N-04, N-05, N-06, N-11, N-12, N-13, N-14 |
| Also read | `database-and-sharding.md` for data access, `security.md` for auth |

---

## 1. Folder layout

```
server/src/
  config/        env parsing (Zod), constants, plans.ts
  middleware/    requestId, logging, rateLimit, auth, teamContext, teamStatus, requireRole, validate, errorHandler
  lib/           db clients, redis, cache helper, logger, clock, errors, crypto, email, paymentProvider (+ fake)
  jobs/          queues, workers, one file per job
  modules/       one folder per area: auth, teams, members, invites, shifts, swaps, activity, billing, settings, devices, notifications, links
  routes/        route tables that wire modules to HTTP
```

Each module has up to three files with fixed roles:

| File | Job | Must not |
|---|---|---|
| `<module>.routes.ts` | Declares the route: path, method, **minimum role**, **Zod schemas**. Calls one service function. Shapes the response | Contain business rules, import Prisma |
| `<module>.service.ts` | Business rules. Takes plain arguments (ids, parsed input, `now`). Throws typed errors | Touch `req` or `res`, import Prisma |
| `<module>.repository.ts` | The **only** code that calls Prisma. Team data functions require `teamId` | Contain business rules |

Pure logic (proration, price direction, cursor encode/decode, quiet-hours math, shard hashing) lives in small pure functions with no I/O and no clock, so a test can run them with no database.

---

## 2. Config

- Parse and validate all environment variables once at boot with Zod (`config/env.ts`). Export one typed `config` object. No `process.env` anywhere else.
- A missing or invalid variable stops the process with a message naming the variable, never its value.
- Variables are listed in PRD section 15.1 and AGENTS.md 16.2. A new variable needs `.env.example` and Angel's approval.
- `RUN_WORKERS` (default false in tests) and `CACHE_ENABLED` (default true) are explicit booleans.
- Constants (`PERIOD_DAYS`, `GRACE_DAYS`, `MIN_CHARGE_CENTS`, etc.) live in a constants file, not scattered.

---

## 3. Middleware order (do not rearrange)

| # | Middleware | Notes |
|---|---|---|
| 1 | Request id | Generate one. Return it as `X-Request-Id` on every response |
| 2 | `pino-http` | Logs with the request id |
| 3 | `helmet`, `cors` | CORS is for any web tooling only. The app is native |
| 4 | IP rate limit | Redis. `trust proxy` must be set |
| 5 | Webhook route | Applies its own `express.json({ limit: '100kb' })` parser. Mounted before auth, team context, team status, and role check (steps 7–10) because Flutterwave sends no user token (IP rate limit runs at step 4; per-user rate limit runs after auth). Verifies `verif-hash` in constant time |
| 6 | `express.json()` | Small body size limit |
| 7 | Auth | Verify JWT, check the Redis revocation set (fail open and warn `DEGRADED_AUTH` if Redis is down) |
| 8 | Team context | Load the membership from the primary DB. No membership: `404` |
| 9 | Team status gate | `PENDING_PAYMENT`: Owner reaches billing routes only (if the billing screen needs another read, ask). `RESTRICTED`: every team-scoped write route blocked except billing. Blocked: `402 TEAM_RESTRICTED`. `PAST_DUE` works normally |
| 10 | Role check | Route's minimum role versus membership role: `403 FORBIDDEN` |
| 11 | Zod validation | Body, query, params. `.strict()` |
| 12 | Handler | |
| 13 | Error handler | Last. Only place that turns errors into responses |

Notes:

- Routes that have no team (auth, `/me`, `/billing/plans`, `/invites/accept`, `/l/*`, `/health`) skip steps 8 to 10 and declare their own access (`none` or `user`).
- The per-user rate limit runs after auth, because it needs the user id.
- Every route must appear in one route table with `{ method, path, minRole, schemas }`. A test walks this table and proves every route has a schema (FR-SEC-03) and a declared role.

---

## 4. Routes and API shape

- All routes live under `/api/v1`. The paths are in PRD section 11. Do not add, rename, or remove a route without approval (N-16).
- Success: `{ data: ... }`. Failure: `{ error: { code, message } }`. Every response carries `X-Request-Id`. Money fields end in `Cents`.
- Use the HTTP status listed with the error code. Use only these codes: `VALIDATION_ERROR` 400, `UNAUTHENTICATED` 401, `TOKEN_REUSED` 401, `FORBIDDEN` 403, `EMAIL_NOT_VERIFIED` 403, `NOT_FOUND` 404, `SEAT_LIMIT_REACHED` 409, `SHIFT_OVERLAP` 409, `ALREADY_RESOLVED` 409, `SWAP_NOT_ACCEPTED` 409 (the target has not accepted yet), `REQUEST_IN_PROGRESS` 409, `PAYMENT_IN_PROGRESS` 409, `PLAN_NO_EXTRA_SEATS` 409, `SEATS_EXCEED_TARGET` 409, `TOKEN_USED` 410, `IDEMPOTENCY_KEY_REUSED` 422, `RATE_LIMITED` 429, `TEAM_RESTRICTED` 402, `INTERNAL` 500. A fail-closed rate limiter answers `503`.
- Messages are short and safe to show a user. No stack, SQL, internal ids of other teams, or provider text.
- Landing pages (`/l/*`) return HTML, not the JSON envelope.
- `GET /api/v1/health` needs no auth and checks the databases and Redis.

### 4.1 Rules by area (details the PRD gives)

- **Shifts:** end after start, max 24 hours, stored UTC. Overlapping assignment: `409 SHIFT_OVERLAP`. Every create, edit, delete writes an activity event **in the same transaction**. Range queries max 31 days.
- **Swaps:** states `PENDING` to `APPROVED`, `REJECTED`, `CANCELLED` only. One pending request per shift (unique partial index). Only the current assignee requests, for a future shift, naming a colleague with no overlap. Approval re-checks overlap and uses a **version column with a conditional update**: two managers approving at once, exactly one wins, the other gets `409 ALREADY_RESOLVED`. Approval changes the assignee and writes activity events in one transaction.
- **Shard locks:** shard write paths follow the fixed lock order rule in `database-and-sharding.md` section 4.
- **Members:** only the Owner changes roles or removes. Removal unassigns future shifts, cancels pending swaps, writes activity events, frees a seat, and takes effect on the next request.
- **Settings:** each setting has its own server-set `updatedAt`. The most recently received change wins per setting. Never use a device clock.
- **Activity feed:** cursor pagination (see `database-and-sharding.md`). Default limit 20, max 50.

---

## 5. Errors

- Define typed application errors in `lib/errors.ts` (code, status, message). Services throw them. Nothing else sets a status code.
- The error handler maps known errors to the envelope, logs unexpected errors at `error` level with the request id, reports them to Sentry, and returns `500 INTERNAL` with a generic message.
- Never swallow an error silently. Never return a different status to hide a failure.
- A conflict you detect through a unique-constraint violation is mapped to the right code, not to `INTERNAL`.

---

## 6. Time

- Use an injected `Clock` (`clock.now(): Date`). No `new Date()` or `Date.now()` in services or pure functions. Tests control time.
- Store UTC. Timestamps are `timestamp(3)`.
- Display and quiet-hours math use IANA time zones from the team (shifts, D-14) or the user (quiet hours, notification timing). Use one date and time zone library (`luxon`, pre-approved in AGENTS.md 5.3) and test daylight-saving boundaries.

---

## 7. Caching (FR-SYS-04)

Pattern: **cache-aside**. Every cached value has a TTL. Invalidation is explicit. Use one cache helper in `lib/`; services never call Redis `get` and `set` for cache directly.

| Cached | Key | TTL | Invalidated when |
|---|---|---|---|
| Team roster | `roster:<teamId>` | 5 min | Member joins, leaves, or changes role |
| Shift calendar | `cal:<teamId>:v<version>:<from>:<to>` | 60 s | The version counter `calver:<teamId>` increments on any shift or swap change |
| Activity feed, page 1 only | `feed:<teamId>:p1` | 15 s | A new activity event is written for the team |
| Plans list | `plans` | 1 h | Never at runtime |

- The calendar uses a **version counter**. Invalidation is one increment. No key scanning, ever.
- Invalidate **after the transaction commits**, not before.
- **Never cache:** subscription status, plan, seat limit, seat counts, payment status and attempts, ledger rows, webhook events, idempotency records, sessions and token state, roles and permissions, settings (N-13).
- `CACHE_ENABLED=false` turns caching off everywhere and the system behaves identically, only slower. The load test uses it for the baseline.
- Required tests: change a shift and the next calendar read is fresh; a new event makes the next feed page 1 fresh.
- Known cost: every request does a primary lookup for membership and team status (nothing about roles or billing is cached). If the load test shows this is too slow, a short-lived cache needs a decision record first.

---

## 8. Background jobs (FR-SYS-06)

- Queues: `notifications`, `emails`, `webhooks`, `billing` (renewals, grace, retries), `maintenance` (receipts, expiry, reconciliation).
- All slow or unreliable work is a job: push, email, webhook processing, renewals. The request enqueues and returns (N-11).
- Enqueue **after** the database commit. A crash between commit and enqueue can lose a push (accepted, R-06). Webhooks are protected by the reconciler.
- Defaults: **5 attempts, exponential backoff starting at 5 seconds.** After the last attempt the job stays in the failed set (not auto-removed). `npm run jobs:failed` lists them.
- Deterministic job ids (for example `webhook:<eventId>`) so enqueueing the same work twice makes one job.
- Every job is idempotent. A job takes ids, reloads fresh data, and checks state before acting.
- **Reconciler (maintenance, every minute):** re-enqueue `webhook_events` that are stored but unprocessed after 60 seconds.
- Other maintenance jobs: expire payment attempts after 30 minutes, expire idempotency keys after 24 hours, check Expo push receipts and delete invalid tokens, expire one-time tokens and invites.
- Workers run **inside the web process** when `RUN_WORKERS=true`. They can be split out later with no code change, so keep job code free of web-process assumptions.
- Each job attempt logs `queue`, `jobId`, `attempt`, `result`, `durationMs`, `error`.
- Free-tier hosting can spin down when idle, delaying jobs and the first webhook. The deployed backend uses an external uptime ping. Document the trade-off in `ARCHITECTURE.md` and verify the host's current behavior at deployment.

---

## 9. Email

- Nodemailer over SMTP (D-06). Email is always sent from the `emails` queue.
- Config: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`.
- Keep volume low (Gmail SMTP limits, R-08). In tests, use a fake transport that records messages.
- Email links are HTTPS landing page URLs built from `PUBLIC_BASE_URL`. See `security.md`.

---

## 10. Logging and observability (FR-SYS-08)

- Pino JSON. Every request log has: `requestId`, `userId`, `teamId` (when present), `route`, `method`, `status`, `durationMs`, `result`.
- Every job attempt log has: `queue`, `jobId`, `attempt`, `result`, `durationMs`, `error`.
- Payment logs also carry `paymentAttemptId` and `txRef`.
- Levels: `error` needs a human, `warn` is degraded but working (`DEGRADED_AUTH`, stale attempt), `info` is normal, `debug` is off in production.
- Redaction list is configured and tested (see `security.md`).
- Sentry on the server, tagged with release and environment. Never send secrets or personal data.
- `ARCHITECTURE.md` includes a worked trace answering "What happened to this user's payment at 3:14pm?" using real log lines from a test payment. Host log retention is short, so save a sample trace file in `docs/`.

---

## 11. Reject if

- [ ] A route handler contains business logic or imports Prisma.
- [ ] A service touches `req`, `res`, or calls Prisma directly.
- [ ] A route has no declared minimum role or no Zod schema, or is missing from the route table.
- [ ] Middleware order differs from section 3, or the webhook route parses JSON before verifying.
- [ ] Anything reads `process.env` outside `config/env.ts`.
- [ ] A service uses `new Date()` or `Date.now()`.
- [ ] An error response is not the envelope, has a stack/SQL/provider text, or uses an invented code.
- [ ] A conflict from a unique constraint surfaces as `500`.
- [ ] Slow or unreliable work (push, email, webhook processing, renewal) runs inside a request.
- [ ] A job is not idempotent, has no deterministic id where duplicates are possible, or is enqueued before the commit.
- [ ] A job can lose its failure silently (no retry, no failed set).
- [ ] State lives in a JavaScript variable that should be in Redis.
- [ ] Something on the never-cache list is cached, a cached value has no TTL, or invalidation scans keys.
- [ ] `CACHE_ENABLED=false` changes behavior other than speed.
- [ ] A shift or swap write happens without its activity event in the same transaction.
- [ ] Two managers can both approve the same swap.
- [ ] A request log lacks `requestId`, or a log or Sentry event holds a secret.
- [ ] You added a route, field, queue, env variable, or error code that is not in the PRD without approval.
