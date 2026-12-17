# Rota Mobile App: Product Requirements Document

| | |
|---|---|
| Version | 1.24 (see Appendix C) |
| Owner | Angel |
| Project | Rota mobile app |
| Repo | `rota-mobile-app` (monorepo) |

| Source of truth | The project brief. Every requirement in it has an ID in Appendix A. |
| Status | Ready to build from |

---

## 0. How to read this document

This PRD is the single source of truth for the coding agent. If the agent is unsure, it reads this file. If this file does not answer the question, the agent asks Angel. It never guesses.

Rules for reading:

- Every requirement has an ID like `FR-AUTH-03`. IDs never change.
- `Brief:` tags point to the project brief item the requirement satisfies. Appendix A maps every brief item to PRD IDs.
- Priority is **M** (Must, core requirement for the first release) unless marked **S** (Should) or **X** (Out of scope). All Stretch items in the brief are X.
- Anything marked **LOCKED** is a decision. Do not reopen it without Angel.
- Anything marked **SPIKE** is an unverified assumption about a third-party service. Prove it in Milestone 0 before building on it.
- The design system lives in `docs/design-system/`. This PRD never defines colors, type, or spacing. It points to the design system.

---

## 1. Product summary

**Rota** is a shift scheduling app for small teams such as restaurants, clinics, and retail stores. An owner creates a team, invites staff, and publishes shifts. Staff see their shifts, request swaps, and get notified about changes. Businesses pay a monthly subscription priced by plan and by seat.

**What Rota must prove (to an employer):** the app handles authentication, money, notifications, and data that stays correct. The screens matter, but the main focus is whether the hard parts are provable and explainable.

**Primary platform:** Android (React Native with Expo). iOS is out of scope.

**Backend:** Node.js, Express, Prisma, PostgreSQL, Redis, BullMQ.

---

## 2. Roles

| Role | What they can do |
|---|---|
| **Owner** | Creates the team. Manages billing. Invites members. Changes roles. Removes members. Everything a Manager can do. |
| **Manager** | Creates, edits, and deletes shifts. Approves or rejects swaps. Views everything in the team. |
| **Staff** | Views the team schedule and their own shifts. Requests swaps for their own shifts. Cancels their own pending requests. Sets their own settings. |

Every user can also manage their own account and settings and see their own devices.

**LOCKED D-01:** A team has exactly one Owner in this version. Ownership transfer is out of scope.

**LOCKED D-02:** Only the Owner can invite members and change roles. Managers cannot invite. This follows the brief literally ("an owner invites a staff member").

**LOCKED D-03:** Managers can delete shifts (deleting is treated as editing). Staff cannot. The test in `FR-SEC-01` proves the Staff case.

---

## 3. Locked decisions

D-04 to D-18 were settled with Angel before drafting. D-19 and D-20 came out of the audit and stand as defaults until Angel decides otherwise. Reopening any decision needs a new decision record in `docs/decisions/`.

| ID | Decision | Why |
|---|---|---|
| D-04 | **Monorepo** named `rota-mobile-app` with `/app`, `/server`, `/docs`, `/load-tests`. | One README, one link for the repository, one place for the agent to read. |
| D-05 | **Backend stack:** Node.js, TypeScript, Express, Prisma, PostgreSQL. Not SQLite. | The task needs pooling, replicas, `EXPLAIN ANALYZE`, two databases, and safe concurrent writes. Local PostgreSQL for development and tests. The hosted provider is Neon PostgreSQL (serverless Postgres 18 in AWS Frankfurt), hosting three databases (`rota_global`, `rota_shard_0`, `rota_shard_1`) on one project via CREATE DATABASE, with pooled URLs for the app and direct URLs for migrations (decision records 0001, 0019). |
| D-06 | **Email:** Nodemailer over SMTP. Not Resend. | Resend only delivered to Angel's own address in his tests. Render free web services block outbound SMTP ports 25, 465 and 587. Hosted email needs an SMTP provider reachable on a port Render allows, or another route, decided at Milestone 1 (decision record 0018). |
| D-07 | **Payments:** Flutterwave in test mode, amounts in **USD cents**. | Flutterwave handles USD better than Paystack. Angel already built a Flutterwave flow. **SPIKE S1** confirms USD works in test mode. |
| D-08 | **Sign-in:** email and password (magic link sign-in removed from login UI under decision 0028). No Google sign-in. | Magic links reuse the email and deep-link plumbing that invites and reset already need. |
| D-09 | **Seats:** "Up to N" on a plan means N **included** seats. Extra seats cost extra on Team and Business only. Starter is a hard cap of 5. | Matches the plan table and the brief's own interview question. |
| D-10 | **Sharding:** a global database holds identity and billing. Two shard databases hold team operations data, routed by a hash of `team_id`. | Billing and seat limits stay atomic. Shard data (shifts, swaps, activity) is the high-volume part. |
| D-11 | **Redis** is a hosted instance (Railway or Render Key Value), not Upstash. | BullMQ polls constantly and burns through free-tier command limits on pay-per-command hosts. Note: Render Key Value has no disk persistence (in-memory only, noeviction policy); queued BullMQ jobs are lost across service restarts. Acceptable for M0 cache, but persistent Redis must be evaluated before Milestone 4 (decision record 0018). |
| D-12 | **All brief Stretch items are out of scope.** | Ship the required work first. |
| D-13 | **One shift = published on create.** There is no draft state. | The brief says owners "publish shifts" as one action. Draft states add scope. |
| D-14 | **Shifts display in the team's time zone.** The user's own time zone is used only for quiet hours and notification timing. | A restaurant shift happens at a place, not in a viewer's time zone. |
| D-15 | **Billing periods are fixed 30-day blocks.** Days left use whole UTC days. | Matches the brief's proration example exactly. |
| D-16 | **No refunds for partial periods. Anything that does not raise the price takes effect at the end of the period (see D-19).** | The brief states downgrades apply at period end, and refunding partial payments adds risk. |
| D-17 | **A new team must complete its first checkout before the team is active.** | The ledger only ever records real money. No unpaid active teams. |
| D-18 | **Language setting exists and syncs, but only English is supported in this version.** | The brief requires the setting. Full localization is out of scope. |
| D-19 | **Price-direction rule.** A change that raises the monthly price takes effect now and is prorated. A change that keeps or lowers the monthly price takes effect at the end of the period, with no charge and no refund. This covers plan changes and seat changes alike, and it looks at the real price, not the plan name. | With this price table, Team costs more than Business from 39 seats up. A plan "upgrade" can lower the price and a "downgrade" can raise it. A naive formula gives a negative charge. |
| D-20 | **Every active member counts as a seat, the Owner included.** Pending invites count too. | Matches "cannot invite a sixth person" on a 5-seat plan. |

---

## 4. Out of scope

- iOS builds and App Store or Play Store publishing.
- Google sign-in, Apple sign-in, SMS login.
- Web app or admin dashboard.
- Real-time updates over WebSockets (refetch on open and foreground is enough).
- Ownership transfer, multiple owners, account deletion.
- Draft shifts, recurring shifts, shift templates, time-off requests.
- Refunds on downgrade. The only refunds in this version are manual and recorded in the ledger by an admin script.
- Invoices, PDF receipts, tax handling, multi-currency.
- Localization beyond English.
- Anything marked Stretch in the brief.
- Non-engineering work, such as social posts and the demo. It is not done in this repo.

---

## 5. Tech stack (LOCKED)

Versions are pinned at Milestone 0 and written into `AGENTS.md`. Do not guess versions. Verify against current docs.

**Mobile (`/app`)**
- React Native with Expo, Expo Router for navigation
- TypeScript
- TanStack Query (server state), with its async persister for offline data
- Zustand (client state)
- FlashList for long lists
- `expo-secure-store` for tokens
- `expo-notifications` for push
- `expo-web-browser` for the payment checkout
- Sentry for React Native
- EAS Build for the Android development build

**Backend (`/server`)**
- Node.js, TypeScript, Express
- Prisma (two generated clients: one for the global database, one for the shards)
- PostgreSQL (pooled connection string for the app, direct string for migrations; locally both may be the same string)
- Redis (ioredis): hosted for the deployed app, WSL2 redis-server locally (decision record 0001)
- BullMQ for background jobs
- Zod for all validation
- Pino for logs, Sentry for errors
- Nodemailer for email
- Vitest and Supertest for tests
- k6 for load tests
- **Backend build command**: `npm install --include=dev && npm run db:generate:all && npm run build`. The build script compiles TypeScript, copies Prisma generated client assets to `dist/generated/`, and runs `verify:dist` to prevent runtime `ERR_MODULE_NOT_FOUND` crashes (decision record 0018).

**Hosting**
- Backend on Render free web service (root directory `/server`, Frankfurt region). Free-tier characteristics:
  - Instance sleeps after 15 minutes of inactivity (Render 5-second health checks do not prevent spin-down).
  - Wake-up on inbound request takes ~1 minute.
  - In-process BullMQ workers and cron do not run while asleep.
  - 750 free instance hours per month are shared across all services in the Render workspace.
  - Reverse proxy requires `trust proxy: 1` in Express.
- Redis on Railway or Render Key Value
- PostgreSQL databases: native PostgreSQL 18 locally on Windows for dev/test; Neon serverless PostgreSQL (AWS Frankfurt) for hosted deployment, holding three databases (`rota_global`, `rota_shard_0`, `rota_shard_1`) on one project (decision records 0001, 0019). Subject to free-tier limits: 1 GB storage per project, 100 CU-hours per month, compute suspends after 5 minutes idle.

**Rule:** the app only ever talks to the backend. The app never calls Flutterwave, Redis, or Postgres directly.

---

## 6. Repo layout

```
rota-mobile-app/
  AGENTS.md
  README.md
  LICENSE
  .gitignore
  .agents/
    rules/
    skills/
  docs/
    PRD.md
    design-system/
    decisions/          (architecture decision records)
    ARCHITECTURE.md
    STATE.md
    SECURITY.md
    SHARDING.md
    LEARNING-LOG.md
    load-test-report.md
    test-results.md
  app/                  (Expo app)
  server/
    prisma/
      global/schema.prisma
      shard/schema.prisma
    src/
      config/ middleware/ lib/ jobs/ modules/ routes/
    .env.example
  load-tests/
```

---

## 7. Assumptions and open questions

| ID | Item | Default if unanswered | Owner |
|---|---|---|---|
| Q-01 | Does "up to N seats" mean included seats, with extras billed beyond? | Yes (D-09). | Angel |
| Q-02 | Max total seats on any plan. The brief sets no upper cap. | 200 (placeholder constant). | Angel |
| Q-03 | Does Flutterwave test mode accept USD with the test cards? | **RESOLVED (PASS).** Both USD 20.00 and USD 1.00 test card payments succeeded in test mode and verified as `successful` (decision record 0015). | Angel |
| Q-04 | Can Flutterwave charge a saved card token in test mode for renewals? | **RESOLVED (PASS WITH CONDITION).** Card tokens can be charged, but subsequent charges initiate in status `pending` under 3DS (`auth_model: VBVSECURECODE`) and require customer authentication via `meta.authorization.redirect`. Unattended automatic renewals require `NOAUTH` permission enabled by Flutterwave support (decision record 0015). | Angel |
| Q-05 | Is "grace period" length specified? | 3 days. | Angel |
| Q-06 | What counts as "urgent" for quiet hours? | A change to a shift that starts within the next 12 hours. | Angel |
| Q-07 | Can a user belong to several teams? | Data model supports it. UI shows one active team with a simple switcher in Settings. | Angel |
| Q-08 | What is the smallest card charge Flutterwave accepts? Prorated amounts can be a few cents. | **RESOLVED.** 100 cents ($1.00) completed and verified in test mode. (Test mode accepts sub-dollar amounts, but live rail minimum is not proven). The 100-cent ($1.00) minimum charge is locked as Rota's platform rule; smaller amounts carry forward (decision record 0015). | Angel |
| Q-09 | Does the Owner count as a seat? | Yes (D-20). One constant, `OWNER_COUNTS_AS_SEAT`, flips it. | Angel |
| Q-10 | Hosted email delivery on Render: outbound SMTP ports 25, 465, and 587 are blocked on free instances. Which SMTP provider reachable on an allowed port (or alternative route) should be selected at Milestone 1? | Pick an SMTP provider reachable on a port Render allows, keeping D-06 (decision record 0018). | Angel |
| Q-11 | Why did a push not arrive on the S2 test device after the app was swiped away (battery settings or the dev client is unproven)? | **RESOLVED (PASS).** Retested on standalone preview build APK (`69083566-1307-4d95-902e-7e262a1fa2d8`). Swiped-away push arrived and tap routed to push screen under both Unrestricted and default Optimized battery modes (decision record 0023). The original S2 failure was not reproduced on a standalone build, so the dev client is the likely cause, but this was not isolated. | Angel |
| Q-12 | When should a Neon read-only compute (read replica) be created to verify real read routing for DATABASE_READ_URL, SHARD_0_READ_URL, and SHARD_1_READ_URL before Milestone 6? | Create a Neon read replica before Milestone 6 and put its pooled address in the three READ variables (Neon free plan allows up to 3 per project, counting toward compute hours). | Angel |

---

## 8. Functional requirements

Format: **ID** (priority) `Brief:` tags. Then the rule and its acceptance criteria (AC).

### 8.1 Authentication

**FR-AUTH-01** (M) `Brief: F-01, AU-01`
Users sign up and log in with email and password. (Magic link sign-in was removed from the login UI under decision 0028; the server route and /magic redemption screen remain for email verification).
- AC: Sign-up validates email format and the 6-rule password policy: 10 to 128 characters, uppercase, lowercase, number, symbol, and no whitespace (decisions 0027 and 0029; checklist shown in the app, with inline error on whitespace). Passwords are hashed with bcrypt (cost 12).
- AC: Sign-up always returns the same "Check your email" response, whether the email is new, already registered and unverified (replacing its unverified credentials and tokens), or already verified (see FR-AUTH-07, decision record 0041).
- AC: Login errors never reveal whether the email exists ("Email or password is incorrect"). A correct password on an unverified email returns `403 EMAIL_NOT_VERIFIED`. Login enforces no composition rules and no trimming.
- AC: Magic link tokens are random, hashed in the database, single use, and expire in 15 minutes.
- AC: Requesting a magic link for an unknown email returns the same success message and sends nothing.
- AC: Using a magic link marks the email as verified.
- AC: Expired or unknown one-time tokens return the same `410 TOKEN_USED` with "This link is no longer valid".

**FR-AUTH-02** (M) `Brief: AU-02`
The app stores the access token and refresh token only in `expo-secure-store`.
- AC: A grep of `/app` for `AsyncStorage` shows no token reads or writes.
- AC: On logout, both tokens are deleted from secure store and the persisted query cache is cleared.

**FR-AUTH-03** (M) `Brief: AU-03, IQ-03`
Access tokens are short-lived JWTs (15 minutes). Refresh tokens are opaque random strings (lifetime 30 days), stored **hashed**, and **rotated on every use** (decision record 0005).
- AC: Each refresh returns a new refresh token and invalidates the old one.
- AC: Presenting an already-used refresh token revokes that entire token family (all tokens from that login) and returns `401 TOKEN_REUSED`.
- AC: Each token family belongs to one device session. A stolen access token works for at most 15 minutes unless the session is revoked earlier (see FR-AUTH-04).
- AC: Test proves reuse detection.

**FR-AUTH-04** (M) `Brief: AU-04, F-01`
Users can log out of one device and log out of **all devices**.
- AC: Logout-all revokes every refresh token family for the user and writes each session id to a Redis revocation set with a TTL equal to the access token lifetime. The auth middleware checks that set on every request.
- AC: After logout-all, an old access token is rejected within one request, not after 15 minutes.
- AC: If Redis is unavailable, the middleware accepts valid-signature tokens and logs a `DEGRADED_AUTH` warning. This trade-off is documented in `SECURITY.md`.
- AC: Logout also removes that device's push token (see FR-PUSH-01).

**FR-AUTH-05** (M) `Brief: AU-06`
Password reset uses a single-use, expiring token (30 minutes) sent by email as a link.
- AC: The link opens the app through the HTTPS landing page (see 8.2, FR-LINK-01) on the reset screen.
- AC: Password reset confirmation enforces the same 6-rule password policy (10 to 128 characters, uppercase, lowercase, number, symbol, and no whitespace; decisions 0027 and 0029). Validation failures return 400 and do not consume the token.
- AC: Using the token invalidates it. Reusing it returns `410 TOKEN_USED`.
- AC: Expired or unknown one-time tokens return the same `410 TOKEN_USED` with "This link is no longer valid".
- AC: A successful reset revokes all of the user's sessions.
- AC: Requesting a reset for an unknown email gives the same response and sends nothing.

**FR-AUTH-06** (M) `Brief: SE-04`
Sign-up, login, magic-link request, password-reset request, and invite endpoints are rate limited in Redis, by IP and by account identifier. See section 12.5.


**FR-AUTH-07** (M) `Brief: AU-01, SE-02`
Email verification. New password accounts must verify their email before they can log in.
- Why: invites are bound to an email address. Without verification, an attacker could sign up with a victim's invited email and accept the invite first.
- AC: Sign-up for a new email creates the user (unverified) and sends a verification link (HTTPS landing page, 24-hour single-use token). Opening it verifies the email and logs the user in.
- AC: Sign-up for an email that already has a verified account sends that person a short "someone tried to sign up" email with a sign-in link and leaves credentials and sessions untouched; sign-up for an existing unverified account atomically replaces the password hash, invalidates outstanding verification and magic-link tokens (`410 TOKEN_USED`), revokes any sessions, and sends a fresh verification link (decision record 0041). The API response is identical in all cases.
- AC: Creating a team and accepting an invite both require a verified email.
- AC: The verification link uses the existing `/l/magic` landing route. `POST /auth/magic-link/verify` accepts both `MAGIC` and `VERIFY_EMAIL` tokens; the server checks the token type and sets `emailVerifiedAt` (decision record 0002).
- AC: A test proves an attacker who registers the invited email without verifying it cannot accept the invite.

### 8.2 Links and deep links

**FR-LINK-01** (M) `Brief: AU-05, AU-06`
All emailed links (invite, magic link, password reset) are **HTTPS links on the API domain**, for example `https://<api-domain>/l/invite?token=...`.
- Why: Gmail and most email apps do not make custom-scheme links like `rota://` clickable. An HTTPS page that opens the app is the reliable route.
- AC: The landing page responds with a small HTML page that redirects to `rota://...` with a visible "Open Rota" button as a fallback. The notice stating the app may not be installed appears only after a 2-second delay (or hides if the window loses focus) to prevent false warnings during normal redirect (decision record 0017).
- AC: /l/magic opened without a token opens the app on the sign-in screen and does not show an error (decision record 0022).
- AC: The landing page never marks a token as used. Only the app's API call consumes it.
- AC: The app handles the deep link whether it is closed, in the background, or open.
- Note: Android App Links (verified HTTPS domain association) are a possible upgrade. They are out of scope for this version.
- **SPIKE S3** proves this flow end to end on Angel's phone before auth is built.

### 8.3 Teams, invites, and members

**FR-TEAM-01** (M) `Brief: F-01, F-02`
After sign-up, login, or cold launch with a verified email and no team, the app presents a first-run choice screen (`Create a team`, `Join a team`, or session-only `Skip for now`, decision record 0054). A user can create a team (name, team time zone) from the fork screen or from a teamless tab empty state. They become the Owner. The team starts in `PENDING_PAYMENT` (see FR-BILL-01, temporarily `ACTIVE` in M2/M3 per decision 0035).
- AC: Team name is 2 to 60 characters. Team time zone is a valid IANA zone.
- AC: The caller must have a verified email (FR-AUTH-07).

**FR-TEAM-02** (M) `Brief: F-01, AU-05, PY-07`
The Owner invites a person by email as Staff or Manager. The Owner can also copy the invite link (copy link deferred, decision 0039).
- AC: An invite is **bound to one email address**. The link can be shared, but only an account with that email can accept it.
- AC: Invites expire in 7 days and can be revoked by the Owner.
- AC: A pending invite **counts toward the seat limit** from the moment it is created.
- AC: If creating the invite would exceed the seat limit, the server returns `409 SEAT_LIMIT_REACHED` with the limit and the current count.
- AC: The seat check and invite creation happen in one database transaction with a lock on the team row, so two simultaneous invites cannot both pass.

**FR-TEAM-03** (M) `Brief: AU-05`
Accepting an invite lands the user in the right team.
- AC: A new user opens the invite link, signs up (email prefilled and locked to the invited email), verifies the email, and arrives in the invited team with the invited role.
- AC: The accepting account's email must equal the invited email and must be verified.
- AC: An existing user opens the link, logs in, and joins. Signed-in verified users without a team can also open `"Your invites"` from the first-run choice screen or teamless tab empty states to list and accept active invites addressed to their verified email (`GET /invites/pending`, `POST /invites/:inviteId/accept`) or paste an invite code (decision record 0054).
- AC: An already-accepted, revoked, or expired invite shows a clear error screen with no data leak.
- AC: The membership is created in the global database in one transaction with marking the invite accepted.

**FR-TEAM-04** (M) `Brief: F-02`
The Owner can change a member's role (Manager or Staff) and remove a member.
- AC: Removing a member frees a seat inside the current seat limit. It does not reduce billing (see D-16).
- AC: Removing a member unassigns their future shifts and cancels their pending swap requests, and writes activity events (deferred to Milestone 3 when shifts, swaps, and the activity feed ship; in Milestone 2 removal deletes only the membership row, decision record 0042).
- AC: A removed member's sessions for that team stop working immediately (membership is checked on every request).

**FR-TEAM-05** (S) `Brief: F-02`
A user in several teams switches the active team in Settings. Every request carries the active team id, and the server verifies membership each time.

### 8.4 Permissions

**FR-PERM-01** (M) `Brief: F-02, SE-01, IQ-02`
Every endpoint declares the minimum role it needs. A middleware loads the caller's membership for the team in the request and rejects below-minimum roles with `403 FORBIDDEN`.

Permission matrix (server-enforced):

| Action | Owner | Manager | Staff |
|---|---|---|---|
| View team schedule, roster, activity feed | Yes | Yes | Yes |
| Create, edit, delete shifts | Yes | Yes | No |
| Assign a shift to a member | Yes | Yes | No |
| Request a swap for own shift | Yes | Yes | Yes |
| Cancel own pending swap | Yes | Yes | Yes |
| Approve or reject swaps | Yes | Yes | No |
| Invite, revoke invite, change roles, remove members | Yes | No | No |
| View and change billing | Yes | No | No |
| Edit team name and time zone | Yes | No | No |
| Edit own settings, devices, account | Yes | Yes | Yes |

- AC: A Staff user sending `DELETE /api/v1/teams/:teamId/shifts/:shiftId` directly (for example with Postman) receives `403` and the shift still exists. An automated test proves it.
- AC: Permission tests cover every row in the matrix for each role.
- AC: The app hides actions a role cannot use, but hiding is cosmetic. The server is the only enforcement.

**FR-PERM-02** (M) `Brief: SE-02`
**Team isolation.** Every query touching team data filters by the team id taken from the verified membership, never from the request body alone.
- AC: A user in team A requesting any team B resource by id receives `404 NOT_FOUND` (not 403, so existence is not revealed).
- AC: A user who is not a member of team `:teamId` receives `404` on every route under it.
- AC: An automated test creates two teams and tries every read and write endpoint across the boundary. All fail with 404.
- AC: Repository functions in the shard layer **require** a `teamId` argument. There is no function that fetches by id alone.

### 8.5 Shifts and calendar

**FR-SHIFT-01** (M) `Brief: F-03`
Managers and Owners create, edit, and delete shifts.
- Fields: title (for example "Kitchen"), start, end, optional assignee (a team member), optional note.
- AC: End must be after start. Maximum shift length is 24 hours. Times are stored as UTC and displayed in the team time zone (D-14).
- AC: Assigning a member who already has an overlapping shift returns `409 SHIFT_OVERLAP`.
- AC: Ended shifts (`endsAt <= now`) are read-only and cannot be edited or deleted (`400 VALIDATION_ERROR`, `"This shift has ended."`). In-progress shifts (`startsAt <= now < endsAt`) remain editable and deletable.
- AC: Every create, edit, and delete writes an activity event in the same transaction.

**FR-SHIFT-02** (M) `Brief: F-03`
The schedule screen shows a **week view** with a day strip. Staff see the team schedule with their own shifts highlighted. A "My shifts" filter is available.
- AC: Requests are scoped by date range (`from`, `to`). The server rejects ranges over 31 days.
- AC: Loading, empty, and error states are designed (see section 14).

**FR-SHIFT-03** (M) `Brief: F-03, BD-04`
Roster and shift calendar responses are cached in Redis (see section 12.4).

### 8.6 Shift swaps

**FR-SWAP-01** (M) `Brief: F-04, ST-03`
A Staff member (or anyone assigned) requests a swap for one of their own future shifts by naming a colleague who would take it.
- AC: Only the current assignee can request. The shift must start in the future.
- AC: Only one pending request per shift at a time (unique partial index in the database).
- AC: The target colleague must be a team member with no overlapping shift.

**FR-SWAP-02** (M) `Brief: F-04`
Only the target, in any role, accepts or declines a pending swap. Managers and Owners approve only after the target accepts, or reject while it is pending.
- State machine: `PENDING` to `APPROVED`, `REJECTED` (manager rejection or target decline), or `CANCELLED` (requester). Acceptance keeps PENDING and records nullable targetAcceptedAt as UTC timestamp(3); existing rows start null.
- AC: Only the target may accept or decline, in any role. Other team members receive 403 FORBIDDEN (signed in but not allowed); non-members receive 404 NOT_FOUND (does not exist or you cannot see it).
- AC: First Accept re-checks overlap, sets targetAcceptedAt, increments version and writes SWAP_ACCEPTED atomically. Repeat Accept on accepted PENDING succeeds without a write or event. Resolved requests return 409 ALREADY_RESOLVED (already decided).
- AC: Target Decline before acceptance sets REJECTED with resolvedBy set to the target and writes SWAP_DECLINED without moving the shift. After acceptance it returns 409 ALREADY_RESOLVED (already decided); ask the requester to cancel.
- AC: Approval before acceptance returns 409 SWAP_NOT_ACCEPTED (the target has not accepted yet). Manager rejection and requester cancellation remain allowed before and after acceptance while PENDING.
- AC: Cards show at most two actions. Unaccepted targets get Decline/Accept before role actions. Accepted Manager/Owner targets get Reject/Approve. Other managers get Reject before acceptance and Reject/Approve after; manager requesters get Cancel before and Cancel/Approve after. Staff requesters get Cancel; other Staff get none. Show waiting/accepted copy and Declined by the resolving email. Main actions stay filled/right and stack first on label wrap or font scale >= 1.3.
- AC: Approval changes the shift's assignee and writes activity events in one transaction.
- AC: Approval checks overlap again at approval time. If the target now has a conflict, the server returns `409 SHIFT_OVERLAP` and the request stays pending.
- AC: Two managers approving at the same moment: exactly one succeeds. The other gets `409 ALREADY_RESOLVED`. This uses a version column with a conditional update.
- AC: Pending swaps on ended shifts (`endsAt <= now`) cannot be accepted or approved (`400 VALIDATION_ERROR`, `"This shift has ended."`). Target decline, manager reject, and requester cancel remain allowed at any time.

**FR-SWAP-03** (M) `Brief: ST-03`
The app uses **optimistic updates with rollback** for requesting a swap.
- AC: The shift instantly shows "Swap requested", the button disables, and a server failure reverts the label and shows an error toast.
- AC: Tapping fast cannot send two requests (button disabled and server uniqueness).

### 8.6a Shift cover

**FR-COVER-01** (M) `Brief: M4-COVER`
An assigned member can mark their own future shift as needing cover (`coverRequestedAt`) at least 1 hour before `startsAt`, and may cancel that cover request at any time while no offer is approved.
- AC: Only the current assignee (any role) may mark or cancel cover (`403 FORBIDDEN` otherwise). Cover requests inside 1 hour or after start return `400 VALIDATION_ERROR`; cancelling a cover request remains allowed at any time.
- AC: The shift remains assigned to the requester until an offer is approved.
- AC: Unassigned shifts (`assigneeUserId === null`) are already open without `coverRequestedAt`.

**FR-COVER-02** (M) `Brief: M4-COVER`
Any current team member except the shift assignee can offer to take an open shift up to `startsAt`. Only one `PENDING` offer per shift exists at a time (partial unique index `cover_offers_shift_id_pending_key`).
- AC: Offering on one's own shift returns `403 FORBIDDEN`; offering on a closed shift returns `409 SHIFT_NOT_OPEN`; offering when another pending offer exists returns `409 COVER_OFFER_PENDING`; half-open overlap with another shift returns `409 SHIFT_OVERLAP`.
- AC: The offerer may withdraw their `PENDING` offer (`POST /cover-offers/:offerId/withdraw`), leaving the shift open (`DECLINED` or `CANCELLED`).

**FR-COVER-03** (M) `Brief: M4-COVER`
Only `OWNER` or `MANAGER` may approve or decline a pending cover offer (including offers on their own shifts). `STAFF` get `403 FORBIDDEN`.
- AC: Approval runs inside one shard transaction under fixed lock order (`shift FOR UPDATE`, offerer advisory lock, offer `FOR UPDATE` + version bump), re-checking current offerer membership (`400`) and half-open overlap (`409 SHIFT_OVERLAP`), transferring `assigneeUserId`, clearing `coverRequestedAt`, writing `COVER_APPROVED`, and bumping `calver:<teamId>` post-commit (`rosterver:<teamId>` unchanged).
- AC: Declining sets `DECLINED`, writes `COVER_DECLINED`, and keeps the shift open for subsequent offers. Offer approval stays blocked once `startsAt <= now` (`"Shift has already started"`), while offer decline, offer withdrawal, and cover request cancellation remain allowed at any time.
- AC: `GET /teams/:teamId/cover-offers?status=` shows all offers to `OWNER`/`MANAGER` and only own offers to `STAFF` (max 100 rows).

**FR-COVER-04** (M) `Brief: M4-COVER`
Shifts have at most one pending request across swaps and cover, and changes clean up cover state atomically.
- AC: Active cover blocks new swaps (`409 SHIFT_HAS_PENDING_COVER`); `PENDING` swaps block cover requests and offers (`409 SHIFT_HAS_PENDING_SWAP`).
- AC: Time/assignee edits (`PATCH /shifts/:shiftId`), shift deletions, and member removal cleanup cancel affected `PENDING` cover offers, clear `coverRequestedAt`, and write `COVER_CANCELLED` events (title/note-only edits preserve cover state).
- AC: Cover actions emit `COVER_REQUESTED`, `COVER_OFFERED`, `COVER_APPROVED`, `COVER_DECLINED`, and `COVER_CANCELLED` (`14` Activity event types total, decision 0058).

### 8.7 Activity feed

**FR-FEED-01** (M) `Brief: PG-01, F-03, IQ-01`
`GET /api/v1/teams/:teamId/activity?limit=&cursor=` returns events newest first with **cursor pagination** on `(created_at, id)`.
- AC: The cursor is an opaque string encoding the last item's `created_at` and `id`.
- AC: Query shape: `WHERE team_id = $1 AND (created_at, id) < ($2, $3) ORDER BY created_at DESC, id DESC LIMIT $limit + 1`. The extra row tells the server whether another page exists.
- AC: A test inserts many events with **identical timestamps** and proves no item is skipped or repeated across pages.
- AC: A test inserts new events between page requests and proves page 2 is unaffected (the offset-pagination failure case).
- AC: Maximum `limit` is 50. Default is 20.
- AC: `created_at` is stored as `timestamp(3)` (millisecond precision) and the cursor carries the exact stored value. Raw SQL and the Prisma client must agree on precision, or rows in the same millisecond could be skipped. A test covers it.

**FR-FEED-02** (M) `Brief: PG-02`
A composite index supports the cursor query: `(team_id, created_at DESC, id DESC)`.
- AC: `docs/` contains `EXPLAIN (ANALYZE, BUFFERS)` output **before and after** adding the index, run against the 10,000-row seed, with a two-line explanation.

**FR-FEED-03** (M) `Brief: PG-06`
A seed script creates at least 10,000 activity events (spread over several teams and several months) plus realistic shifts, members, and swaps.
- AC: The seed is repeatable and can run against the shard databases.

**FR-FEED-04** (M) `Brief: PG-03, PG-04, PG-05`
The app shows the feed with infinite scroll (FlashList) and pull to refresh.
- AC: States: loading (skeleton), empty, end of list ("You are all caught up"), and error with a retry button.
- AC: Fast scrolling never fires duplicate page requests (TanStack Query `useInfiniteQuery` with a fetching guard).
- AC: If FlatList is used anywhere instead, `STATE.md` gives a written reason.

### 8.8 Settings

**FR-SET-01** (M) `Brief: F-07, SS-01`
Each user has server-stored settings:

| Setting | Values |
|---|---|
| Quiet hours | start and end time (local), on or off |
| Time zone | IANA zone |
| Notification types | `SHIFT_CHANGES`, `SWAPS`, `BILLING`, each on or off |
| Language | `en` only (D-18) |
| Theme | `light`, `dark`, `system` |

- AC: Settings are loaded on login and on each app foreground.
- AC: Each setting has its own server-set `updatedAt`.

**FR-SET-02** (M) `Brief: SS-03, IQ-06`
Conflict rule: **the most recently received change wins, per setting**, using the server's `updatedAt`.
- AC: Documented in `STATE.md` with its weakness: an edit made offline earlier but uploaded later overrides a newer edit made on another device. Settings edits are allowed offline (optimistic, paused while offline and resumed on reconnect, decision record 0006). The device clock is never used.

**FR-SET-03** (M) `Brief: SS-02`
Changes on one device appear on the others without reinstalling.
- AC: Refetch on app open and on coming to the foreground. A change made on device A shows on device B at its next foreground.

**FR-SET-04** (M) `Brief: SS-05, ST-03`
Settings changes use optimistic updates with rollback.

**FR-SET-05** (M) `Brief: F-07, SS-04, PN-06`
The server obeys settings (see FR-PUSH-05 and FR-PUSH-06). Settings only on the phone never counts.

### 8.9 Push notifications

**FR-PUSH-01** (M) `Brief: PN-01`
After login, the app registers its Expo push token with the server, linked to the user and a stable device id.
- AC: One user can have many devices. The same device re-registering updates its row, never duplicates.
- AC: Logging out removes that device's token.

**FR-PUSH-02** (M) `Brief: PN-02, IQ-08`
Notifications are sent **only from a background job**. The request that causes the event enqueues a job and returns.
- AC: Enqueue happens after the database commit (transactional outbox is not required in this version; see Risk R-06).
- AC: Jobs retry with exponential backoff, up to 5 attempts, then move to a failed list that is kept for inspection.
- AC: Each attempt is logged.

**FR-PUSH-03** (M) `Brief: PN-03`
When Expo's push service reports a token as invalid (for example `DeviceNotRegistered`), the server deletes that token.
- AC: Receipts are checked by a follow-up job. Invalid tokens are removed.
- AC: The background receipt inspection job checks push receipts at `https://exp.host/--/api/v2/push/getReceipts` using ticket IDs. The job schedule allows for Expo's recommended 15-minute receipt availability window before treating a ticket as unconfirmed (decision records 0003, 0016).

**FR-PUSH-04** (M) `Brief: PN-04, F-06`
Tapping a notification opens the exact screen.
- AC: Payload carries a route (`shift/:id`, `swap/:id`, `billing`). The app handles taps when the app is closed, in the background, and in the foreground.
- AC: If the target no longer exists or the user lost access, the app shows a friendly "No longer available" screen.

**FR-PUSH-05** (M) `Brief: PN-05, F-06`
Three notification groups, each with its own Android channel and its own toggle:
- `SHIFT_CHANGES`: a shift assigned, changed, or removed for you.
- `SWAPS`: a swap request for managers; a decision for the requester; a request that names you as the target.
- `BILLING`: payment succeeded, payment failed, grace period warnings, restricted access. Sent to the Owner only.
- AC: Disabled types are never sent. The server checks, not the app.

**FR-PUSH-06** (M) `Brief: PN-06, SS-04`
Quiet hours and time zone are enforced by the server in the notification job.
- AC: A **non-urgent** notification inside the user's quiet hours is **delayed** until quiet hours end, in the user's time zone.
- AC: **Urgent** notifications bypass quiet hours. Urgent means a change to a shift that starts within 12 hours (Q-06).
- AC: Billing notifications are non-urgent except "restricted access".
- AC: Tests cover overnight quiet hours (22:00 to 06:00), a time zone different from the server's, and a daylight-saving boundary where relevant.

### 8.10 Offline and state

**FR-OFF-01** (M) `Brief: F-08, ST-04`
The user's upcoming shifts (next 30 days) are persisted on the device and shown when offline.
- AC: An offline banner and a "Last updated <time>" label are visible whenever the data shown came from the cache.
- AC: Offline shows the **My shifts** view only. The full team schedule needs a connection.
- AC: Offline mode is **read only** except settings edits (FR-SET-02), which are optimistic, paused while offline, and resumed on reconnect (decision record 0006). All other writes (shifts, swaps, team, billing) stay disabled with a clear message.
- AC: The persisted cache is cleared on logout and on logout-all.

**FR-STATE-01** (M) `Brief: ST-01`
All server data goes through TanStack Query. Cache times are chosen per query and explained in `STATE.md`.

**FR-STATE-02** (M) `Brief: ST-02`
Client-only state (active tab, form drafts, active team id) uses **Zustand**. `STATE.md` explains why.

**FR-STATE-03** (M) `Brief: ST-05`
`docs/STATE.md` maps every important piece of data to where it lives and why: secure store, persisted query cache, in-memory query cache, Zustand, server.

---

## 9. Billing and payments

### 9.1 Plans (LOCKED, exact prices, stored in cents)

**FR-BILL-01** (M) `Brief: PY-09, F-05`

| Plan | Base price | Included seats | Extra seat price | Max extra seats |
|---|---|---|---|---|
| Starter | 2000 cents ($20/mo) | 5 | Not available | 0 |
| Team | 5000 cents ($50/mo) | 15 | 300 cents ($3/mo) | up to the platform cap |
| Business | 12000 cents ($120/mo) | 40 | 200 cents ($2/mo) | up to the platform cap |

- Platform cap on total seats: 200 (placeholder, Q-02). It lives in one constants file next to the plan table.
- Plans live in **one server file** (`plans.ts`). The app fetches them from `GET /api/v1/billing/plans` and never hard-codes a price.
- A new team is `PENDING_PAYMENT`. Until the first checkout succeeds, the Owner can only reach the billing screen (D-17). On success the team becomes `ACTIVE` and the first period starts at the confirmation time.

### 9.2 Seat model

**FR-BILL-02** (M) `Brief: PY-07, F-05`

- A subscription stores `planId` and `seatLimit` (purchased capacity).
- `includedSeats` comes from the plan. `extraSeats = max(0, seatLimit - includedSeats)`.
- Starter's `seatLimit` is always 5.
- A "seat in use" is every active member (the Owner and Managers included) plus every pending invite.
- The server rejects an invite when `seatsInUse + 1 > seatLimit` (`409 SEAT_LIMIT_REACHED`). The check is inside the invite transaction with a row lock on the team.
- A change request names a **target plan and a target `seatLimit`**. The app suggests the current `seatLimit` (raised to the target plan's included seats if needed). The server validates the target: Starter must be exactly 5, other plans must be at least their included seats and at most the platform cap, and the target must be at least the seats currently in use.
- **Price-direction rule (D-19):** compare `monthly(current)` with `monthly(target)`. If the target price is **higher**, the change applies now and is prorated. If it is **equal or lower**, the change is scheduled for the end of the period with no charge and no refund.
- Example: Team with 55 seats costs 17000 cents. Business with 55 seats costs 15000. Moving to Business is scheduled for the period end. Moving from Business (55 seats) to Team (55 seats) raises the price, so it applies now and is prorated.
- If a scheduled change no longer fits when it is applied (seats in use exceed the target), it is skipped, the team stays as it is, and the Owner is notified.
- **One scheduled change at a time.** It holds a target plan and a target seat limit. Any new request, immediate or scheduled, replaces it. The Owner can also cancel it before the period ends (`DELETE /teams/:teamId/billing/scheduled-change`). A quote always starts from the current state, never from the scheduled one.

### 9.3 Proration formula (documented, with rounding rule)

**FR-BILL-03** (M) `Brief: PY-01, F-05, IQ-04`

Definitions:

```
monthly(plan, seatLimit) = plan.basePriceCents
                         + max(0, seatLimit - plan.includedSeats) * plan.extraSeatPriceCents

daysElapsed = floor((now_utc - periodStart_utc) / 1 day)       // whole UTC days
daysLeft    = 30 - daysElapsed                                 // 1..30

credit = floor( monthly(oldPlan, oldSeatLimit) * daysLeft / 30 )
cost   = floor( monthly(newPlan, newSeatLimit) * daysLeft / 30 )

chargeNow = cost - credit        // only when the target price is higher (D-19), so never negative
```

**Rounding rule (LOCKED):** both the credit and the cost are rounded **down** to whole cents, separately, then subtracted. All math uses integers. No floats anywhere. The brief's own example (1333 and 3333) follows this rule.

Worked example (the brief's): Starter to Team with 20 days left. credit = floor(2000 x 20 / 30) = 1333. cost = floor(5000 x 20 / 30) = 3333. chargeNow = 2000 cents.

Interview question answered: Team customer adds 3 seats with 12 days left. monthly(Team, 15) = 5000, monthly(Team, 18) = 5900. credit = floor(5000 x 12 / 30) = 2000. cost = floor(5900 x 12 / 30) = 2360. chargeNow = **360 cents ($3.60)**.

Rules:
- The function is pure: inputs in, integer out. No database access, no clock access (the caller passes `now`).
- **A target price that is equal or lower never produces a charge or refund** (D-16, D-19). The function returns `chargeNow = 0` and the caller schedules the change. The function never returns a negative number.
- **Changes in the same period compose.** The second change's "old" values are the current state after the first change, and `daysLeft` is recomputed. In test case 7 below, the total paid across the period equals the time-weighted cost exactly.
- **Minimum charge:** if `0 < chargeNow < MIN_CHARGE_CENTS`, the change applies immediately and the amount is carried forward onto the next renewal as a `CARRY_FORWARD` ledger row. `MIN_CHARGE_CENTS` defaults to 100 (Q-08). A charge of exactly 100 is charged. 99 is carried forward. **SPIKE S1** confirms the provider's real minimum.
- The app asks the server for a **quote** (`POST /billing/quote`) and shows it. The charge amount is always recomputed on the server at confirmation. The app never sends an amount.

### 9.4 Proration test table (verified numbers)

**FR-BILL-04** (M) `Brief: PY-02, DL-06`

These numbers were computed with integer math before drafting. The unit tests assert them exactly. At least 8 cases are required. This table has 17.

| # | Case | Days left | Expected `chargeNow` (cents) | Notes |
|---|---|---|---|---|
| 1 | Upgrade Starter to Team | 20 | 2000 | The brief's example |
| 2 | Upgrade Team to Business | 10 | 2334 | cost 4000, credit 1666 |
| 3 | Add 3 seats on Team (limit 15 to 18) | 12 | 360 | Interview question |
| 4 | Add 2 seats on Business (limit 40 to 42) | 15 | 200 | |
| 5 | Upgrade Starter to Team on the first day | 30 | 3000 | Full price difference |
| 6 | Upgrade Starter to Team on the last day | 1 | 100 | cost 166, credit 66 |
| 7 | Two changes in one period: Starter to Team (24 left), then Team to Business (9 left) | 24, then 9 | 2400, then 2100 (total 4500) | With the initial 2000, total 6500 equals the time-weighted cost |
| 8 | Team with 3 extra seats (limit 18) upgrades to Business | 20 | 4067 | Extras vanish because Business includes 40. cost 8000, credit 3933 |
| 9 | Add 1 seat on Business, last day | 1 | 6 | Below minimum charge, so carried forward |
| 10 | Downgrade Business (limit 40) to Team (limit 15), 10 members in use | any | 0 | Scheduled (D-19). Next renewal is 5000 |
| 11 | Remove seats on Team (limit 20 to 18, so 5 extra to 3 extra) | any | 0 | Scheduled. Next renewal drops from 6500 to 5900 |
| 12 | Add seats on Starter | any | Rejected | `409 PLAN_NO_EXTRA_SEATS` |
| 13 | Downgrade blocked: 8 members, target Starter | any | Rejected | `409 SEATS_EXCEED_TARGET` |
| 14 | Plan "upgrade" that lowers the price: Team with 55 seats to Business with 55 seats | any | 0 | Scheduled (D-19). Team 17000, Business 15000. The naive formula gives -1333 with 20 days left |
| 15 | Plan "downgrade" that raises the price: Business with 55 seats to Team with 55 seats | 20 | 1333 | Applies now (D-19). cost 11333, credit 10000 |
| 16 | Minimum-charge boundary: Starter to Team on the last day, versus Business add 1 seat on the last day | 1 | 100 charged, 6 carried forward | Exactly 100 charges. Anything below 100 carries forward |
| 17 | A downgrade is scheduled, then the Owner adds seats on Team (limit 15 to 18) | 12 | 360 | The scheduled change is dropped (`CHANGE_CANCELLED`). The quote starts from the current state |

**Property test (M):** for random sequences of price-raising changes in one period, the sum of charges stays within 1 cent per change of the exact time-weighted cost, and no charge is ever negative. A simulation of 134,953 random sequences during the audit found a worst error of 0.67 cents per change. The tolerance is stated in the test.

### 9.5 Checkout, webhooks, and who decides

**FR-BILL-05** (M) `Brief: PY-03, PY-04, SH-07, IQ-05`

**The app never decides that a payment succeeded. The server decides, from a verified webhook.**

Flow:
1. App calls `POST /billing/quote` and shows the amount.
2. App calls `POST /billing/changes` with a target (plan and seat limit) and an `Idempotency-Key` header. The server recomputes the amount, creates a `payment_attempt` (`INITIATED`, with the amount and `daysLeft` snapshot), and asks Flutterwave to create a checkout. `tx_ref` is the attempt id.
3. The server returns the checkout URL. The app opens it in an in-app browser.
4. After paying, Flutterwave redirects to an HTTPS landing page on the server, which opens the app. The app then **polls** `GET /billing/attempts/:id` until the server reports a final status.
5. Flutterwave sends a webhook to `POST /api/v1/webhooks/flutterwave`. The handler: verifies the signature, stores the event in `webhook_events` (unique on the provider event id), enqueues a job, and returns `200` quickly.
6. The **job** re-verifies the transaction with Flutterwave's verify endpoint and compares amount, currency, and `tx_ref` to the attempt. Only then does it write the ledger rows, apply the plan change, and notify the Owner.

Rules:
- **Signature & verification:** Flutterwave API v3 sends a `verif-hash` header containing the configured secret hash. The webhook handler verifies this header in constant time using `crypto.timingSafeEqual` (`401` on mismatch). Because `verif-hash` authenticates the caller but does not prove body integrity, the handler and queue job must never trust body fields: every event triggers an independent server-to-server call to `GET /v3/transactions/:id/verify` to fetch trusted transaction data before updating billing or ledger state. Duplicate provider event IDs return 200 and are ignored (decision record 0015).
- **Duplicates:** a repeated provider event id is stored once and processed once. The second and third copies return `200` and do nothing.
- **Stale attempt:** if success arrives after the attempt expired, the money is recorded, the change is applied from that moment, a warning is logged, and the Owner is notified. Nothing is silently dropped.
- **Webhook ordering:** the job is safe to retry. It uses the attempt's status in a conditional update, so two copies cannot both apply the change.
- **One active attempt per team:** a unique partial index allows only one `INITIATED` attempt per team. A second change request returns `409 PAYMENT_IN_PROGRESS`. Attempts expire after 30 minutes.
- **One lock for all billing changes:** confirming a change, applying a webhook, and the renewal job all take a row lock on the team in the global database, so a renewal and an Owner change cannot run at the same moment.
- **No raw body required:** Flutterwave v3 authenticates via the static `verif-hash` header rather than a signature over body bytes; raw-body reading is not required. Because `verif-hash` does not guarantee payload integrity, the handler never trusts body fields and the background job always fetches verified transaction details from the provider endpoint.
- **Unknown events:** a verified event whose `tx_ref` matches no attempt is stored, logged, and ignored.
- **Provider adapter:** all Flutterwave calls sit behind a `PaymentProvider` interface (create checkout, verify transaction, charge token). Tests use a fake provider. This is the Adapter pattern.
- Calling Flutterwave `POST /v3/tokenized-charges` requires: `token`, `email`, `currency` (`USD`), `country` (merchant ISO country), `amount`, `tx_ref`, and `redirect_url` (omitting `redirect_url` returns HTTP 400) (decision record 0015).
- **Polling:** the app polls the attempt for up to 2 minutes, then shows "Still confirming. We will notify you." The BILLING push confirms the result later.

Interview question answered: the provider sends the same webhook three times. The first creates one `webhook_events` row and one job. The other two hit the unique constraint, return `200`, and do nothing. Even if two jobs ran, the conditional update on the attempt lets only one apply the change.

### 9.6 Idempotency

**FR-BILL-06** (M) `Brief: PY-05, SH-07`

- Every payment-initiating request carries an `Idempotency-Key` header (UUID generated per payment attempt by the app).
- The server stores `(key, userId, route, requestHash, response)` in `idempotency_keys` in the database (never only in Redis).
- Same key and same request: return the stored response. Same key and a different request body: `422 IDEMPOTENCY_KEY_REUSED`.
- Keys expire after 24 hours.
- A concurrent duplicate while the first request is still running returns `409 REQUEST_IN_PROGRESS`.
- A row with response = null older than 2 minutes counts as abandoned. The next request with the same key may retry it (decision record 0004).

### 9.7 Ledger

**FR-BILL-07** (M) `Brief: PY-06`

- `ledger_entries` is **append-only**. Rows are never updated or deleted. A database trigger raises an error on `UPDATE` or `DELETE`. Corrections are new rows.
- Each row: `id`, `teamId`, `kind`, `amountCents` (signed, cash effect: charge positive, refund negative, state-only events zero), `currency` (`USD`), `planAfter`, `seatLimitAfter`, `periodStart`, `periodEnd`, `components` (JSON breakdown, for example credit and cost), `providerRef`, `paymentAttemptId`, `idempotencyKey`, `createdAt`.
- Kinds: `INITIAL_CHARGE`, `RENEWAL_CHARGE`, `PRORATION_CHARGE`, `CARRY_FORWARD`, `CHANGE_SCHEDULED`, `CHANGE_APPLIED`, `CHANGE_CANCELLED`, `CHANGE_SKIPPED`, `REFUND`, `ADJUSTMENT`. A change names a plan and a seat limit together, so one kind covers both.
- Ledger rows are written **only after** a verified webhook confirms the money, or when a scheduled change is applied. Failed and abandoned attempts live in `payment_attempts`, not the ledger.
- **Rebuild:** the subscription's current plan, seat limit, and period are the result of replaying ledger rows in order. A script (`npm run billing:rebuild`) recomputes every subscription from the ledger. A test compares the result to the stored state and must match. Rebuild covers plan, seat limit, period, scheduled changes, and carry-forward. Subscription status (`PAST_DUE`, `RESTRICTED`) is derived from dates and attempts, not from the ledger.
- A `CARRY_FORWARD` row has `amountCents = 0` and stores the carried amount in `components`. The renewal charge that later collects it is a normal `RENEWAL_CHARGE`. A `CARRY_FORWARD` row also applies the change now, so like a `PRORATION_CHARGE` row it carries `planAfter` and `seatLimitAfter`.

### 9.8 Renewals, failed payments, grace, restricted access

**FR-BILL-08** (M) `Brief: PY-08, F-05`

- A scheduled job runs at each period end. Steps: apply scheduled downgrades and seat reductions, compute the renewal amount, `monthly(plan, seatLimit)` plus any carry-forward, and charge.
- Renewal charges are executed via Flutterwave `POST /v3/tokenized-charges`. Subsequent token charges initiate asynchronously in status `pending` under 3DS (`auth_model: VBVSECURECODE`). The renewal attempt is created in status `INITIATED`, and the 3DS authentication link (`meta.authorization.redirect`) is dispatched to the Owner via push and email, integrating directly into the 3-day grace flow. When the Owner completes authentication, the `charge.completed` webhook and verify check transition the attempt to `SUCCEEDED` and apply the renewal; unauthenticated attempts transition to `EXPIRED` (decision records 0007, 0015).
- On failure the subscription becomes `PAST_DUE`. A **3-day grace period** starts (Q-05). During grace, the team works normally.
- Owner notifications: at the failure, 1 day later, and on the last day of grace (push and email). A daily job retries the charge once per day during grace. Notifications are sent at 0, 1, and 2 days after the first failure; day 2 is the start of the third and last day of grace (decision record 0008).
- When grace ends without payment, the subscription becomes `RESTRICTED`. A successful payment at any time returns it to `ACTIVE`, and the new period starts from the payment time.
- **Restricted mode:** Managers cannot create, edit, or delete shifts, and the Owner cannot invite. Staff and Managers can still view schedules and use their offline cache. The Owner can reach billing and pay. Swap approvals are blocked.
- AC: The server enforces restricted mode on every write route (middleware), not the app.
- AC: Tests cover: failed renewal starts grace, notifications fire on schedule, grace expiry restricts, payment in grace restores, payment after restriction restores.

### 9.9 App store billing note

**FR-BILL-09** (M) `Brief: SH-03`

The README contains a short section explaining how Apple and Google in-app purchase rules would affect Rota in production. Angel verifies the current store policies before writing it, because the rules change and treat business-to-business subscriptions differently from consumer ones. Rota is not published to the stores in this task, so the app uses the provider checkout in test mode.

---

## 10. Data model

Two kinds of database. There are **no foreign keys across databases**. Cross-database references are plain id columns that the application checks.

### 10.1 Global database (`rota_global`)

| Table | Key fields | Indexes and constraints |
|---|---|---|
| `users` | id (nanoid), email, passwordHash (nullable for magic-link-only), emailVerifiedAt, createdAt | unique `email` (lowercased) |
| `user_settings` | userId, quietHoursEnabled, quietStart, quietEnd, timeZone, notifyShiftChanges, notifySwaps, notifyBilling, language, theme, plus an `updatedAt` for **each** setting | pk `userId` |
| `auth_sessions` | id, userId, deviceId, familyId, createdAt, revokedAt | index `userId` |
| `refresh_tokens` | id, sessionId, tokenHash, usedAt, expiresAt | unique `tokenHash` |
| `one_time_tokens` | id, userId or email, type (`MAGIC`, `RESET`, `VERIFY_EMAIL`), tokenHash, expiresAt, usedAt | unique `tokenHash` |
| `devices` | id, userId, deviceId, expoPushToken, platform, lastSeenAt | unique `(userId, deviceId)`, index `expoPushToken` |
| `teams` | id, name, timeZone, ownerId, status (`PENDING_PAYMENT`, `ACTIVE`, `PAST_DUE`, `RESTRICTED`), shardIndex (assigned by hash at creation, stored, and the source of truth for routing), createdAt | index `ownerId` |
| `memberships` | id, teamId, userId, role, createdAt | unique `(teamId, userId)`, index `userId` |
| `invites` | id, teamId, email, role, tokenHash, expiresAt, acceptedAt, revokedAt | unique `tokenHash`, index `(teamId, email)` |
| `subscriptions` | teamId, planId, seatLimit, periodStart, periodEnd, status, scheduledPlanId, scheduledSeatLimit, carryForwardCents, cardToken (encrypted) | pk `teamId` |
| `payment_attempts` | id, teamId, kind, amountCents, daysLeft, target (JSON), status (`INITIATED`, `SUCCEEDED`, `FAILED`, `EXPIRED`, decision record 0007), providerTxRef, expiresAt | index `(teamId, status)`, **unique partial index** on `teamId` where status = `INITIATED` |
| `ledger_entries` | see FR-BILL-07 | index `(teamId, createdAt)`, trigger blocks update and delete |
| `webhook_events` | id, provider, providerEventId, payload, signatureValid, status, receivedAt, processedAt | unique `(provider, providerEventId)` |
| `idempotency_keys` | key, userId, route, requestHash, response, createdAt | unique `(userId, key)` |
| `notification_deliveries` | id, userId, type, status, attempts, tickets (JSON), scheduledFor, sentAt | index `(userId, createdAt)` |

### 10.2 Shard databases (`rota_shard_0`, `rota_shard_1`)

Routed by the team's stored `shardIndex`, assigned at creation as `hash(teamId) mod SHARD_COUNT` (see section 12.3).

| Table | Key fields | Indexes and constraints |
|---|---|---|
| `shifts` | id, teamId, title, startsAt, endsAt, assigneeUserId, coverRequestedAt, note, createdBy, createdAt, updatedAt | index `(teamId, startsAt)`, index `(teamId, assigneeUserId, startsAt)` |
| `swap_requests` | id, teamId, shiftId, requesterId, targetUserId, status, version, createdAt, resolvedAt, resolvedBy | **unique partial index** on `shiftId` where status = `PENDING`, index `(teamId, status, createdAt)` |
| `cover_offers` | id, teamId, shiftId, offererUserId, status (`PENDING`, `APPROVED`, `DECLINED`, `CANCELLED`), version, createdAt, updatedAt, decidedAt, decidedByUserId | **unique partial index** `cover_offers_shift_id_pending_key` on `shiftId` where status = `PENDING`, index `(teamId, status, createdAt)` |
| `activity_events` | id, teamId, type, actorId, subjectId, payload (JSON), createdAt | **index `(teamId, createdAt DESC, id DESC)`** |

---

## 11. API

All routes live under `/api/v1` (plus root `/health`, aliased at `/api/v1/health`). All responses use the envelope `{ data }` or `{ error: { code, message } }`, except `GET /health` and `GET /api/v1/health`, which are operational monitoring probes returning `{ status: 'ok' | 'degraded', checks: { database: { global, shard0, shard1 }, redis } }` directly (`200` or `503`). Every request body, query, and param is validated with Zod. Every response carries `X-Request-Id`. Money fields end in `Cents`.

| Area | Method and path | Min role | Notes |
|---|---|---|---|
| Health | `GET /health`, `GET /api/v1/health` | none | Operational probe; returns `{ status, checks }` directly without the `{ data }` envelope (`200` when ok, `503` when degraded) |
| Auth | `POST /auth/signup` | none | Rate limited. Same response for new and existing emails |
| | `POST /auth/resend-verification` | none | Rate limited. Same response always |
| | `POST /auth/login` | none | Rate limited |
| | `POST /auth/magic-link` | none | Rate limited. Same response for unknown emails |
| | `POST /auth/magic-link/verify` | none | Single-use token. Accepts `MAGIC` and `VERIFY_EMAIL` tokens; verifies email and logs in (decision record 0002) |
| | `POST /auth/refresh` | none | Rotation. `401 TOKEN_REUSED` on reuse |
| | `POST /auth/logout` | user | One session |
| | `POST /auth/logout-all` | user | All sessions |
| | `POST /auth/password-reset/request` | none | Rate limited |
| | `POST /auth/password-reset/confirm` | none | Single-use token |
| Me | `GET /me` | user | Profile and memberships |
| | `GET /me/settings`, `PATCH /me/settings` | user | Per-setting `updatedAt` |
| | `PUT /me/devices/:deviceId`, `DELETE /me/devices/:deviceId` | user | Push token registration |
| Teams | `POST /teams` | user | Creates a `PENDING_PAYMENT` team |
| | `GET /teams/:teamId`, `PATCH /teams/:teamId` | member, Owner | |
| Members | `GET /teams/:teamId/members` | member | Cached roster |
| | `PATCH /teams/:teamId/members/:userId`, `DELETE ...` | Owner | Role change, removal |
| Invites | `POST /teams/:teamId/invites` | Owner | Rate limited. `409 SEAT_LIMIT_REACHED` |
| | `GET /teams/:teamId/invites`, `DELETE .../:inviteId` | Owner | |
| | `POST /invites/preview` | none | Rate limited. `410 TOKEN_USED` for any invalid token |
| | `POST /invites/accept` | user | Token must match the account email. Verified email required |
| | `GET /invites/pending` | user | Lists pending unexpired invites for verified account email |
| | `POST /invites/:inviteId/accept` | user | Accepts invite by id for verified matching email (`404` on unseen or wrong email) |
| Shifts | `GET /teams/:teamId/shifts?from&to`, `GET /teams/:teamId/shifts/:shiftId` | member | Range max 31 days. List cached; includes `needsCover` and `pendingCoverOffer` |
| | `POST /teams/:teamId/shifts` | Manager | |
| | `PATCH`, `DELETE /teams/:teamId/shifts/:shiftId` | Manager | Staff gets `403` |
| Swaps | `POST /teams/:teamId/swaps` | member | Own shift only |
| | `GET /teams/:teamId/swaps?status=` | member | Staff see their own. Managers see all |
| | `POST /teams/:teamId/swaps/:swapId/approve`, `/reject` | Manager | `409 ALREADY_RESOLVED` |
| | `POST /teams/:teamId/swaps/:swapId/cancel` | requester | |
| | `POST /teams/:teamId/swaps/:swapId/accept`, `/decline` | target | Any role; acceptance stays PENDING |
| Cover | `POST /teams/:teamId/shifts/:shiftId/cover` | assignee | Mark own future shift as needing cover (`>= 1h` before start; `400 VALIDATION_ERROR` inside 1h or started) |
| | `DELETE /teams/:teamId/shifts/:shiftId/cover` | assignee | Cancel cover request and any pending offer before start (`400 VALIDATION_ERROR` if started) |
| | `POST /teams/:teamId/shifts/:shiftId/cover-offers` | member | Offer to cover open shift (not own shift, no overlap; `409 SHIFT_NOT_OPEN` if not open, `400 VALIDATION_ERROR` if started) |
| | `GET /teams/:teamId/cover-offers?status=` | member | Staff see own offers only; Managers and Owners see all |
| | `POST /teams/:teamId/cover-offers/:offerId/withdraw` | offerer | Withdraw pending cover offer (`400 VALIDATION_ERROR` if started) |
| | `POST /teams/:teamId/cover-offers/:offerId/approve`, `/decline` | Manager | Staff gets `403 FORBIDDEN`; `409 ALREADY_RESOLVED`; `400 VALIDATION_ERROR` if started; approve moves assignee |
| Activity | `GET /teams/:teamId/activity?limit&cursor` | member | Cursor pagination |
| Billing | `GET /billing/plans` | user | |
| | `GET /teams/:teamId/billing` | Owner | Subscription, period, scheduled changes |
| | `POST /teams/:teamId/billing/quote` | Owner | No side effects |
| | `POST /teams/:teamId/billing/changes` | Owner | Requires `Idempotency-Key`. Rate limited |
| | `GET /teams/:teamId/billing/attempts/:attemptId` | Owner | App polls this |
| | `GET /teams/:teamId/billing/ledger` | Owner | History |
| | `DELETE /teams/:teamId/billing/scheduled-change` | Owner | Cancels the one scheduled change |
| Webhooks | `POST /webhooks/flutterwave` | provider | Signature verified |
| Links | `GET /l/invite`, `GET /l/magic`, `GET /l/reset`, `GET /l/pay-return` | none | HTML landing pages that open the app (`/l/magic` handles both magic link and email verification, decision record 0002) |

Standard error codes: `VALIDATION_ERROR` (400, the request was invalid, such as bad input, putting a shift out for cover under 60 minutes before start, or any cover action on a started shift), `UNAUTHENTICATED` (401, not signed in or invalid token), `TOKEN_REUSED` (401), `FORBIDDEN` (403, signed in but not allowed, such as Staff calling cover approve or decline), `EMAIL_NOT_VERIFIED` (403), `NOT_FOUND` (404, resource does not exist or hidden from caller), `SEAT_LIMIT_REACHED` (409), `SHIFT_OVERLAP` (409), `ALREADY_RESOLVED` (409), `SWAP_NOT_ACCEPTED` (409, the target has not accepted yet), `REQUEST_IN_PROGRESS` (409), `PAYMENT_IN_PROGRESS` (409), `PLAN_NO_EXTRA_SEATS` (409, Starter plan cannot add extra seats), `SEATS_EXCEED_TARGET` (409, current and invited seats exceed target plan limit), `COVER_ALREADY_REQUESTED` (409, shift already has an active cover request), `SHIFT_HAS_PENDING_SWAP` (409, shift already has a pending swap request), `SHIFT_HAS_PENDING_COVER` (409, shift has an active cover request or pending cover offer), `SHIFT_NOT_OPEN` (409, shift is not open for cover because it is assigned and not marked Needs cover), `COVER_OFFER_PENDING` (409, a cover offer is already pending on this shift), `TOKEN_USED` (410), `IDEMPOTENCY_KEY_REUSED` (422), `RATE_LIMITED` (429), `TEAM_RESTRICTED` (402), `INTERNAL` (500, or 503 when a fail-closed rate limiter loses Redis).

---

## 12. Backend system design standard

Every item below is required. Each one needs a short section in `docs/ARCHITECTURE.md` explaining the choice, plus proof (a test, a log, or a report).

### 12.1 Connection pooling

**FR-SYS-01** (M) `Brief: BD-01`
- The app connects through the **pooled** connection string. Migrations use the **direct** string (locally, both may be the same string).
- Each Prisma client (global, shard 0, shard 1) is configured with an explicit `connection_limit`.
- **The pool size must be justified with a calculation**, not a guess: concurrent queries is roughly requests per second times average query time (Little's law). The calculation, the measured numbers from the load test, and the chosen limit go in `ARCHITECTURE.md`. Starting value: 10 per client, then adjust from measurements.
- AC: Total possible connections (clients times limit times instances) stays under the database's connection cap. The doc shows the arithmetic.
- AC: Prisma clients are singletons. No request ever creates a new client.

### 12.2 Read and write routing, read-your-own-writes

**FR-SYS-02** (M) `Brief: BD-02`
- The data layer exposes a **write client** (primary) and a **read client** per database. If a read replica exists, the read client uses it. If not, the read client uses a second connection string that points at the primary, and the code path is identical. `ARCHITECTURE.md` documents what changes in production.
- Reads that go to the read client: roster, shift calendar, activity feed, own shifts.
- Reads that **always** use the primary: authentication, membership and role checks, seat counts, billing, ledger, webhook events, idempotency keys.
- **Read your own writes:** after a user writes, the server sets a Redis key `ryow:<userId>` with a 5-second TTL. While it exists, that user's reads go to the primary.
- AC: A test simulates a lagging replica (a deliberately delayed read client) and proves a user sees their own write immediately and another user may briefly see old data.

### 12.3 Sharding simulation

**FR-SYS-03** (M) `Brief: BD-03, IQ-07`
- Two real PostgreSQL databases hold shard data (`rota_shard_0`, `rota_shard_1`).
- **Shard key: `team_id`.** When a team is created, `shardIndex = hash(teamId) mod SHARD_COUNT` is computed and **stored on the team row**. The stored value is the source of truth for routing. The hash only assigns new teams, so changing `SHARD_COUNT` later does not silently re-route existing teams.
- Repository functions take a `teamId` and resolve the right client. Application code never picks a shard by hand.
- Identity, memberships, invites, billing, ledger, devices, and settings stay in the global database (D-10).
- No cross-database transactions. Multi-step operations that touch both sides (for example removing a member: update memberships in global, unassign shifts in a shard) run in a fixed order with an idempotent retry job. `SHARDING.md` documents each one.
- `docs/SHARDING.md` explains: why `team_id`, how a very large team is handled (move it to its own shard and update its stored `shardIndex`), the hot-shard risk, and which queries became harder. Known hard queries: "all my shifts across all my teams" (needs fan-out to every shard the user belongs to), global reporting, and any join between shard data and users (done in application code).
- AC: A script proves teams land on both shards and that a shard-0 team's data is absent from shard 1.

### 12.4 Caching

**FR-SYS-04** (M) `Brief: BD-04, SH-04`
Pattern: **cache-aside**. Every cached item has a TTL. Invalidation is explicit. This implements FR-SHIFT-03.

| Cached | Key | TTL | Invalidated when |
|---|---|---|---|
| Team roster | `roster:<teamId>` | 5 min | Member joins, leaves, or changes role |
| Shift calendar | `cal:<teamId>:v<version>:<from>:<to>` | 60 s | The team's calendar version counter increments on any shift or swap change |
| Activity feed, page 1 only | `feed:<teamId>:p1` | 15 s | A new activity event is written for the team |
| Plans list | `plans` | 1 h | Never changes at runtime |

The calendar uses a **version counter** (`calver:<teamId>`). Invalidation is one increment, with no key scanning.

**Never cached (documented in `ARCHITECTURE.md`):** subscription status, plan and seat limit, seat counts, payment status and attempts, ledger rows, webhook events and idempotency records, sessions and token state, roles and permissions, settings.

- AC: A `CACHE_ENABLED` env flag turns caching off so the load test can record a baseline. It defaults to on. It is documented as a test switch.
- AC: Tests prove invalidation: change a shift, the next calendar read is fresh.
- Resolution of a brief ambiguity: the brief says to cache rosters and calendars, and also to load test the **activity feed** before and after caching. Rota caches the feed's first page too (table above) so both are measured. Later feed pages are not cached.

### 12.5 Rate limiting

**FR-SYS-05** (M) `Brief: SH-05, SE-04`
Limits live in **Redis**, never in a JavaScript object. Counters use an atomic Lua script (or `INCR` with `EXPIRE` set in the same call). Responses are `429 RATE_LIMITED` with a `Retry-After` header.

| Endpoint group | Per IP | Per identity |
|---|---|---|
| Sign-up | 20 per hour | 5 per hour per email |
| Login | 10 attempts per 10 minutes per IP (every attempt counts) | 5 failed attempts per 10 minutes per email. A successful login resets the email counter. |
| Magic link and password reset request | 20 per hour | 5 per hour per email |
| Invite creation | 60 per hour | 20 per hour per Owner, 50 per day per team |
| Invite preview and accept | 30 per hour | 20 per hour per user (accept only) |
| Payment initiation and quote | 30 per hour | 5 per minute per user, 20 per hour per team |
| Everything else | 300 per min | 600 per min per user |


- Failure mode: if Redis is down, login, sign-up, magic link request, password reset request, invite creation, invite preview, invite accept and payment routes fail closed (503), other routes fail open and log a warning. `SECURITY.md` explains why.
- AC: A test proves the limit holds across two server processes (shared Redis state) and survives a server restart.
- AC: Behind the host's proxy, the server must read the real client IP (`trust proxy` set correctly). Without it, every user looks like the same IP and one abusive client could lock everyone out. A test sends `X-Forwarded-For` and proves limits apply per client.

### 12.6 Background jobs

**FR-SYS-06** (M) `Brief: SH-06, SH-01, PN-02`
BullMQ queues: `notifications`, `emails`, `webhooks`, `billing` (renewals, grace, retries), `maintenance` (receipts, expiry, reconciliation).
- All slow or unreliable work runs as a job: push, email, webhook processing, renewals.
- Defaults: 5 attempts, exponential backoff starting at 5 seconds. After the last attempt the job stays in the failed set (not auto-removed). A script (`npm run jobs:failed`) lists failed jobs.
- Jobs use deterministic job ids (for example `webhook:<eventId>`) so enqueueing the same work twice creates one job.
- **Reconciler (maintenance job):** every minute, re-enqueue `webhook_events` that are stored but not processed after 60 seconds. This closes the gap between "event stored" and "job enqueued" if the server crashes between them.
- Workers run **inside the web process** behind `RUN_WORKERS=true`, because a separate always-on worker costs money on a free tier. They can be split out later with no code change.
- Free-tier hosting can **spin down when idle**, which delays jobs and the first webhook. The deployed backend uses an external uptime ping to stay awake. `ARCHITECTURE.md` documents the trade-off. Verify the host's current free-tier behavior at deployment time.

### 12.7 Idempotency and observability

**FR-SYS-07** (M) `Brief: SH-07`
Idempotency is specified in FR-BILL-06 and webhooks in FR-BILL-05. The same event id or key never produces a second effect.

**FR-SYS-08** (M) `Brief: SH-08`
- Every request logs (Pino, JSON): `requestId`, `userId`, `teamId` (when present), `route`, `method`, `status`, `durationMs`, and `result`.
- Every job attempt logs: `queue`, `jobId`, `attempt`, `result`, `durationMs`, `error`.
- Payment logs also carry `paymentAttemptId` and `txRef`, so a payment can be traced end to end.
- Never log passwords, tokens, full card data, or webhook secrets. A redaction list is configured and tested.
- Sentry runs on the server and in the app, tagged with release and environment.
- AC: `ARCHITECTURE.md` includes a worked trace answering: "What happened to this user's payment at 3:14pm?", using real log lines from a test payment.
- AC: Log retention on the host is short. Capture a sample trace as a saved file in `docs/` for the demo.

### 12.8 Load testing

**FR-SYS-09** (M) `Brief: BD-05, SH-09, DL-07`
- `/load-tests` holds k6 scripts and `docs/load-test-report.md`.
- Scenario 1: **200 virtual users load the activity feed** at once. Record p50, p95, p99, requests per second, and error rate, **with caching off and with caching on**.
- Scenario 2: the same for the shift calendar.
- The report states the environment (host plan, database tier) honestly, the unexpected findings, and what was changed because of them.
- Targets are set **after the baseline run** so they are real, not invented. The report records them.

---

## 13. Security

**FR-SEC-01** (M) `Brief: SE-01`
Server-enforced permissions, with the Staff delete-shift test (see FR-PERM-01).

**FR-SEC-02** (M) `Brief: SE-02`
Team isolation with tests (see FR-PERM-02).

**FR-SEC-03** (M) `Brief: SE-03`
Every request body, query string, and path param is validated with Zod. Unknown fields are rejected. A request that fails validation returns `400 VALIDATION_ERROR` and never reaches business logic.
- AC: A test walks the route table and proves every route has a Zod schema attached.

**FR-SEC-04** (M) `Brief: SE-04`
Rate limiting (see 12.5).

**FR-SEC-05** (M) `Brief: SE-05`
No secrets in the app bundle.
- The only `EXPO_PUBLIC_` variables are:
  - `EXPO_PUBLIC_API_URL`: a public URL. Safe, because anyone can see which server an app talks to.
  - `EXPO_PUBLIC_SENTRY_DSN`: Sentry DSNs are designed to be public. They only allow sending events, not reading them.
- AC: A script lists every `EXPO_PUBLIC_` variable in the repo and fails the build if it finds one not on this list.
- AC: `SECURITY.md` repeats this list with the reasons.

**FR-SEC-06** (M) `Brief: SE-06, SH-11`
`docs/SECURITY.md` lists **8 threats** and how each is handled, with a link to the test or code that proves it:
1. Stolen access token. Limited by a 15-minute life and the revocation set.
2. Stolen or replayed refresh token. 30-day lifetime, rotation, and family revocation on reuse (decision record 0005).
3. Role bypass by calling the API directly. Server-side role middleware and the matrix tests.
4. Cross-team data access (IDOR). `teamId` required in every repository function, 404 on mismatch, isolation tests.
5. Secrets in the repo or app bundle. Env vars only, `.env.example`, bundle audit script, secret scan of history.
6. Forged or replayed webhooks. Signature check, provider re-verification, unique event ids.
7. Double charging or replayed payment requests. Idempotency keys, conditional updates, ledger.
8. Brute force and abuse of login, reset, and invites. Redis rate limits, uniform responses, single-use expiring tokens.

Bonus items to document: deep-link hijacking by another app registering the same scheme (tokens are single use and short lived, and consuming one needs the server call), and the Redis-down trade-offs.

---

## 14. Mobile app specification

The design system (Angel's, in `docs/design-system/`) defines every color, type style, spacing step, radius, shadow, component, and the light and dark themes. The agent builds screens **only** from design system tokens and components. Hard-coded colors or magic numbers are bugs.

### 14.1 Screens

| Group | Screens |
|---|---|
| Auth | Welcome, sign up, log in, magic link sent, magic link landing, forgot password, reset password |
| Onboarding | First-run choice (`Welcome to Rota`), Your invites (pending list and paste invite code), Create team, choose plan and pay (checkout and result), accept invite |
| Teamless home | Schedule, Team, and Activity tabs empty state (`No team yet` on Team, `No schedule yet` on Schedule, `No activity yet` on Activity, with Create a team and Join a team); Settings works normally |
| Schedule | Week view with day strip, shift detail, create or edit shift (Manager), "My shifts" filter |
| Swaps | Request swap (choose colleague), my requests, pending approvals (Manager) |
| Activity | Feed with infinite scroll and pull to refresh |
| Team | Members list, member detail (role change, remove), invites (create, revoke, copy link) |
| Billing (Owner) | Plan and seats overview, change plan or seats (quote), checkout result, ledger history, past-due and restricted banners |
| Settings | Quiet hours, time zone, notification types, language, theme, my devices, active team, log out, log out of all devices |
| System | Offline banner, "No longer available", forced-restricted state, error and empty states |

### 14.2 States (every list and data screen)

**FR-UI-01** (M) `Brief: PG-04, F-03`
Each data screen has: loading (skeleton), empty (designed), error with retry, and offline (cached data with "Last updated"). A blank screen is a bug.
- **Cold-start & wake patience**: When connecting to a sleeping free backend (~1 minute spin-up), the mobile app provides patient loading indicators with non-blocking feedback and appropriate HTTP client timeouts (e.g. 60–90 seconds) before showing an error state. Demonstration procedures require waking the server beforehand (decision record 0018).

### 14.3 Navigation and links

- Expo Router. Tabs: Schedule, Team, Activity, Settings (Billing sits inside Team for the Owner). Tabs appear as their features ship. In Milestone 2 the tab bar shows Team and Settings. Schedule and Activity are added in Milestone 3 (decision 0038). Verified users without a team start on the first-run choice screen (`/start`), and can also enter the main four-tab shell via `"Skip for now"` (session-only) or stay in `/home` if their last team is removed while inside `/home` (decision 0054).
- URL scheme `rota://`. Deep link routes: `invite`, `magic`, `reset`, `pay-return`, `shift/:id`, `swap/:id`, `billing`.
- **Dev build, not Expo Go.** Push notifications need a development build made with EAS Build.
- **SPIKE S2:** Android push needs Firebase Cloud Messaging credentials set up for the EAS build. Prove a real push reaches Angel's phone before building the notification features.

### 14.4 Client state

| Data | Where |
|---|---|
| Access, refresh, and pending invite tokens (plus invite preview and auto-accept state) | `expo-secure-store` |
| Server data (shifts, roster, feed, settings, billing) | TanStack Query cache |
| Upcoming shifts for offline | TanStack Query persisted cache (async storage persister) |
| Active tab, active team id, form drafts, toasts, hydrated pending invite state | Zustand |

The persisted cache holds schedule data only, never tokens, pending invites, or billing details. Access and refresh tokens are cleared on logout; pending invites are cleared on accept, 410 (after refetching `/me`), explicit dismiss ("Not now"), Settings logout/logout-all, and after 7 days (decision record 0040).

---

## 15. Configuration and engineering rules

### 15.1 Environment variables (names only, no values)

Server `.env.example`:

```
NODE_ENV  PORT  PUBLIC_BASE_URL  APP_SCHEME
DATABASE_URL  DIRECT_URL                         (global, pooled and direct)
DATABASE_READ_URL                                (global read, may equal primary)
SHARD_0_URL  SHARD_0_DIRECT_URL  SHARD_0_READ_URL
SHARD_1_URL  SHARD_1_DIRECT_URL  SHARD_1_READ_URL
SHARD_COUNT
REDIS_URL
JWT_ACCESS_SECRET                                (required in production, min 32 characters, no placeholders)
SMTP_HOST  SMTP_PORT  SMTP_USER  SMTP_PASS  EMAIL_FROM
FLUTTERWAVE_PUBLIC_KEY  FLUTTERWAVE_SECRET_KEY  FLUTTERWAVE_WEBHOOK_SECRET_HASH
CARD_TOKEN_ENCRYPTION_KEY
EXPO_ACCESS_TOKEN
SENTRY_DSN
RUN_WORKERS  CACHE_ENABLED
```

Refresh tokens are random opaque strings hashed with SHA-256, so no refresh-token secret is needed. The exact Flutterwave variable names are confirmed in SPIKE S1 (decision record 0015).

App `.env.example`: `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SENTRY_DSN`. Nothing else.

### 15.2 Engineering rules (copied into `AGENTS.md` and `.agents/rules/`)

**FR-ENG-01** (M) `Brief: SH-10`
Money is whole integers in cents. No floats, no decimals, anywhere in code, the database, or API payloads. Conversion to a decimal happens only at the Flutterwave boundary and is covered by a test.

**FR-ENG-02** (M) `Brief: SH-11`
No secrets in the repo or the app. All config comes from environment variables. Every repo area has a `.env.example`. If a key is ever committed, rotate it at the provider. Deleting the file is not enough.

**FR-ENG-03** (M) `Brief: SH-14`
Conventional Commits. Feature branches. One pull request per feature, with a description and screenshots, merged by Angel. A decision record in `docs/decisions/` for every important choice (problem, options, choice, why).

**FR-ENG-04** (M) `Brief: SH-12`
After the agent helps build a feature, Angel writes a short explain-back paragraph in his own words in `docs/LEARNING-LOG.md`. The agent never writes these.

**FR-ENG-05** (M) `Brief: SH-13, DL-09`
The part ends with one LinkedIn post about one specific technical decision (suggested topic: the double-charge protection, or why the feed uses cursors). Angel writes it. It is not code work.

**FR-ENG-06** (M) `Brief: SH-01, SH-02`
The stack and the Android development build follow section 5 and section 14.3.

**FR-ENG-07** (M)
Never trust the client. Every check that matters (identity, role, team scope, price, seat limit, payment result) happens on the server.

**FR-ENG-08** (M)
Database migrations run only from the owner's computer through the guarded migration runner (`npm run db:migrate:all`) using direct database connection addresses (with `ENV_FILE` selecting the target environment file, e.g. `ENV_FILE=.env.neon`); migrations never run automatically from the hosted server or build command.

---

## 16. Deliverables

**FR-DEL-01** (M) `Brief: DL-01, DL-04, DL-10`
Public repo `rota-mobile-app` with the documents below. The **top of the README** shows: a one-line description, a GIF of the app, the Android build download link, and the demo video link.
- `README.md` (including the app store billing section)
- `docs/ARCHITECTURE.md`, `docs/STATE.md`, `docs/SECURITY.md`, `docs/SHARDING.md`, `docs/LEARNING-LOG.md`
- `docs/decisions/` (decision records)

**FR-DEL-02** (M) `Brief: DL-02`
An Android development build, downloadable from an EAS link.

**FR-DEL-03** (M) `Brief: DL-03`
A deployed backend with a working `/api/v1/health`.

**FR-DEL-04** (M) `Brief: DL-05`
An architecture diagram (Mermaid or Excalidraw, committed to the repo) showing app, API, global database, both shards, Redis, workers, Flutterwave, Expo push, and email.

**FR-DEL-05** (M) `Brief: DL-06`
`docs/test-results.md` containing real test output for permissions, team isolation, and proration.

**FR-DEL-06** (M) `Brief: DL-07`
`docs/load-test-report.md` and the scripts in `/load-tests`.

**FR-DEL-07** (M) `Brief: DL-08`
A demo video of 3 minutes or less showing the product first, then one technical deep dive. Angel records it.

**FR-DEL-08** (M) `Brief: IQ-01, IQ-02, IQ-03, IQ-04, IQ-05, IQ-06, IQ-07, IQ-08`
Angel can answer the eight interview questions. Appendix B shows where each answer is supported.

---

## 17. Testing

Tools: Vitest and Supertest for the server, against a real test database and Redis (not mocks for the database). k6 for load. The app gets unit tests for pure logic and a written manual device checklist.

**Must-have automated tests**

| Area | Test |
|---|---|
| Permissions | Every row of the matrix, per role. Staff `DELETE` shift returns 403 and the shift remains |
| Isolation | Two teams. Every read and write endpoint across the boundary returns 404 |
| Auth | Refresh rotation. Refresh reuse revokes the family. Logout-all kills an access token on the next request. Reset token single use. Magic link single use and expiry |
| Seats | Starter cannot invite a sixth. Two simultaneous invites at the limit: one succeeds, one gets 409 |
| Proration | All 17 cases in section 9.4. The property test |
| Webhooks | Invalid signature rejected. Same event three times processes once. Stale attempt handled. Job retry is safe |
| Idempotency | Same key and body returns the stored response. Same key and a different body returns 422. Concurrent duplicate returns 409 |
| Ledger | Update and delete are blocked by the trigger. Rebuild from ledger equals stored state |
| Renewal | Failure starts grace. Notification schedule. Grace expiry restricts. Payment restores. Scheduled downgrade applies. Carry-forward is added |
| Restricted mode | Every write route is blocked for a restricted team |
| Feed | Identical timestamps lose nothing. New events between pages do not disturb page 2 |
| Swaps | Double approval: exactly one wins. One pending swap per shift |
| Quiet hours | Overnight range, different time zone, urgent bypass, disabled type |
| Rate limits | Holds across two processes and after restart |
| Replication | Lagging read client plus read-your-own-writes |
| Validation | Every route has a Zod schema |
| Bundle audit | Only the two allowed `EXPO_PUBLIC_` variables exist |
| Email verification | Unverified account cannot log in or accept an invite. The invite takeover attempt fails. Sign-up response is identical for new and existing emails |
| Billing concurrency | A second change while one is in progress returns 409. A renewal and an Owner change do not overlap |
| Price direction | Cases 14 and 15 in section 9.4 |
| Scheduled change | A new request replaces it. The Owner can cancel it. It is skipped when seats no longer fit. Rebuild from the ledger still matches |
| Client IP | Rate limits apply per real client IP behind a proxy |
| Webhook verification | Constant-time verif-hash check plus mandatory transaction verification via provider endpoint |

---

## 18. Milestones

Each milestone ends with a **Definition of Done**. Work in thin vertical slices. No dates are fixed here. Order is fixed.

| # | Milestone | Definition of Done |
|---|---|---|
| M0 | **Foundations and spikes** | Monorepo, `AGENTS.md`, rules, `.env.example`. Local native PostgreSQL and hosted Neon instance migrated across three databases (`rota_global`, `rota_shard_0`, `rota_shard_1`) with SHA-256 routing (0001, 0014, 0019). Local and hosted Redis connected. **S1** Flutterwave USD checkout, webhook `verif-hash`, minimum amount, and token charge proven (0015). **S2** push token receives push in foreground and background on EAS dev build (0016). **S3** emailed HTTPS link opens app via `rota://` (0017). **S4** dual Prisma clients migrate and query cleanly with cross-shard isolation (0014). Deployed backend live on Render with deep `/health` (all 3 DBs + Redis ok) and guarded migrations (0018). |
| M1 | **Auth** | Sign-up with email verification, login, magic link, refresh rotation with reuse detection, logout, logout-all, password reset. Secure store on the app. Auth tests green |
| M2 | **Teams, roles, invites, permissions** | Create team, invite with seat check, accept via link, role middleware, isolation and permission tests green |
| M3 | **Shifts, swaps, feed** | Shifts and swaps with all rules. Cursor feed with the index, `EXPLAIN ANALYZE` before and after, 10,000 seed. FlashList feed with all states. Optimistic swap with rollback |
| M4 | **Shift cover, settings, push, jobs** | Shift cover (`FR-COVER-01` to `FR-COVER-04`) live on server and mobile. Settings synced and obeyed. Device tokens. Notification job with channels, quiet hours, invalid-token cleanup, deep links. Offline shifts |
| M5 | **Billing** | Plans, proration with all tests, checkout, verified webhook job, idempotency, ledger and rebuild, seat limits, renewal and grace and restricted mode |
| M6 | **Backend standard proof** | Pooling numbers, read and write routing with read-your-own-writes, sharding doc, caching with invalidation, k6 load tests with report |
| M7 | **Hardening and delivery** | Sentry on both sides, bundle audit, `SECURITY.md`, `STATE.md`, `ARCHITECTURE.md`, diagram, `test-results.md`, README top section, store billing section, build link, demo video script |

### Milestone Spike Follow-ups and Gates

- **M0 Follow-up**: **RESOLVED (PASS).** Retested cold-start push delivery (S2/Q-11) and cold-start deep-link token survival (S3) on standalone preview build APK (`69083566-1307-4d95-902e-7e262a1fa2d8`); both succeeded end to end on physical Android device (decision records 0016, 0017, 0023).
- **M1 Gate**: Revisit email transport due to Render free SMTP port blocks (25, 465, 587) (email transport was revisited. Brevo SMTP over port 2525 delivers from Render free (decision record 0021), and a real verification email from the live server reached an inbox on 2026-10-28 from a free Gmail sender address (decision record 0023)); visible "Open Rota" fallback button and 2-second delayed notice on landing page verified on physical device (decision records 0017, 0018, 0023).
- **M4 Gate**: Implement plan for sleeping server in-process background workers and cron (evaluating external keep-alive ping, paid tier, or wake catch-up job); evaluate persistent Redis for BullMQ jobs due to Render Key Value being in-memory only (decision record 0018).
- **M5 Gate**: Revisit Flutterwave webhook arrival at a sleeping server, relying on provider retries, idempotency, and reconciliation sweep on wake (decision record 0018).
- **M5 Gate**: Switch new teams to PENDING_PAYMENT and enable the team status gate: flip TEAM_INITIAL_STATUS and reset the teams.status schema default with a new migration (decision record 0035).
- **M6 Gate**: Create a Neon read replica compute before Milestone 6 and configure its pooled address in `DATABASE_READ_URL`, `SHARD_0_READ_URL`, and `SHARD_1_READ_URL` to prove read routing with separate read clients and read-your-own-writes (FR-SYS-01, FR-SYS-02).

---

## 19. Risks

| ID | Risk | Response |
|---|---|---|
| R-01 | Flutterwave token charges require 3DS authentication without NOAUTH, and webhooks only authenticate the caller | Asynchronous renewal flow sends 3DS redirect link to Owner during grace; webhook handler re-verifies via verify endpoint before any state change (decision records 0015, 0018). |
| R-02 | First mobile app: EAS builds, Firebase credentials for Android push, and deep links are new | Spikes S2 and S3 in M0. Start the first EAS build on day one |
| R-03 | Two Prisma clients and three databases complicate migrations and tests | SPIKE S4. One script runs migrations for all three |
| R-04 | Free web service sleeps after 15m (Render health checks do not keep awake), taking ~1m to wake; jobs do not run while asleep; workspace shares 750 free hours | External keep-alive ping for demos, client patient loading states, idempotency and webhook provider retries, BullMQ catch-up on wake, monitor shared workspace hours (decision record 0018). |
| R-05 | No cross-database transactions between global and shard data | Fixed operation order and idempotent retry jobs, documented in `SHARDING.md` |
| R-06 | A crash between a database commit and a job enqueue can lose a push notification | Accepted for push (low impact). Webhook processing is protected by the reconciler |
| R-07 | Scope is large for one person | Milestones are ordered by value. Anything unfinished is cut from the end of M7, never from M0 to M5 |
| R-08 | Render free tier blocks outbound SMTP ports 25, 465, and 587; Gmail SMTP volume limits | At Milestone 1, pick an SMTP provider reachable on a port Render does not block, keeping D-06. Evaluate other routes only if that fails (decision record 0018). |
| R-09 | Host log retention is short, but the task needs traceable payment logs | Save a real trace into `docs/` during testing |

---

## Appendix A: Traceability matrix (brief to PRD)

Every item from the project brief, mapped to the PRD requirement that covers it.

| Brief ID | Brief item | PRD requirement |
|---|---|---|
| F-01 | Sign up, log in, log out, invite by email or link | FR-AUTH-01, FR-AUTH-04, FR-TEAM-02 |
| F-02 | Role-based permissions | FR-PERM-01, FR-TEAM-04 |
| F-03 | Shift calendar and paginated activity feed | FR-SHIFT-01, FR-SHIFT-02, FR-FEED-01 |
| F-04 | Swap requests with approval | FR-SWAP-01, FR-SWAP-02 |
| F-05 | Seat-based plans with proration | FR-BILL-01 to FR-BILL-08 |
| F-06 | Push for shift changes, swaps, approvals | FR-PUSH-04, FR-PUSH-05 |
| F-07 | Settings synced and respected by server | FR-SET-01, FR-SET-05 |
| F-08 | Offline viewing of upcoming shifts | FR-OFF-01 |
| PG-01 | Cursor pagination | FR-FEED-01 |
| PG-02 | Index and EXPLAIN ANALYZE | FR-FEED-02 |
| PG-03 | FlashList, infinite scroll, pull to refresh | FR-FEED-04 |
| PG-04 | Loading, empty, end, error states | FR-FEED-04, FR-UI-01 |
| PG-05 | No duplicate requests on fast scroll | FR-FEED-04 |
| PG-06 | Seed 10,000 records | FR-FEED-03 |
| ST-01 | TanStack Query for server data | FR-STATE-01 |
| ST-02 | One client state tool | FR-STATE-02 |
| ST-03 | Optimistic updates with rollback | FR-SWAP-03, FR-SET-04 |
| ST-04 | Persisted shifts with last updated | FR-OFF-01 |
| ST-05 | STATE.md | FR-STATE-03 |
| AU-01 | Email and password plus magic link | FR-AUTH-01, FR-AUTH-07 |
| AU-02 | Secure store for tokens | FR-AUTH-02 |
| AU-03 | Rotating refresh tokens with reuse rejection | FR-AUTH-03 |
| AU-04 | Log out of all devices | FR-AUTH-04 |
| AU-05 | Invite deep link | FR-LINK-01, FR-TEAM-02, FR-TEAM-03 |
| AU-06 | Single-use expiring reset token | FR-AUTH-05, FR-LINK-01 |
| SE-01 | Server-side permissions and test | FR-PERM-01, FR-SEC-01 |
| SE-02 | Team isolation and test | FR-PERM-02, FR-SEC-02 |
| SE-03 | Zod validation | FR-SEC-03 |
| SE-04 | Redis rate limits | FR-AUTH-06, FR-SEC-04, FR-SYS-05 |
| SE-05 | No secrets in bundle, list EXPO_PUBLIC_ | FR-SEC-05 |
| SE-06 | SECURITY.md with 8 threats | FR-SEC-06 |
| PY-01 | Server-side proration with documented rule | FR-BILL-03 |
| PY-02 | 8 or more proration tests | FR-BILL-04 |
| PY-03 | Verified webhook decides success | FR-BILL-05 |
| PY-04 | Signature, job, event ids | FR-BILL-05 |
| PY-05 | Idempotency keys | FR-BILL-06 |
| PY-06 | Append-only ledger, rebuildable | FR-BILL-07 |
| PY-07 | Server seat limits | FR-BILL-02, FR-TEAM-02 |
| PY-08 | Grace period, notifications, restricted | FR-BILL-08 |
| PY-09 | Exact plans in cents | FR-BILL-01 |
| PN-01 | Register push token per device | FR-PUSH-01 |
| PN-02 | Send from a job | FR-PUSH-02, FR-SYS-06 |
| PN-03 | Delete invalid tokens | FR-PUSH-03 |
| PN-04 | Tap opens exact screen | FR-PUSH-04 |
| PN-05 | Type toggles | FR-PUSH-05 |
| PN-06 | Quiet hours and time zone | FR-PUSH-06 |
| SS-01 | Settings on server | FR-SET-01 |
| SS-02 | Sync across devices | FR-SET-03 |
| SS-03 | Conflict rule with weakness | FR-SET-02 |
| SS-04 | Job checks quiet hours | FR-PUSH-06 |
| SS-05 | Optimistic settings | FR-SET-04 |
| BD-01 | Pooling justified | FR-SYS-01 |
| BD-02 | Read and write routing | FR-SYS-02 |
| BD-03 | Sharding simulation | FR-SYS-03 |
| BD-04 | Redis caching with invalidation | FR-SYS-04 |
| BD-05 | 200-user feed load test | FR-SYS-09 |
| SH-01 | Required stack | Section 5, FR-ENG-06 |
| SH-02 | EAS Android dev build | Section 14.3, FR-ENG-06 |
| SH-03 | Store billing README section | FR-BILL-09 |
| SH-04 | Caching rules | FR-SYS-04 |
| SH-05 | Redis rate limiting per user and IP | FR-SYS-05 |
| SH-06 | Backoff and failed list | FR-SYS-06 |
| SH-07 | Idempotency | FR-SYS-07, FR-BILL-05, FR-BILL-06 |
| SH-08 | Observability | FR-SYS-08 |
| SH-09 | k6 folder and report | FR-SYS-09 |
| SH-10 | Money in minor units | FR-ENG-01 |
| SH-11 | No secrets, .env.example | FR-ENG-02, FR-SEC-06 |
| SH-12 | LEARNING-LOG.md | FR-ENG-04 |
| SH-13 | LinkedIn post | FR-ENG-05 |
| SH-14 | Conventional commits, PRs, decision records | FR-ENG-03 |
| DL-01 | Public repo | FR-DEL-01 |
| DL-02 | Android build link | FR-DEL-02 |
| DL-03 | Deployed backend | FR-DEL-03 |
| DL-04 | Documents | FR-DEL-01 |
| DL-05 | Architecture diagram | FR-DEL-04 |
| DL-06 | Test results | FR-DEL-05 |
| DL-07 | Load test report | FR-DEL-06 |
| DL-08 | Demo video | FR-DEL-07 |
| DL-09 | LinkedIn post | FR-ENG-05 |
| DL-10 | README top section | FR-DEL-01 |
| IQ-01 to IQ-08 | Interview questions | FR-DEL-08, Appendix B |

Supporting requirements not tied to one brief item: FR-TEAM-01 (team creation), FR-TEAM-05 (team switcher), FR-SHIFT-03 (cache hook for BD-04), FR-ENG-07 (never trust the client), FR-AUTH-07 (email verification, protects the invite flow).

---

## Appendix B: Interview questions and where the answer lives

| # | Question | Answer is supported by |
|---|---|---|
| IQ-01 | Why cursor pagination instead of offset? Show what breaks with offset. | FR-FEED-01 tests (new events between pages, identical timestamps), `EXPLAIN ANALYZE` evidence |
| IQ-02 | A Staff user calls delete shift in Postman. What stops them? | FR-PERM-01: role middleware on the server, the automated 403 test. The app hiding the button is cosmetic |
| IQ-03 | Your access token is stolen. What can the attacker do and for how long? | FR-AUTH-03 and FR-AUTH-04: at most 15 minutes, less if the session is revoked (the Redis revocation set is checked every request). Refresh tokens rotate, and reuse revokes the family |
| IQ-04 | Charge if a Team customer adds 3 seats with 12 days left of 30? | FR-BILL-03 worked example: **360 cents** (credit 2000, cost 2360) |
| IQ-05 | The provider sends the same webhook three times. | FR-BILL-05: unique `(provider, providerEventId)`, one job, conditional update on the attempt |
| IQ-06 | Quiet hours changed offline, then on the tablet. Which wins and why? | FR-SET-02: the change the server received last wins per setting. Settings edits are allowed offline (optimistic, paused while offline and resumed on reconnect, decision record 0006). The weakness is that a late upload of an old offline edit wins |
| IQ-07 | Why `team_id` as the shard key? When does it fail? | FR-SYS-03 and `SHARDING.md`: keeps a team's data together. Fails on a very large team (hot shard) and on cross-team queries |
| IQ-08 | Why are push notifications sent from a job, not the request? | FR-PUSH-02: push is slow and unreliable. A job gives retries with backoff, a failed list, quiet-hours delay, and keeps the request fast |

---

## Appendix C: Audit record

This PRD was audited twice: once on the first draft (v0.9) and once on the full document after the fixes (v1.0). Every finding below is fixed in this version.

### C.1 Method

- **Scripted checks.** All 88 brief items are tagged in requirement bodies and mapped in Appendix A. Every `FR-`, `D-`, `Q-`, `R-` reference points to a defined item. Every section reference has a heading. There are no em dashes.
- **Numeric checks.** Every billing number was computed with integer math in code before it went into the document.
- **Hostile read.** The document was read twice as a reviewer trying to break it, looking for contradictions, security holes, and rules that fail on real inputs.

### C.2 Findings

| ID | Severity | Finding | Fixed in |
|---|---|---|---|
| A-01 | High | With this price table, a plan "upgrade" can lower the price and a "downgrade" can raise it. Team with 55 seats costs 17000 cents and Business with 55 seats costs 15000, so the draft formula returned -1333 cents, a refund the product never gives | D-19, FR-BILL-02, FR-BILL-03, cases 14 to 16 |
| A-02 | High | Email-bound invites protected nothing without verified emails. An attacker could register the invited email first and accept the invite | FR-AUTH-07, FR-TEAM-01, FR-TEAM-03 |
| A-03 | High | Two billing changes, or a renewal and a change, could overlap and compute amounts from stale state | FR-BILL-05 |
| A-04 | Medium | Per-IP rate limits behind a proxy would treat every user as one IP | FR-SYS-05 |
| A-05 | Medium | Webhook signatures need the raw request body | FR-BILL-05 |
| A-06 | Medium | Unclear whether the Owner counts as a seat | D-20, Q-09 |
| A-07 | Medium | Cursor timestamp precision could skip rows in the same millisecond | FR-FEED-01 |
| A-08 | Medium | Payments could not be tested without the real provider | FR-BILL-05 (provider adapter and fake) |
| A-09 | Low | Q-08 was referenced but not defined | Q-08 |
| A-10 | Low | Offline scope, payment polling timeout, unknown webhook events, non-member 404 | FR-OFF-01, FR-BILL-05, FR-PERM-02 |
| A-11 | Info | Four requirements were missing from the traceability matrix | Appendix A note |
| A-12 | Medium | No rule for what happens when a scheduled change meets a new request, and the ledger kinds could not record a change that mixes plan and seats | FR-BILL-02, FR-BILL-07, API, case 17 |
| A-13 | Low | D-16 wording contradicted D-19, and test cases 10 and 11 did not state their seat limits | D-16, cases 10 and 11 |
| A-14 | Low | Shard routing was described two ways (derived hash and stored source of truth) | FR-SYS-03, sections 10.1 and 10.2 |
| A-15 | Info | Section 3 said every decision was settled with Angel. D-19 and D-20 came from the audit | Section 3 intro |

### C.3 Numeric verification

- The brief's example (Starter to Team, 20 days left) gives 2000 cents.
- The interview question (Team adds 3 seats, 12 days left) gives **360 cents**.
- Case 7 (two changes in one period) totals 6500 cents, which equals the time-weighted cost exactly (400 + 2500 + 3600).
- Rounding drift was tested on 134,953 random sequences of price-raising changes. The worst error was **0.67 cents per change**.
- Team costs more than Business from 39 seats up (12200 against 12000 cents). This is why D-19 exists.

### C.4 Not verified from here

Each item is tied to a spike or a deployment-time check, so the build never rests on a guess.

| Assumption | Where it is tested |
|---|---|
| Flutterwave test mode accepts USD with test cards | SPIKE S1 |
| Flutterwave's smallest accepted charge | SPIKE S1 (Q-08) |
| Flutterwave can charge a saved card token in test mode | SPIKE S1 (Q-04) |
| The exact webhook signature header and method | SPIKE S1 |
| Android push needs Firebase credentials in the EAS build and works end to end | SPIKE S2 |
| An emailed HTTPS link opens the app on Angel's phone | SPIKE S3 |
| Two Prisma clients migrate and query cleanly | SPIKE S4 |
| Free-tier hosting behavior (spin-down, Redis limits, database connection caps) | Checked at deployment in M0 |
| Gmail SMTP volume limits | Watched during M1 |
| Current Apple and Google in-app purchase policy for business subscriptions | Angel verifies before writing the README section |

### C.5 Decisions still needing a human

| Item | Who | Default if no answer |
|---|---|---|
| Q-01: "up to N seats" means included seats | Angel | Yes |
| Q-09: Owner counts as a seat | Angel | Yes |
| Q-02: platform cap on total seats | Angel | 200 |
| Q-06: what counts as urgent for quiet hours | Angel | Shift starting within 12 hours |

### C.6 Residual risks accepted

- A crash between a database commit and a job enqueue can lose a push notification. Accepted for push. Webhooks are protected by the reconciler.
- Revocation checks fail open if Redis is down, so a revoked access token could work for up to 15 minutes. Login, reset, and payment routes fail closed. Both choices are documented in `SECURITY.md`.
- Every request does a primary-database lookup for membership and team status, because roles and billing status are never cached. The load test will show the cost. If it is too high, a short-lived cache with explicit invalidation is the first option, and it needs a decision record.
- The scope is large for one person. The milestone order protects the highest-value work. Cuts come from the end of M7, never from M0 to M5.

### C.7 Changes in this version

| Version | Date | Changes |
|---|---|---|
| 1.2 | 2026-10-18 | Adopt provider-neutral PostgreSQL (native local PostgreSQL for dev/test, hosted provider chosen at deploy, decision record 0001). Record seven PRD gap decisions: email verification route (/l/magic, decision 0002), push ticket ids column in notification_deliveries (decision 0003), 2-minute timeout for stuck idempotency rows (decision 0004), 30-day refresh token lifetime (decision 0005), offline settings edits permitted (decision 0006), payment attempt statuses INITIATED/SUCCEEDED/FAILED/EXPIRED (decision 0007), and grace period notification schedule at day 0/1/2 (decision 0008). |
| 1.3 | 2026-10-24 | Record Spike S1–S4 results and Milestone 0 hosted deploy outcomes: select Neon PostgreSQL as hosted provider across 3 databases (0019); record Render free SMTP port blocks on D-06 and R-08 with Q-10; note Render Key Value in-memory limitation on D-11; document Render free web service sleep (15m), wake (~1m), worker suspension, and shared hours (0018); add verify:dist and client copy to backend build (0018); resolve Q-03 (USD pass), Q-04 (token charge pass with 3DS condition), and Q-08 (100c platform rule) (0015); add open questions Q-11 (swiped-away push) and Q-12 (Neon read replica before M6); update FR-LINK-01 landing notice delay (0017); update FR-PUSH-03 with 15-minute receipt window (0016); update FR-BILL-05 with verif-hash constant-time verification, mandatory verify re-check, and tokenized charge required params (0015); update FR-BILL-08 with async 3DS renewal flow (0015); add mobile patient loading guidance (0018); update Section 15.1 env vars with FLUTTERWAVE_PUBLIC_KEY, FLUTTERWAVE_WEBHOOK_SECRET_HASH, and production JWT secret check (0015, 0018); add FR-ENG-08 migration runner rule; update M0 Definition of Done; establish milestone gates for M0–M6; update risks R-01, R-04, and R-08. |
| 1.4 | 2026-10-24 | Add acceptance criteria to FR-AUTH-01 and FR-AUTH-05: expired or unknown one-time tokens return 410 TOKEN_USED with "This link is no longer valid"; record decision 0020 on EAS preview build timing before Phase 9; add sign-up rate limit row to Section 12.5 and FR-AUTH-06 (20/hr per IP, 5/hr per email, decision 0021). |
| 1.5 | 2026-10-25 | Add acceptance criterion to FR-LINK-01: /l/magic opened without a token opens the app on the sign-in screen and does not show an error (decision record 0022). |
| 1.6 | 2026-10-26 | Align Redis failure-mode rule with decision 0021: login, sign-up, magic link request, password reset request and payment routes fail closed (503), other routes fail open and log a warning. |
| 1.7 | 2026-10-28 | Resolve Q-11 and M0 follow-ups (cold-start push delivery and cold-start deep-link token survival) following successful retest on EAS preview build APK (build id 69083566-1307-4d95-902e-7e262a1fa2d8); verify landing page fallback button and 2-second notice delay on physical device (decision record 0023). |
| 1.8 | 2026-11-19 | Remove class and deadline framing from the prose. Facilitator questions Q-01 and Q-09 are owned by Angel. No requirement IDs or Brief tags changed. |
| 1.9 | 2026-11-21 | Remove magic-link sign-in toggle from the login UI (decision record 0028). Server routes and /magic screen remain for email verification. |
| 1.10 | 2026-11-21 | Enforce 6-rule password policy (length 10-128, uppercase, lowercase, number, symbol, and no whitespace anywhere) on server sign-up and password reset confirm; reject whitespace with inline error in app and 400 on server (decision records 0027 and 0029). |
| 1.11 | 2026-11-23 | Update login rate limit (FR-SYS-05): 10 attempts per 15 minutes per IP (every attempt counts); 5 failed attempts per 15 minutes per email; a successful login resets the per-email counter (decision record 0032). |
| 1.12 | 2026-11-24 | Update login rate limit window (FR-SYS-05): change window from 15 minutes to 10 minutes (600 seconds) for both IP and email (decision record 0033). |
| 1.13 | 2026-11-24 | Set new teams initial status to ACTIVE for Milestone 2; defer PENDING_PAYMENT status and team status gate enforcement to Milestone 5 when billing routes exist (decision record 0035). |
| 1.14 | 2026-11-26 | Include invite creation (`POST /teams/:teamId/invites`) in the fail-closed (503) rate-limiter list when Redis is unavailable (Section 12.5, decision record 0037). |
| 1.15 | 2026-11-26 | Clarify phased tab bar rollout in Section 14.3: tabs appear as their features ship, showing Team and Settings in Milestone 2 and adding Schedule and Activity in Milestone 3 (decision record 0038). |
| 1.16 | 2026-11-30 | Add `POST /invites/preview` and `GET /l/invite` details, add invite preview and accept rate limits and fail-closed `(503)` policy to Section 12.5, and defer `FR-TEAM-02` copy invite link to Phase 18 (decision record 0039). |
| 1.17 | 2026-12-01 | Document pending invite storage in `expo-secure-store` (never `AsyncStorage`), 7-day local retention, and Zustand invite flow state in Section 14.4 (decision record 0040). |
| 1.18 | 2026-12-02 | Update FR-AUTH-01 and FR-AUTH-07 for unverified sign-up replacement: an existing unverified account replaces its password, invalidates prior verification and magic-link tokens, revokes sessions, and sends a fresh verification email, while existing verified accounts still receive only the notice email with identical API responses (decision record 0041). |
| 1.19 | 2026-12-02 | Clarify FR-TEAM-04 Milestone 2 scope: member removal deletes only the membership row and frees the seat immediately, while unassigning future shifts, cancelling pending swaps, and writing activity events defer to Milestone 3 (decision record 0042). |
| 1.20 | 2026-12-10 | Add target consent, response routes, acceptance idempotency and SWAP_NOT_ACCEPTED (decision 0053). |
| 1.21 | 2026-12-14 | Add first-run choice screen, Your invites screen, pending invites endpoints (`GET /invites/pending`, `POST /invites/:inviteId/accept`), session-only skip into teamless tabs, and 503 note on `INTERNAL` in Section 11 (decision 0054). |
| 1.22 | 2026-12-16 | Pre-M4 reconciliation: add 409 PLAN_NO_EXTRA_SEATS and 409 SEATS_EXCEED_TARGET to Section 11 error codes, and document the direct non-enveloped `/health` and `/api/v1/health` probe shape in Section 11. |
| 1.23 | 2026-12-16 | Milestone 4 Shift Cover (Part A): add `FR-COVER-01` through `FR-COVER-04`, shard `cover_offers` and `shifts.coverRequestedAt`, cover endpoints and 5 conflict codes in Section 11, 5 Activity event types (`14` total), and Shift cover in Milestone 4 roadmap (decision record 0058). |
| 1.24 | 2026-12-17 | Make ended shifts (`endsAt <= now`) read-only for shift edit/delete and swap accept/approve (`400 VALIDATION_ERROR`, `"This shift has ended."`), and allow cover request cancel, cover withdraw, and cover decline at any time while keeping cover approve blocked from `startsAt` (decision record 0061, amending 0058). |
