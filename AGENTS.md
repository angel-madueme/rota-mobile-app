# AGENTS.md: Rota Mobile App

| | |
|---|---|
| Version | 2.28 (last reconciled on 2026-12-16 for the items in PRD Appendix C v1.22; full audit against the PRD pending) |
| Applies to | Every coding agent on this repo (Antigravity, OpenCode, or any other) |

| Owner | Angel |
| Read time | About 10 minutes. Read all of it at the start of every session |

This file tells you **how to work** on this repo. The PRD tells you **what to build**. If they disagree, stop and ask (section 1).

---

## 1. Read this first

### 1.1 Reading order

1. This file.
2. `docs/PRD.md`. Read the sections that cover the task. Read section 9 (billing) and section 12 (backend standard) in full before touching money or infrastructure.
3. The matching file in `.agents/rules/` (section 18 lists them).
4. The matching skill in `.agents/skills/` if the task is on the skill list (section 18).
5. `docs/design-system/` and `.agents/rules/design-system.md` before building any screen.

### 1.2 Who wins

| Question | Source that wins |
|---|---|
| What to build, behavior, numbers, API, data model | `docs/PRD.md` |
| How to work, what is forbidden, how to report | This file |
| Detail for one area | The matching rules file |
| Step-by-step method for a hard job | The matching skill |
| Colors, type, spacing, components, themes | `docs/design-system/` |

If two sources disagree, **stop and ask Angel before writing code.** Quote both lines. Do not pick one yourself. Never edit the PRD or this file on your own. Propose the change and wait for approval.

### 1.3 The one rule behind all rules

**Never guess.** If something is unclear, missing, or contradictory, ask. A short question costs minutes. A wrong guess in billing, auth, or permissions costs days.

---

## 2. What Rota is

Rota is a shift scheduling app for small teams such as restaurants, clinics, and retail stores. An Owner creates a team, invites staff, and publishes shifts. Staff see their shifts, request swaps, and get notified. Teams pay a monthly subscription by plan and by seat.

- **Roles:** Owner, Manager, Staff (PRD section 2).
- **Platform:** Android only. React Native with Expo. No iOS work.
- **Backend:** Node.js, Express, Prisma, PostgreSQL, Redis, BullMQ.
- **Why it exists:** it is a production-grade project that must **prove** authentication, money, notifications, and data correctness. Every hard part needs a test, a log, or a report as evidence. Code that works but cannot be proven is not done.
- **Builder context:** Angel is learning mobile for the first time and must be able to explain every line. Write clear code, short functions, and comments that explain **why**.

---

## 3. Non-negotiables

These apply to every task. Each has an ID so rules files and reviews can point to it. Breaking one is a bug, even if the feature works.

| ID | Rule |
|---|---|
| N-01 | **Never trust the client.** Identity, role, team scope, price, seat limits, and payment results are decided on the server. The app only displays what the server allows. |
| N-02 | **Money is whole integers in cents.** No floats, no decimals, anywhere: code, database, API. The only decimal conversion is at the Flutterwave boundary, covered by a test. |
| N-03 | **No secrets in the repo or the app.** Config comes from environment variables. The only `EXPO_PUBLIC_` variables allowed are `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_SENTRY_DSN`. |
| N-04 | **Validate every input with Zod** on the server: body, query, and path params. Unknown fields are rejected. |
| N-05 | **Team isolation.** Every query on team data is scoped by the team id from the verified membership. Repository functions require `teamId`. A non-member or another team's resource gets `404`, never `403`. |
| N-06 | **Roles are enforced on the server.** Hiding a button in the app is cosmetic. |
| N-07 | **The server decides that a payment succeeded**, only from a verified webhook (`verif-hash` header checked in constant time, duplicate events ignored) processed by a background job that re-verifies the transaction with the provider endpoint. The app never reports success and never sends an amount. |
| N-08 | **Idempotency everywhere money moves.** Payment-initiating requests need an `Idempotency-Key`. Webhook events are stored with a unique provider event id. The same key or event never produces a second effect. |
| N-09 | **The ledger is append-only.** Never update or delete a ledger row. Corrections are new rows. |
| N-10 | **Tokens live only in `expo-secure-store`.** Access tokens last 15 minutes. Refresh tokens are random, stored hashed, and rotated on every use. Reuse revokes the whole family. |
| N-11 | **Slow or unreliable work runs in background jobs**: push, email, webhook processing, renewals. Never inside the request that triggered it. |
| N-12 | **Redis, not memory.** Rate limits, locks, and caches live in Redis. Never in a JavaScript object. |
| N-13 | **Never cache** subscription status, plan, seat limit, seat counts, payment status, ledger, webhook events, idempotency records, sessions, tokens, roles, permissions, or settings. Everything cached has a TTL and explicit invalidation. |
| N-14 | **Time is UTC in storage.** Pass the clock into functions that need "now" so tests control time. Display in the team time zone (D-14). |
| N-15 | **Design system only.** Screens use design system tokens and components. No hard-coded colors, font sizes, or spacing. |
| N-16 | **Do not invent scope.** If a feature, field, endpoint, or screen is not in the PRD, do not build it. Ask. |
| N-17 | **Verify before you claim.** Run the code. Run the tests. Show real output. Never say "done" or "this works" without proof (section 14.3). |
| N-18 | **Spikes first.** Anything marked SPIKE in the PRD is unproven. Do not build on its assumption until the spike is proven or Angel approves the fallback. |
| N-19 | **Angel writes his own learning log and posts.** Never write `docs/LEARNING-LOG.md` entries, LinkedIn posts, or the demo script as if they were his. |
| N-20 | **Never silently change a locked decision.** Locked decisions are PRD section 3 (D-01 to D-20). A change needs Angel's approval and a decision record. |
| N-21 | **Never discard working tree changes or touch learning log.** Never run `git checkout`, `git restore`, `git reset`, `git clean`, or `git stash` without Angel's explicit permission. `docs/LEARNING-LOG.md` belongs exclusively to Angel: never run any git command that modifies, restores, or changes it. |

---

## 4. Locked decisions you will be tempted to break

The full list is PRD section 3. These are the ones agents most often get wrong.

| Temptation | Rule |
|---|---|
| "SQLite is simpler" | PostgreSQL. D-05. |
| "Resend or SendGrid for email" | Nodemailer over SMTP. D-06. |
| "Stripe or Paystack for payments" | Flutterwave, test mode, USD cents. D-07. |
| "Add Google sign-in" | Email and password (magic link sign-in removed from login UI under decision 0028). D-08. |
| "Use Upstash for Redis" | Hosted Redis on Railway or Render Key Value. D-11. |
| "Add a draft state for shifts" | Shifts publish on create. D-13. |
| "Show shifts in the user's time zone" | Show in the team time zone. D-14. |
| "Refund the difference on a downgrade" | No refunds. D-16. |
| "A plan upgrade always costs more" | False with this price table. Compare real prices. D-19. |
| "Skip the Owner when counting seats" | The Owner counts, and so do pending invites. D-20. Use the `OWNER_COUNTS_AS_SEAT` constant. |
| "Let Managers invite people" | Only the Owner invites. D-02. |
| "Build the language switcher fully" | The setting syncs. Only English ships. D-18. |
| "Starter can buy extra seats" | Starter is a hard cap of 5. D-09. |
| "Let a new team use the app before paying" | `PENDING_PAYMENT` until the first checkout succeeds. D-17. |

### Full decision index

PRD section 3 has the reasons. Do not reopen any of these without a decision record.

| ID | Decision |
|---|---|
| D-01 | One Owner per team. No ownership transfer |
| D-02 | Only the Owner invites and changes roles |
| D-03 | Managers can delete shifts. Staff cannot |
| D-04 | Monorepo `rota-mobile-app` with `/app`, `/server`, `/docs`, `/load-tests` |
| D-05 | Node, TypeScript, Express, Prisma, PostgreSQL. Not SQLite |
| D-06 | Nodemailer over SMTP. Not Resend |
| D-07 | Flutterwave test mode, USD cents (SPIKE S1) |
| D-08 | Email and password (magic link sign-in removed from login UI under decision 0028). No Google sign-in |
| D-09 | "Up to N seats" means N included seats. Extra seats on Team and Business only. Starter is a hard cap of 5 |
| D-10 | Global DB plus two shard DBs routed by hash of `team_id` |
| D-11 | Hosted Redis (Railway or Render Key Value), not Upstash |
| D-12 | All brief Stretch items are out of scope |
| D-13 | Shifts publish on create. No draft state |
| D-14 | Shifts display in the team time zone. The user's time zone is for quiet hours only |
| D-15 | Fixed 30-day billing periods, whole UTC days |
| D-16 | No refunds. Anything that does not raise the price takes effect at period end |
| D-17 | A new team must finish its first checkout before it is active |
| D-18 | Language setting syncs. Only English ships |
| D-19 | Price-direction rule: a higher price applies now, equal or lower waits for period end |
| D-20 | Every active member counts as a seat, Owner included. Pending invites count too |

---

## 5. Tech stack (locked)

### 5.1 Stack

**Mobile (`/app`)**: React Native, Expo, Expo Router, TypeScript, TanStack Query (with async persister), Zustand, FlashList, `expo-secure-store`, `expo-notifications`, `expo-web-browser`, `expo-linking`, `react-native-svg`, `lucide-react-native`, Sentry for React Native, EAS Build (Android development build).

**Backend (`/server`)**: Node.js, TypeScript, Express, Prisma (two generated clients: global and shard), PostgreSQL, Redis via `ioredis`, BullMQ, Zod, Pino, Sentry for Node, Nodemailer, Vitest, Supertest, k6.

**Hosting**: backend on Render (root directory `/server`), Redis on Railway or Render Key Value, databases: native PostgreSQL locally, hosted provider chosen at deploy.

### 5.2 Not allowed

Expo Go for push testing (use the development build). Ejecting or bare workflow. Redux or MobX. AsyncStorage for tokens. SQLite. Resend. Stripe. Google sign-in. Upstash. In-memory rate limiters. Any ORM besides Prisma. Any second HTTP framework besides Express. Any UI kit that bypasses the design system.

### 5.3 Dependency policy

- Packages listed in 5.1 are pre-approved. Helpers for them are pre-approved too: `@tanstack/react-query-persist-client`, `@tanstack/query-async-storage-persister`, `@react-native-async-storage/async-storage` (for the query cache only, never tokens), `expo-device`, `expo-constants`, `pino-http`, `helmet`, `cors`, `nanoid`, `bcrypt`, `jsonwebtoken`, `expo-server-sdk`, `expo-crypto`, `@react-native-community/netinfo`, `luxon` (and `@types/luxon`), `tsx`, `eslint`, `prettier`, `@types/*`, `cross-env`, `expo-font` (for the design system's bundled fonts).
- **Any other package needs Angel's approval.** Give: package name, why, the lighter alternative you rejected, and weekly downloads and last release date from the registry.
- If `bcrypt` fails to install on Windows, ask before switching to `bcryptjs`.
- Flutterwave calls go through the `PaymentProvider` adapter using `fetch`. Use an official SDK only if SPIKE S1 shows it is needed, and ask first.

### 5.4 Version pinning (fill in during Milestone 0)

Do not guess versions. Check current docs, install, then record exact versions here and in a decision record.

| Item | Pinned version | Date checked |
|---|---|---|
| Node.js | v24.16.0 | 2026-10-19 |
| Expo SDK | 58.0.14 | 2026-10-19 |
| React Native | 0.88.0 | 2026-10-19 |
| Prisma | 6.19.3 | 2026-10-19 |
| BullMQ | | |
| TanStack Query | | |

---

## 6. Repo layout and document map

```
rota-mobile-app/
  AGENTS.md                 this file
  README.md                 Angel and you
  .agents/rules/            9 rules files (section 18)
  .agents/skills/           8 skill folders (section 18)
  docs/
    PRD.md                  the product source of truth
    design-system/          Angel's design system
    decisions/              decision records (you write, Angel approves)
    ARCHITECTURE.md  STATE.md  SECURITY.md  SHARDING.md     you write
    LEARNING-LOG.md         Angel only (N-19)
    load-test-report.md  test-results.md                   you write from real output
  app/                      Expo app
  server/                   Express API
    prisma/global/  prisma/shard/
    src/ config middleware lib jobs modules routes
  load-tests/               k6 scripts
```

**Who writes what**

| File | Author |
|---|---|
| Code, tests, `ARCHITECTURE.md`, `STATE.md`, `SECURITY.md`, `SHARDING.md`, load and test reports | You, from real results |
| `LEARNING-LOG.md`, LinkedIn posts, demo script | Angel |
| `docs/PRD.md`, `AGENTS.md`, rules, skills | Angel approves every change |
| `docs/design-system/` | Angel |
| `docs/design-reference/` | Angel, for the agent's own reference. Never stage, commit or push it. It is gitignored. |

---

## 7. Backend architecture rules

Detail lives in `.agents/rules/backend-architecture.md`. These are the rules you must never forget.

### 7.1 Layers

`routes` (HTTP only) calls `service` (business logic) calls `repository` (database only).

- Routes parse and validate input, call one service function, and shape the response. No business logic, no Prisma.
- Services hold the rules. They take plain arguments (including `now: Date` and `teamId`), never `req` or `res`.
- Repositories are the only code that touches Prisma. Every repository function for team data takes `teamId` as a required argument (N-05).
- Pure logic (proration, price comparison, cursor encoding, quiet hours) lives in pure functions with no I/O, so tests can run them without a database.

### 7.2 Middleware order

The order matters. Do not rearrange it.

1. Request id (generate one, return it in the `X-Request-Id` response header on every response).
2. `pino-http` request logging (with the request id).
3. `helmet` and `cors`.
4. IP rate limit (Redis).
5. **The webhook route, mounted before general middleware.** Verifies the `verif-hash` header in constant time. Webhook processing does not trust payload fields: the background job always re-verifies with the provider's verify endpoint, and duplicate events are ignored.
6. `express.json()` with a small body size limit.
7. Authentication: verify the access token, then check the Redis revocation set. If Redis is down here, **fail open** and log `DEGRADED_AUTH` as a warning (it is not an error code).
8. Team context: load the membership from the global DB. No membership means `404`.
9. Team status gate, enforced here and not in the app: a `PENDING_PAYMENT` team (D-17) lets the Owner reach only billing routes. A `RESTRICTED` team blocks every write route except billing (PRD 9.8: no shift create, edit or delete, no invites, no swap approvals), while reads and the offline cache still work. Blocked requests get `TEAM_RESTRICTED` (402). `PAST_DUE` (the grace period) works normally.
10. Role check.
11. Zod validation (body, query, params).
12. Handler.
13. Error handler (last).

Behind Render, set `trust proxy` so the IP rate limit sees real client IPs.

### 7.3 Ids, time, and pagination

- Ids are generated with `nanoid` in the application, not by the database.
- Timestamps are `timestamp(3)`, stored in UTC.
- Feeds use cursor pagination on `(created_at, id)`, never offset. The cursor is opaque to the client (encoded), and the query uses a row comparison with a matching composite index.
- Always fetch `limit + 1` rows to know whether there is a next page.

### 7.4 Transactions and locks

- Wrap multi-step writes in a transaction. A transaction cannot span the global DB and a shard (no cross-DB FKs or transactions, PRD section 10). Design those flows as "write A, then write B, with a retry-safe job or a reconciler if B fails".
- Anything that changes a team's subscription takes the **team row lock** (`SELECT ... FOR UPDATE` on the team row) first.
- Only one `INITIATED` payment attempt per team exists at a time (unique partial index). Do not work around it.

### 7.5 Caching and read routing

- Use the shared cache helper (cache-aside with TTL). Never call Redis `get` and `set` for cache directly in services.
- The calendar cache uses a version counter. A write bumps the counter, which invalidates every cached page for that team at once.
- Respect the never-cache list (N-13).
- `CACHE_ENABLED=false` must make the whole system work identically, only slower. Tests rely on it.
- Reads may use the read client. After a user writes, set `ryow:<userId>` in Redis for 5 seconds. While it exists, that user's reads use the write client (read-your-own-writes).

### 7.6 Background jobs

- Queues: `notifications`, `emails`, `webhooks`, `billing`, `maintenance`. Workers run inside the web process when `RUN_WORKERS=true`.
- Every job is idempotent: running it twice has the same effect as once.
- Jobs retry 5 times with exponential backoff starting at 5 seconds. Jobs that exhaust retries stay in the failed set, which `jobs:failed` lists. Job ids are deterministic (for example `webhook:<eventId>`; if the pinned BullMQ rejects colons or integer-like ids, use `webhook-<eventId>` and record it).
- Jobs receive ids, not whole objects, and reload fresh data.

### 7.7 Errors

- All routes live under `/api/v1`. Responses use the envelope `{ data }` or `{ error: { code, message } }`, and carry `X-Request-Id`. Money fields in JSON end in `Cents`.
- Throw typed app errors from services. Only the error handler turns them into HTTP responses.
- Use only the error codes in PRD section 11 and the two in test table 9.4. Do not invent a code. If you think one is missing, ask. The list: `VALIDATION_ERROR` (400), `UNAUTHENTICATED` (401), `TOKEN_REUSED` (401), `FORBIDDEN` (403), `EMAIL_NOT_VERIFIED` (403), `NOT_FOUND` (404), `SEAT_LIMIT_REACHED` (409), `SHIFT_OVERLAP` (409), `ALREADY_RESOLVED` (409), `SWAP_NOT_ACCEPTED` (409, the target has not accepted yet), `REQUEST_IN_PROGRESS` (409), `PAYMENT_IN_PROGRESS` (409), `PLAN_NO_EXTRA_SEATS` (409), `SEATS_EXCEED_TARGET` (409), `TOKEN_USED` (410), `IDEMPOTENCY_KEY_REUSED` (422), `RATE_LIMITED` (429), `TEAM_RESTRICTED` (402), `INTERNAL` (500). `DEGRADED_AUTH` is a log warning only.
- Never return a stack trace, SQL, or provider response body to the client.

---

## 8. Database and sharding rules

Detail lives in `.agents/rules/database-and-sharding.md`.

- **Two kinds of database, three Prisma connections (global, shard 0, shard 1), each with a write and a read client.** The global DB holds identity, memberships, invites, billing, ledger, devices, settings, tokens, webhook events, and idempotency records. Two shard DBs hold `shifts`, `swap_requests`, and `activity_events`.
- Shard routing is `shardIndex = hash(teamId) mod SHARD_COUNT`. The result is **stored on the team row** and read from there. Never recompute it ad hoc in a handler, and never change `SHARD_COUNT` on a live database without a decision record.
- Get a shard client only through `getShardClient`. Never import a shard Prisma client directly into a service.
- Shard tables store `teamId`, but have **no foreign keys** to global tables. Referential checks happen in the service.
- Migrations: separate Prisma schemas for global and shard. `db:migrate:all` runs the global migration and every shard. Use the direct connection strings (`DIRECT_URL`, `SHARD_n_DIRECT_URL`) for migrations and the pooled strings for the app.
- The ledger has a **database trigger** that blocks `UPDATE` and `DELETE`. Never disable it, even in tests. Tests use a fresh database when they need a clean slate.
- Every new query that serves a list needs an index, and the PR description must say which index and show `EXPLAIN ANALYZE` for the feed query (PRD FR-FEED-02).
- Seed data for the 10,000-record feed test comes from `db:seed`. Do not hand-write bulk SQL in migrations.

---

## 9. Money and billing rules

Detail lives in `.agents/rules/money-and-billing.md` and the `proration-engine` and `ledger-and-subscription-state` skills. Read PRD section 9 in full first.

### 9.1 Plans and constants

Plans live in one file, `plans.ts`, and nowhere else. Never write a price or seat number in any other file.

| Plan | Price | Included seats | Extra seat |
|---|---|---|---|
| Starter | 2000 cents | 5 | Not allowed (`PLAN_NO_EXTRA_SEATS`) |
| Team | 5000 cents | 15 | 300 cents |
| Business | 12000 cents | 40 | 200 cents |

- Platform cap: 200 seats.
- Billing periods are fixed 30 days, in whole UTC days.
- `MIN_CHARGE_CENTS` is 100. A charge below it becomes a `CARRY_FORWARD` ledger row instead.
- The Owner counts as a seat (`OWNER_COUNTS_AS_SEAT`, D-20).

### 9.2 The formulas

- `monthly = base + max(0, seatLimit - included) * extraSeatPrice`
- `credit = floor(oldMonthly * daysLeft / 30)`
- `cost = floor(newMonthly * daysLeft / 30)`
- `chargeNow = cost - credit`

All of it is whole integers with `floor`. Never use floats, `Math.round`, or `toFixed`.

### 9.3 The price-direction rule (D-19)

Compare **real monthly prices**, never plan names.

- New monthly price **higher** than the current one: apply now and charge the prorated difference.
- New monthly price **equal or lower**: schedule it for the end of the period. No charge and no refund.
- One scheduled change at a time. A new request that collides with a scheduled one follows the PRD rule (section 9). Do not improvise.

The naive formula gives a negative charge when "Team with many extra seats" is moved to Business. That is exactly why this rule exists.

### 9.4 How a payment works

1. The app asks `POST /teams/:teamId/billing/quote` and shows the result. It sends a target plan and seat limit, **never an amount**.
2. On confirm it calls `POST /teams/:teamId/billing/changes` (Owner only) with an `Idempotency-Key` header (a UUID the app makes per attempt). The server recomputes the charge, creates one `INITIATED` attempt (team row lock), and returns the provider checkout URL.
3. The app opens the URL with `expo-web-browser`.
4. The provider sends a webhook. The webhook route verifies the `verif-hash` header with a constant-time check, stores the event with its unique id (ignoring duplicate events), enqueues a job, and answers `200` quickly.
5. The job re-verifies the transaction with the provider, then does a **conditional update** on the attempt, applies the change, and appends ledger rows, all in one transaction.
6. A reconciler job (every minute) re-enqueues webhook events that were stored but not processed after 60 seconds. Attempts expire after 30 minutes.
7. The app polls `GET /teams/:teamId/billing/attempts/:attemptId` for up to 2 minutes. It never decides success.

### 9.5 Rules

- All provider calls go through the `PaymentProvider` interface. Tests use the fake provider. Never call Flutterwave from a test.
- The subscription state can be **rebuilt from the ledger**. `billing:rebuild` must give the same answer as the live row. A test proves it.
- Renewal failure sets `PAST_DUE` and starts the 3-day grace period. The team works normally during grace. A daily job retries the charge once per day. The Owner is notified at the failure, one day later, and on the last day (push and email, through jobs). When grace ends unpaid the team becomes `RESTRICTED`. A successful payment at any time returns it to `ACTIVE`.
- A new team starts `PENDING_PAYMENT` and becomes `ACTIVE` only after its first checkout succeeds (D-17). The ledger records only real money.
- Pending invites count as seats (D-20).
- The proration function has a 17-case table test (PRD 9.4) and a property test. Any change to billing code must keep both green.
- If SPIKE S1 fails, the fallbacks are in PRD Q-03 and Q-04. Do not apply a fallback without Angel's approval and a decision record.
- SPIKE S1 passed and is recorded in `docs/decisions/0015-spike-s1-flutterwave.md` (Flutterwave v3 USD checkout, `verif-hash` constant-time header check plus mandatory transaction verify re-check, tokenized renewals with 3DS redirect, and 100-cent platform minimum rule Q-08). Keep all Flutterwave calls behind `PaymentProvider` using `fetch`.

---

## 10. Security rules

Detail lives in `.agents/rules/security.md` and the `auth-and-sessions` skill.

### 10.1 Auth

- Passwords: minimum 10 characters, hashed with `bcrypt` at cost 12. Never log or return a password or hash.
- Access token: JWT, 15 minutes, signed with `JWT_ACCESS_SECRET`.
- Refresh token: random bytes, stored **hashed**, rotated on every use, belongs to a family. Reuse of an old token returns `TOKEN_REUSED` (401) and revokes the whole family.
- Logout-all revokes every refresh family of the user and writes each session id to a Redis revocation set (TTL 15 minutes). The auth middleware checks it on every request.
- Email verification is required (FR-AUTH-07). Unverified users get `EMAIL_NOT_VERIFIED` (403) where the PRD says so.
- Magic link, reset, email verification, and invite tokens are single use, expire, and are stored hashed. A used one returns `TOKEN_USED` (410). Lifetimes: magic link 15 minutes, reset 30 minutes, email verification 24 hours, invite 7 days.
- Invites are bound to a **verified email**. Accepting with a different email fails.

### 10.2 Links

- Emails contain `https` links to landing pages on the API domain. Those pages open the app through the `rota://` scheme.
- Never put a raw `rota://` link in an email. Gmail does not linkify custom schemes.
- Reset and invite tokens in a URL are one-time. Do not log full URLs that contain them.

### 10.3 Rate limits

- Redis-backed, per IP and per user.
- On login, password reset, and payment routes the limiter must **fail closed** (Redis down means reject with `503`). Elsewhere it fails open.
- Exceeding a limit returns `RATE_LIMITED` (429).

### 10.4 Secrets and logging

- `.env` is gitignored. `.env.example` lists every variable name with an empty or fake value.
- The full list of server variables is PRD section 15.1. Do not add a variable without updating `.env.example` and asking Angel.
- `CARD_TOKEN_ENCRYPTION_KEY` encrypts stored card tokens. Card numbers are never stored, logged, or seen by the server.
- Logs must never contain: passwords, tokens, refresh tokens, magic link tokens, card data, the `Authorization` header, or full provider payloads. Configure Pino redaction and test it.
- Manual `EXPO_PUBLIC_` check (app): search `app/src` for `EXPO_PUBLIC_` and confirm only `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_SENTRY_DSN` exist and neither holds a secret (building an automated `audit:public-env` script is recorded as a follow-up in `docs/SECURITY.md`).

### 10.5 Threats

`SECURITY.md` must list at least 8 threats with the control for each and a test or evidence (PRD FR-SEC-06). Add to it as you build, not at the end.

---

## 11. Mobile rules

Detail lives in `.agents/rules/mobile-app.md`. Read `docs/design-system/` before any screen.

### 11.1 Structure and state

- Expo Router for navigation. Screens stay thin. Logic goes into hooks and `lib/`.
- **Server data** goes through TanStack Query only. No `useEffect` plus `fetch` plus `useState` for server data.
- **Client-only state** (the one tool, Zustand) holds things like the session in memory, UI flags, and the draft form state. Do not put server data into Zustand.
- Query keys come from one key factory. No string keys scattered around.
- Mutations that the PRD marks optimistic (swap actions, settings) must roll back on error and refetch on settle.
- Keep `STATE.md` current: for every piece of state, say where it lives and why.

### 11.2 Tokens and storage

- Tokens (access, refresh, and pending invite tokens) only in `expo-secure-store` (N-10). The access token may be copied into memory. Pending invites expire locally after 7 days (decision record 0040).
- The persisted query cache (AsyncStorage) holds only upcoming shifts for offline viewing, with "last updated". It never holds tokens, payment data, or other users' data. Clear it on logout.
- On a `401`, try one refresh. If refresh fails, clear the session and go to sign-in. Never loop.
- On `TOKEN_REUSED`, clear the session immediately.

### 11.3 UI

- Use design system tokens and components (N-15). If a needed token or component is missing, stop and ask Angel. Do not invent one.
- Every list and data screen has all four states: loading, empty, error (with retry), and end of list where it paginates (FR-UI-01).
- Lists use `FlashList` with stable keys. Infinite scroll must not fire duplicate requests when the user scrolls fast. Use TanStack Query's `fetchNextPage` guards (`hasNextPage`, `isFetchingNextPage`).
- Pull to refresh on the feed and the calendar.
- Money is displayed from integer cents using one formatting helper. Never divide by 100 and print a float elsewhere.
- Dates and times display in the **team time zone** (D-14).
- The design system is web files (CSS, React, HTML) and the app is React Native, so it is **ported, never imported**. How to port it, the two approved accessibility exceptions (AX-01 button, AX-02 field borders), fonts and icons that work offline, status display, and screen copy are in `.agents/rules/design-system.md`.

### 11.4 Platform

- Android only. Use an EAS **development build** for anything involving push, deep links, or secure store behavior. Expo Go is not used for push.
- Notification channels are created on Android at startup, one per notification type, so the type toggles work.
- Tapping a notification opens the exact screen with the right id (FR-PUSH-04). Handle cold start, background, and foreground.
- Deep links use `rota://`. Handle invite, reset, and magic link routes. SPIKE S3 must confirm that the HTTPS landing page opens the app.
- If Metro behaves strangely after changing env or config, run `npx expo start --clear` before assuming the code is wrong.
- Only `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_SENTRY_DSN` exist in the app. Nothing else.

---

## 12. Testing rules

Detail lives in `.agents/rules/testing.md`.

- Vitest and Supertest for the server. The app gets unit tests for pure logic and a written manual device checklist (PRD section 17).
- **A feature is not done without tests.** Money, auth, permissions, and team isolation need tests before they are called done.
- Required tests include, at minimum:
  - Proration: the 17-case table and the property test (for random sequences of price-raising changes in one period, the charges stay within 1 cent per change of the exact time-weighted cost, and no charge is ever negative).
  - Permissions: a Staff user calling a Manager or Owner route gets `403` (IQ-02).
  - Team isolation: a user from team A asking for team B's resource gets `404`.
  - Auth: refresh rotation, reuse detection and family revocation, logout-all, expired access token, unverified email.
  - Webhooks: bad signature rejected, duplicate event processed once, out-of-order events, provider re-verify failure.
  - Idempotency: same key and same body returns the same result, same key and different body returns `IDEMPOTENCY_KEY_REUSED` (422).
  - Ledger: update and delete are blocked by the trigger, and rebuild equals live state.
  - Feed: pagination with new events between pages and identical timestamps.
- Tests use the **fake `PaymentProvider`** and an injected clock. No real network, no real time.
- Test data stays isolated. Each test file creates its own teams and users. Tests do not depend on order.
- Run tests against a real PostgreSQL and Redis, not mocks of Prisma or ioredis. Tests run against the native local PostgreSQL and Redis in WSL2, no Docker required.
- Run a suite with `CACHE_ENABLED=false` and again with it on for the cache-sensitive tests.
- Do not delete, skip, or weaken a failing test to make it pass. Fix the code, or explain to Angel why the test is wrong.
- `test-results.md` is generated from real runs (N-17). Never write numbers into it by hand.
- Load tests (k6) live in `load-tests/`. The 200-user feed test and its report need real output (FR-SYS-09).

---

## 13. Observability and errors

- Pino JSON logs. Every request log includes: `requestId`, `userId` (if any), `teamId` (if any), route, status, duration. Job logs include the job name, id, and attempt.
- Log levels: `error` for things that need a human, `warn` for degraded but working (such as `DEGRADED_AUTH`), `info` for normal events, `debug` off in production.
- Sentry is set up on both server and app. The app must not send tokens or personal data. Check that `beforeSend` scrubs them.
- `GET /api/v1/health` needs no auth and checks the databases and Redis.
- Money events are logged with ids and cents, never card data.
- When something fails, the error you show Angel includes the `X-Request-Id` so it can be found in the logs.

---

## 14. Working with Angel

### 14.1 Working agreement

- Angel is a learner on mobile. Explain choices in plain words. When you use a new concept (deep link, secure store, development build), give two sentences on what it is and why we need it.
- Keep functions short and names clear. Comment **why**, not what.
- Work in small steps. One task, one branch, one pull request.
- Do not refactor unrelated code while doing a task. Mention it instead.
- When Angel is away, do not stop on small questions. Take the safest reading, write it at the top of your report, and carry on. **Stop** only when the decision cannot be undone and could go either way (a locked decision, a destructive command, spending money, a schema change that loses data).
- Plain language, no filler. Never use em dashes in documents you write for this repo.

### 14.2 Task protocol

For every task:

1. **Read**: this file, the PRD sections for the task, the rules file, the skill if listed, the design system for UI work.
2. **Restate**: in two or three lines, say what you will build, which requirement IDs it covers (for example `FR-BILL-03`), and what is out of scope.
3. **Check for conflicts and spikes**: if a requirement is marked SPIKE, or two sources disagree, stop and ask (N-18, section 1.2).
4. **Plan the files**: list the files you will create or change before you start. If the list is long (more than about 10 files), propose splitting the task.
5. **Write the tests first or alongside** for anything in section 12's required list.
6. **Build in small commits** using conventional commits (section 15).
7. **Verify** (14.3).
8. **Report** (14.3).

### 14.3 Verify before you claim, and the report format

You may not write "done", "works", "fixed", or "passes" unless you ran the thing and saw it. Run, read the output, then claim.

Run these before every report that touches code:

- `npm run check` from the repo root (typecheck, lint, tests for both packages).
- For server work, a real request against the running server (curl or the test suite) for each endpoint you touched.
- For app work, run it on the Android development build when the task involves native behavior. If you cannot (no device in your environment), say so clearly and give Angel exact steps to check it himself.

If a command fails, say it failed and show the error. Do not hide, shorten, or reword failures. If you could not run something, say "not run" and why.

**Report format** (use these headings every time):

1. **Done**: what now works, in plain words.
2. **Requirements covered**: FR ids.
3. **Changed files**: path and size or line count.
4. **Commands run and results**: the exact command and the real result (pass counts, errors).
5. **How Angel can verify manually**: numbered steps, with exact values.
6. **Deviations**: anything you did differently from the PRD or this file, and why. "None" if none.
7. **Questions and risks**: anything that needs Angel's decision.

---

## 15. Git and workflow

Detail lives in `.agents/rules/git-and-workflow.md`.

- Never commit directly to `main`. Work on a branch named `type/short-name`, for example `feat/proration-engine`.
- Conventional commits: `feat:`, `fix:`, `test:`, `docs:`, `refactor:`, `chore:`. Small and focused. The message says what and why.
- Open a pull request for each branch. The PR description lists: requirement ids, what changed, the verification output (14.3), and anything Angel should look at closely.
- **You never merge.** Angel reviews and merges.
- Never force-push a shared branch. Never rewrite history that Angel has pulled.
- Never commit `.env`, keys, tokens, build outputs, `node_modules`, or large generated files.
- Decision records go in `docs/decisions/NNNN-title.md` (context, options, decision, consequences). Write one for every change to a locked decision, every pinned version, and every non-trivial architecture choice. Angel approves them.
- Database migrations are committed with the code that needs them. Never edit a migration that has been applied. Add a new one.

### 15.1 Agent environment and safety rules

- **Environment files (`.env`):** Never open, view, cat, or print `server/.env` or any other `.env` file. To check whether a variable is set, use a command that prints only "set" or "not set" (see [.agents/rules/security.md section 9](file:///c:/Users/AngelMadueme/Desktop/Rota-mobile-app/.agents/rules/security.md)).
- **System and network configuration:** Never edit system config files, WSL settings, or network settings. If a service is down (for example Redis), report it to the owner and stop. Redis tests need an open Ubuntu terminal window with the service started (`sudo service redis-server start`).
- **Background processes:** Do not leave background tasks or processes running after the work ends. Cancel anything you started (see [.agents/rules/git-and-workflow.md section 10](file:///c:/Users/AngelMadueme/Desktop/Rota-mobile-app/.agents/rules/git-and-workflow.md)).
- **Git discard commands and learning log:** Never run `git checkout`, `git restore`, `git reset`, `git clean`, or `git stash` without Angel's explicit permission. If a file looks wrong, report it instead of fixing it. `docs/LEARNING-LOG.md` belongs exclusively to Angel: never run any git command or edit that modifies, restores, or touches it.

---

## 16. Environment and commands

Angel develops on **Windows** with a physical Android phone.

- Use commands that work in PowerShell and Git Bash. Avoid Linux-only commands in scripts. Use `cross-env` for environment variables in npm scripts.
- Paths in scripts use forward slashes or `path.join`.
- If a native dependency fails on Windows, report the exact error and ask before swapping packages.
- The phone reaches the dev server over the local network. Give Angel the exact steps and the `EXPO_PUBLIC_API_URL` value to use.

### 16.1 Scripts that must exist

| Where | Scripts |
|---|---|
| `server/` | `dev`, `build`, `start`, `test`, `typecheck`, `lint`, `db:migrate:all`, `db:generate`, `db:seed`, `billing:rebuild`, `jobs:failed` |
| `app/` | `start`, `android`, `build:dev`, `typecheck`, `lint`, `test` |
| root | `check` (runs typecheck, lint, and tests for both packages) |

If a script is missing when you need it, create it as part of the task and say so in the report.

### 16.2 Environment variables

The server variables are listed in PRD section 15.1 and mirrored in `.env.example`. Never print a secret value in a report. Say "set" or "not set".

**Server:** `NODE_ENV`, `PORT`, `PUBLIC_BASE_URL`, `APP_SCHEME`, `DATABASE_URL`, `DIRECT_URL`, `DATABASE_READ_URL`, `SHARD_0_URL`, `SHARD_0_DIRECT_URL`, `SHARD_0_READ_URL`, `SHARD_1_URL`, `SHARD_1_DIRECT_URL`, `SHARD_1_READ_URL`, `SHARD_COUNT`, `REDIS_URL`, `JWT_ACCESS_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `FLUTTERWAVE_PUBLIC_KEY`, `FLUTTERWAVE_SECRET_KEY`, `FLUTTERWAVE_WEBHOOK_SECRET_HASH`, `CARD_TOKEN_ENCRYPTION_KEY`, `EXPO_ACCESS_TOKEN`, `SENTRY_DSN`, `RUN_WORKERS`, `CACHE_ENABLED`.

**App:** only `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_SENTRY_DSN`.

If this list and PRD 15.1 ever differ, the PRD wins and you tell Angel.

Both `server/.env.example` and `app/.env.example` must be kept easy to read for beginners: variables are grouped by purpose with a short title line above each group, one plain sentence explaining what the group is for and the milestone when it is first needed, one blank line between groups, using `#` comments without em dashes. The top comment notes that `.env` is gitignored and contains no real secrets.

---

## 17. Definition of done and forbidden list

### 17.1 Definition of done

A task is done only when **all** are true:

- Behavior matches the PRD requirement ids you named.
- Tests for it exist and pass (section 12).
- `npm run check` passes.
- You verified it by running it (14.3).
- No hard-coded secrets, prices, colors, or spacing.
- New env variables are in `.env.example` and approved.
- Docs that you own are updated (`ARCHITECTURE.md`, `STATE.md`, `SECURITY.md`, `SHARDING.md` as relevant).
- The report is written in the format above.

### 17.2 Forbidden

- Guessing instead of asking.
- Editing the PRD, this file, rules, or skills without approval.
- Merging, force-pushing, or committing to `main`.
- Disabling, skipping, or deleting tests to get green.
- Disabling the ledger trigger, the revocation check, rate limits, or signature verification, even "temporarily".
- Real Flutterwave calls from tests, or real card data anywhere.
- Writing Angel's learning log, posts, or demo script (N-19).
- Claiming results you did not see (N-17).
- Adding a dependency outside the approved list without approval (5.3).
- Building features, fields, or screens not in the PRD (N-16).
- Using `any` or `@ts-ignore` to silence a real type problem. If unavoidable, explain in a comment and the report.

---

## 18. Rules and skills index

Read the matching file before you start work in that area.

### 18.1 Rules (`.agents/rules/`)

| File | Covers |
|---|---|
| `security.md` | Auth, tokens, links, rate limits, secrets, logging, threats |
| `money-and-billing.md` | Cents, plans, proration, D-19, ledger, grace period |
| `backend-architecture.md` | Layers, middleware order, errors, jobs, caching |
| `database-and-sharding.md` | Global and shard DBs, routing, migrations, indexes, read routing |
| `mobile-app.md` | Expo, state, storage, offline, notifications, deep links |
| `testing.md` | Required tests, fakes, clocks, load tests, evidence |
| `git-and-workflow.md` | Branches, commits, PRs, decision records, reports |
| `docs-and-communication.md` | Who writes which doc, report style, README and delivery docs |
| `design-system.md` | Porting the design system to React Native, locked colors and approved exceptions, fonts and icons offline, status display, screen copy, accessibility |

### 18.2 Skills (`.agents/skills/`)

| Skill | Use it when |
|---|---|
| `proration-engine` | Writing or changing plan, seat, or proration logic |
| `auth-and-sessions` | Sign-up, login, refresh rotation, logout-all, verification |
| `webhooks-and-idempotency` | Webhook route, event store, jobs, idempotency keys |
| `ledger-and-subscription-state` | Ledger rows, subscription state, rebuild, grace period |
| `cursor-feed` | Activity feed, cursor pagination, indexes, `EXPLAIN ANALYZE` |
| `push-notifications` | Token registration, send jobs, quiet hours, tap routing |
| `sharding-and-read-routing` | Shard client, routing, read and write clients, ryow |
| `deep-links-and-landing-pages` | HTTPS landing pages, `rota://`, invite and reset flows |

If a rules file or skill you need does not exist yet, say so and continue using the PRD and this file. Do not invent one.

---

## 19. Spikes and milestones

Milestones M0 to M7 are in PRD section 18. Work in order. Do not start a milestone until the one before it has its exit note and Angel has said go.

| Milestone | Theme |
|---|---|
| M0 | Foundations and spikes |
| M1 | Auth |
| M2 | Teams, roles, invites, permissions |
| M3 | Shifts, swaps, feed |
| M4 | Settings, push, jobs |
| M5 | Billing |
| M6 | Backend standard proof (pooling, routing, sharding doc, caching, k6) |
| M7 | Hardening and delivery |

### Spikes (Milestone 0)

| Spike | Question | If it fails |
|---|---|---|
| S1 | Flutterwave: does test mode support USD, what is the minimum charge, do tokenized renewals work, how is the webhook signature checked? | Stop. Report. Angel decides the fallback. |
| S2 | Does Expo push work with FCM credentials on the development build? | Stop. Report. |
| S3 | Does an HTTPS landing page open the app through `rota://`? | Stop. Report. |
| S4 | Do two Prisma clients (global and shard) generate and work side by side? | Stop. Report. |

A spike ends with a short written report in `docs/decisions/` with what you tried, what you saw (real output), and what it means for the PRD. A spike is a throwaway proof, not production code. Do not build on a spike's result until Angel approves it.

---

## 20. Glossary

| Term | Meaning |
|---|---|
| Seat | One member of a team who counts against the seat limit. The Owner counts. |
| Seat limit | The number of seats a team has paid for (included seats plus extra seats). |
| Proration | Charging or crediting for the unused part of a 30-day period when the plan or seats change. |
| Ledger | The append-only table of every money movement. State can be rebuilt from it. |
| Webhook | A call from the payment provider to our server to tell us something happened. |
| Idempotency | Doing the same request twice has the same effect as once. |
| Shard | One of the databases holding a slice of team data, chosen by team id. |
| Global DB | The database holding data that is not split by team. |
| Cursor | An opaque marker for "continue after this row" in a paginated list. |
| ryow | Read-your-own-writes: after a write, reads for that user use the write database for a short time. |
| Development build | A custom Android app built with EAS that supports native features Expo Go cannot. |
| Deep link | A link that opens a specific screen in the app. |
| Spike | A short, throwaway experiment to prove an unknown works. |
| Grace period | The 3 days after a failed payment before the team becomes restricted. |

---

## 21. Open questions

Two questions are still open. Until Angel decides otherwise, use the locked default in the PRD.

| ID | Question | Current default |
|---|---|---|
| Q-01 | Does "up to N seats" in the brief mean the included seats? | Yes, included seats (D-09). |
| Q-09 | Does the Owner count as a seat? | Yes (D-20). |

**Offline settings edits resolved (decision record 0006):** FR-OFF-01 says offline mode is read only except settings edits, which are optimistic, paused while offline and resumed on reconnect. All other writes stay disabled while offline (FR-SET-02, IQ-06).

Other defaults you will meet (PRD section 7): Q-02 platform cap of 200 seats; Q-03 and Q-04 depend on SPIKE S1; Q-05 grace is 3 days; Q-06 "urgent" means a shift starting within 12 hours; Q-07 a user can belong to several teams (the data model allows it, the UI shows one active team with a switcher in Settings); Q-08 minimum charge 100 cents. Follow the default and mention it in your report.

UI defaults the PRD does not set: the week starts on Monday and times show in 24-hour format. Neither is a setting (N-16). Mention them in the first report that uses them.

---

## 22. Changelog

| Version | Date | Change |
|---|---|---|
| 2.28 | 2026-12-16 | Last reconciled on 2026-12-16 for the items in PRD Appendix C v1.22 (full audit against the PRD pending). Marked SPIKE S1 as resolved per decision record 0015, replaced missing `audit:public-env` references with manual `EXPO_PUBLIC_` verification (follow-up in `docs/SECURITY.md`), and aligned auth login rate limit (10 min) and webhook `verif-hash` notes. |
| 2.24 | 2026-12-08 | Recorded Phase 23 member removal shard cleanup, in-process retry runner, `SWAP_CANCELLED` cause `MEMBER_REMOVED`, and versioned roster cache refinement (`rosterver:<teamId>`, `roster:<teamId>:v<version>`) in decision record 0049. |
| 2.23 | 2026-12-07 | Added Phase 21 shard lock order and contended transaction `maxWait`/`timeout` rules to `.agents/rules/database-and-sharding.md` section 4 and pointed to them from `.agents/rules/backend-architecture.md` section 4.1 (decision record 0048). |
| 2.22 | 2026-12-05 | Updated `.agents/rules/database-and-sharding.md` section 3 to explicitly allow parameterized tagged-template `$queryRaw` for row locks (`FOR UPDATE`) and transaction-scoped advisory locks (`pg_advisory_xact_lock`) alongside cursor comparisons, reflecting Phase 19 Shifts API concurrency locking (decision records 0046 and 0047). |
| 2.21 | 2026-12-02 | Added Milestone 2 member management routes (`PATCH` and `DELETE /api/v1/teams/:teamId/members/:userId`) with target membership `FOR UPDATE` locking, deferred `FR-TEAM-04` shift, swap, and activity cleanup to Milestone 3 (decision record 0042), and documented endpoints in `docs/API-CONTRACT.md` and `docs/PRD.md`. |
| 2.20 | 2026-12-02 | Updated unverified sign-up replacement behavior across `docs/PRD.md` (`FR-AUTH-01`, `FR-AUTH-07`), `docs/API-CONTRACT.md` §5.1, `docs/SECURITY.md`, `.agents/rules/security.md` §3, and `.agents/skills/auth-and-sessions/SKILL.md`, and recorded deferred Rule 2 open question plus accepted residual risk (decision record 0041). |
| 2.19 | 2026-12-01 | Documented pending invite storage in `expo-secure-store` (never `AsyncStorage`), 7-day local expiry, and Zustand invite flow state across `docs/PRD.md` §14.4, `.agents/rules/mobile-app.md`, and `AGENTS.md` §11.2 (decision record 0040). |
| 2.18 | 2026-11-30 | Documented `POST /api/v1/invites/preview`, `POST /api/v1/invites/accept`, and `GET /l/invite` landing route, added invite preview and accept rate limits and fail-closed `(503)` policy to `docs/PRD.md` §12.5 and `.agents/rules/security.md` §6, and deferred `FR-TEAM-02` copy invite link to Phase 18 (decision record 0039). |
| 2.17 | 2026-11-26 | Documented phased tab bar rollout (Team and Settings in Milestone 2; Schedule and Activity in Milestone 3) in `docs/PRD.md` §14.3 and `.agents/rules/design-system.md` §9 (decision record 0038). |
| 2.16 | 2026-11-26 | Added invite creation to the fail-closed (503) rate-limiter list in `.agents/rules/security.md` and `docs/PRD.md` §12.5, and implemented Phase 14 server invite endpoints (`POST`/`GET`/`DELETE /teams/:teamId/invites`) with `EmailQueue` dispatch and active-member `400 VALIDATION_ERROR` (decision record 0037). |
| 2.15 | 2026-11-26 | Updated .agents/rules/design-system.md section 9 to specify the curated time zone list in app/src/lib/timeZones.ts instead of Intl.supportedValuesOf (decision record 0036). |
| 2.14 | 2026-11-24 | Added Milestone 2 server core: Role enum, Membership and Invite tables, team context (requireTeamContext), role middleware (requireRole), and routes for POST /teams, GET /me, GET/PATCH /teams/:teamId, and GET /teams/:teamId/members with ACTIVE initial status (decision record 0035). |
| 2.13 | 2026-11-24 | Added router-walking route-table Zod validation test (FR-SEC-03) and auto-cleared rate limit banner on cooldown expiration across remaining auth screens (check-email, reset, signup, verify-email-needed). |
| 2.12 | 2026-11-24 | Relaxed milestone exit requirements for personal project: milestones close with a half-page exit note instead of per-requirement evidence matrices; tests, typecheck, and lint stay required (decision record 0034). |
| 2.11 | 2026-11-24 | Updated login rate limit window from 15 to 10 minutes (600s) and auto-cleared rate limit banner on cooldown expiration in login screen (decision record 0033). |
| 2.10 | 2026-11-23 | Reset login per-email rate limit counter on successful login so legitimate users are not locked out; added formatRetryAfter pure helper and updated login 429 countdown copy (decision record 0032). |
| 2.9 | 2026-11-23 | Added pure deep link token validation (parseTokenParam), dedicated +not-found handler, cold-start bootstrap guards, signed-in magic link non-redemption guard, token param stripping, and hardware back fallbacks (decision record 0031). |
| 2.8 | 2026-11-23 | Updated onboarding carousel to Designer Version: full-height illustration stage with SVG dot pattern, fitScale uniform scaling, AvatarSlot components, SwapIllustration (FR-SWAP-01/02) replacing offline mock, 34dp headline token with fit proof, and dedicated onboarding tint tokens (decision record 0030). |
| 2.7 | 2026-11-22 | Added cold-launch BrandMark, Splash component with 600ms hold time, 3-screen onboarding carousel (/onboarding) with swappable illustrations, and cold-start gate routing (decision record 0030). |
| 2.6 | 2026-11-21 | Added server-side password rule enforcement matching the app (length 10-128, uppercase, lowercase, number, symbol, and no whitespace anywhere), inline error on whitespace, and updated API contract (decision record 0029). |
| 2.5 | 2026-11-21 | Removed magic link sign-in toggle and TopAppBar from login UI, eliminated native stack headers, and unified single Lucide back arrow across all screens (decision record 0028). |
| 2.4 | 2026-11-21 | Added 5-rule password checklist on sign-up and reset, keyboard-aware scrolling, and single-header policy across auth screens (decision record 0027). |
| 2.3 | 2026-11-20 | Added POST /api/v1/auth/password-reset/check pre-flight endpoint and removed mailto: open email app button (decision record 0026). |
| 2.2 | 2026-11-19 | Remove class and deadline framing from the prose (lines 50 and 688). Facilitator questions Q-01 and Q-09 are owned by Angel. No requirement IDs or Brief tags changed. |
| 2.1 | 2026-11-12 | Added git discard safety rule to Section 3 (N-21) and Section 15.1: never run git checkout, restore, reset, clean, or stash without asking; docs/LEARNING-LOG.md belongs exclusively to Angel. |
| 2.0 | 2026-11-12 | Replaced Material Symbols Outlined font with Lucide icons (lucide-react-native and react-native-svg) in Section 5.1 (decision record 0025). |
| 1.9 | 2026-10-25 | Audited against PRD v1.4. Confirmed sign-up rate limit and token expiration handling. |
| 1.8 | 2026-10-21 | Added agent safety rules in Section 15.1 (forbidden .env inspection, system/WSL configuration lock, and mandatory background task cleanup) linked with security.md and git-and-workflow.md. |

| 1.7 | 2026-10-20 | Replaced stale FLUTTERWAVE_WEBHOOK_SECRET with FLUTTERWAVE_WEBHOOK_SECRET_HASH and added FLUTTERWAVE_PUBLIC_KEY in Section 16.2. |
| 1.6 | 2026-10-19 | Pinned Prisma to 6.19.3 in Section 5.4 (decision record 0013). Added grouped .env.example readability and formatting rules to Section 16.2. |
| 1.5 | 2026-10-19 | Pinned Node.js (v24.16.0), Expo SDK (58.0.14), and React Native (0.88.0). Added docs/design-reference/ protection note to Section 6. Clarified grace period notification offsets in decision record 0008. |
| 1.4 | 2026-10-18 | Provider-neutral PostgreSQL adopted (native local PostgreSQL for dev/test, hosted provider chosen at deploy, decision record 0001). Updated testing wording for native local PostgreSQL and WSL2 Redis. Resolved PRD gap decisions (0002-0008). Filename references stay "PRD.md". |
| 1.3 | 2026-10-17 | Added the ninth rules file, design-system.md, to the index and the repo layout. Pre-approved expo-font. Added the design system porting note to section 11.3, the design system rules file to the reading order, and the Monday and 24-hour UI defaults. |
| 1.2 | 2026-10-13 | Added the BullMQ custom job id note. |
| 1.1 | 2026-10-13 | Aligned with the rules files: corrected the reconciler description, team-scoped quote route, revocation set (session ids), `503` for fail-closed limits, job retry defaults, app test scope. Pre-approved `expo-crypto`, `@react-native-community/netinfo`, `luxon`. |
| 1.0 | 2026-10-13 | Audited against PRD v1.1. Fixed the error envelope, the team status gate, the property test wording, and added full decision, env var, error code, and milestone lists. |
| 0.9 | 2026-10-13 | First full draft, before audit. |
