# 0037: Invite Creation Fails Closed and Invite Queue / Validation Rules

Status: accepted  
Date: 2026-11-26  

## Context and Problem
PRD Section 12.5 (`FR-SYS-05`) and `.agents/rules/security.md` Section 6 establish Redis-backed rate limits for `POST /api/v1/teams/:teamId/invites` (60 per hour per IP, 20 per hour per Owner, 50 per day per team), while listing only login, sign-up, magic link request, password reset request, and payment routes as failing closed (`503`) when Redis is unavailable. Like magic-link requests, however, invite creation causes the server to send emails to arbitrary third-party addresses and must not become unthrottled during a Redis outage.

Additionally, Milestone 2 invite implementation required explicit alignment on four edge behaviors before Milestone 5 billing and Milestone 4 BullMQ arrive:
1. Whether inviting an email that already belongs to an active team member adds a new error code outside PRD Section 11.
2. Whether `POST /api/v1/teams/:teamId/invites` awaits SMTP delivery to report an `emailSent` boolean or uses `EmailQueue`.
3. How duplicate pending invites and seat limits behave while teams are on the entry plan prior to Milestone 5.

## Decision
1. **Invite Creation Fails Closed (`503`)**: `POST /api/v1/teams/:teamId/invites` rate limiters (`inviteCreateIpOwnerRateLimit` and `inviteCreateTeamRateLimit`) configure `failClosed: true` and return HTTP `503` (`INTERNAL`) when Redis is unavailable. `docs/PRD.md` (§12.5) and `.agents/rules/security.md` (§6) are updated to include invite creation in the fail-closed route list.
2. **Active Member Rejection Uses `400 VALIDATION_ERROR`**: Inviting an email that already belongs to an active member of the team returns `400 VALIDATION_ERROR` with message `"That email already belongs to a member of this team."` instead of introducing a new error code.
3. **Asynchronous `EmailQueue` Dispatch**: `POST /api/v1/teams/:teamId/invites` enqueues the `TEAM_INVITE` email job via `emailQueue.add` after the database transaction commits and returns `201` immediately without awaiting SMTP and without an `emailSent` response field (consistent with Rule N-11 and Decision `0021`).
4. **Pending Invite Refresh & Entry-Plan Seat Limit**: Inviting an email that already has an active pending (unaccepted, unrevoked, unexpired) invite refreshes its role, SHA-256 token hash, and 7-day expiry in place, enqueues one new email job, and does not consume a second seat. Until Milestone 5 billing adds per-team subscription rows, `TEAM_ENTRY_PLAN_SEAT_LIMIT = 5` (PRD `FR-BILL-01` Starter cap) caps total active members plus pending invites inside a `SELECT ... FOR UPDATE` team row lock transaction.

## Why
- **Third-Party Email Abuse Prevention**: Failing open on invite creation would let an attacker or compromised Owner session spam arbitrary external inboxes during Redis degradation.
- **Closed Error Vocabulary**: Reusing `400 VALIDATION_ERROR` keeps the API error code list strictly aligned with PRD Section 11 and `AGENTS.md` §7.7.
- **Non-Blocking Request Latency**: Using `emailQueue.add` preserves N-11 and Decision `0021` so slow or unavailable SMTP relays never delay or hang API responses.

## Consequences
- `server/src/middleware/rateLimit.ts` enforces fail-closed limits (60/hr IP, 20/hr Owner, 50/day team) on `POST /api/v1/teams/:teamId/invites`.
- `docs/PRD.md` (§12.5 & changelog 1.14), `.agents/rules/security.md` (§6), `AGENTS.md` (§22 changelog 2.16), and `docs/API-CONTRACT.md` (§9) reflect these rules.
- `server/src/modules/invites/invites.constants.ts` defines `TEAM_ENTRY_PLAN_SEAT_LIMIT = 5`, to be replaced by dynamic subscription `seatLimit` lookup in Milestone 5.
