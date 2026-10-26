# Rule: Testing

| | |
|---|---|
| Version | 1.2 (audited against PRD v1.4 and AGENTS.md v1.9) |
| Applies when | You write or change any code, and every time you are about to report a result |

| PRD requirements | Section 17, FR-BILL-04, FR-FEED-01, FR-SEC-01 to 03, FR-SYS-02, FR-SYS-05, FR-SYS-09, FR-DEL-05, FR-DEL-06 |
| AGENTS.md rules | N-17, and sections 12, 14.3, 17 |

Tests are how this project **proves** it works. A test that cannot fail proves nothing. A result you did not see is not a result.

---

## 1. Tools and setup

- Server: **Vitest** and **Supertest**, against a **real PostgreSQL and a real Redis**. Do not mock Prisma or ioredis for behavior that depends on them.
- Local setup: native PostgreSQL and Redis in WSL2, no Docker required. Never point tests at a database that holds real data.
- Test database set: a global DB and two shard DBs, all migrated by `db:migrate:all`.
- App: unit tests for pure logic, plus a written manual device checklist.
- Load: **k6** in `/load-tests`.
- `npm run check` (root) runs typecheck, lint, and tests for both packages. It must pass before any report.

---

## 2. Principles

1. **Test behavior, not implementation.** Call the HTTP endpoint (Supertest) for anything with rules. Unit-test only pure functions directly.
2. **Each test file builds its own data** (its own users and teams with unique ids). Tests never depend on order or on another file's data.
3. **No real network and no real time.**
   - Payments use the **fake `PaymentProvider`** (it can be told to succeed, fail, mismatch the amount, or send a bad signature).
   - Email uses a recording fake transport.
   - Push uses a fake Expo client.
   - Time uses the injected **`Clock`**. Never `sleep` to wait for time. Move the fake clock.
4. **Assert the exact number.** For money, assert the cents. For permissions, assert the status code and the error code, and assert the **side effect did not happen** (for example the shift still exists).
5. **Every bug fix starts with a test that fails for the bug.**
6. **Never** delete, skip, `.only`, or weaken a test to get green. If a test is wrong, explain to Angel why and get approval.
7. **No flaky tests.** A test that sometimes fails is a bug. Fix the cause, do not retry it away.
8. Never disable the ledger trigger, signature checks, rate limits, or the revocation check in tests to make setup easier. Build fixtures the real way.

---

## 3. Must-have automated tests (PRD section 17)

| Area | The test |
|---|---|
| Permissions | Every row of the matrix, per role. Staff `DELETE /api/v1/teams/:teamId/shifts/:shiftId` returns `403` **and the shift remains** |
| Isolation | Two teams. Every read and write endpoint across the boundary returns `404`. Non-member gets `404` on every route under the team |
| Auth | Refresh rotation. Reuse revokes the family. Logout-all kills an access token on the **next request**. Reset token single use (`410`). Magic link single use and expiry |
| Email verification | Unverified account cannot log in or accept an invite. The invite takeover attempt fails. Sign-up response is identical for new and existing emails |
| Seats | Starter cannot invite a sixth. Two simultaneous invites at the limit: one succeeds, one gets `409` |
| Proration | All 17 cases in `money-and-billing.md` section 4.4. The property test |
| Price direction | Cases 14 and 15 |
| Scheduled change | A new request replaces it. The Owner can cancel it. It is skipped when seats no longer fit. Rebuild from the ledger still matches |
| Webhooks | Invalid signature rejected. Same event three times processes once. Stale attempt handled. Job retry is safe. Unknown `tx_ref` ignored |
| Webhook verification | Wrong or missing `verif-hash` returns 401; correct `verif-hash` is accepted; duplicate event ID returns 200 and is ignored; when body amount differs from verify endpoint, verified provider data wins and body is never used |
| Idempotency | Same key and body returns the stored response. Same key and different body returns `422`. Concurrent duplicate returns `409` |
| Billing concurrency | A second change while one is in progress returns `409`. A renewal and an Owner change do not overlap |
| Ledger | Update and delete are blocked by the trigger. Rebuild from the ledger equals stored state |
| Renewal | Failure starts grace. Notification schedule. Grace expiry restricts. Payment restores. Scheduled downgrade applies. Carry-forward is added |
| Restricted mode | Every write route is blocked for a restricted team |
| Feed | Identical timestamps lose nothing. New events between pages do not disturb page 2. Cursor precision (same millisecond) |
| Swaps | Double approval: exactly one wins, the other gets `409 ALREADY_RESOLVED`. One pending swap per shift |
| Quiet hours | Overnight range (22:00 to 06:00), different time zone, daylight-saving boundary where relevant, urgent bypass (shift within 12 hours), disabled type never sent |
| Rate limits | Holds across two server processes and after restart |
| Client IP | Limits apply per real client IP behind a proxy (`X-Forwarded-For`) |
| Replication | Lagging read client plus read-your-own-writes |
| Validation | Every route has a Zod schema (walk the route table) |
| Cache | Changing a shift makes the next calendar read fresh. A new event makes feed page 1 fresh. Behavior is identical with `CACHE_ENABLED=false` |
| Sharding | A script proves teams land on both shards and a shard-0 team's data is absent from shard 1 |
| Logging | A fake secret is redacted in logs |
| Bundle audit | Only the two allowed `EXPO_PUBLIC_` variables exist |

If you build a feature and it has no row here, still write tests for its rules. This table is the minimum.

---

## 4. How to test the tricky ones

- **Concurrency** (simultaneous invites, double approval, duplicate webhook): start the calls together with `Promise.all`, then assert the final state and the set of status codes. Run the case repeatedly (for example 20 times) in the test to catch flakiness in the lock logic.
- **Two server processes**: start two app instances in the test pointing at the same Redis, and prove the limit is shared. Then restart one and prove the counter survives.
- **Webhook verification**: test that a wrong or missing `verif-hash` returns 401; a correct `verif-hash` is accepted (200); duplicate event ID returns 200 and is ignored; and when the body says one amount and the verify endpoint says another, the verified data wins and the body is never used.
- **Lagging replica**: give the read client a wrapper that returns stale data for a short time. Then prove the writer sees the write (via `ryow`) and another user may not.
- **Time**: move the fake clock across a period end, across grace day 1/2/3, across midnight in two time zones, across a daylight-saving change.
- **Webhook edge cases**: use the fake provider to produce each case in `money-and-billing.md` section 7.
- **Rebuild**: run a sequence of changes, then `billing:rebuild`, then compare plan, seat limit, period, scheduled change, and carry-forward to the stored row.
- **Property test**: generate random sequences of price-raising changes. State the tolerance in the test (1 cent per change). Use a fixed seed in CI so it is reproducible, and print the seed on failure.

---

## 5. App tests and the device checklist

- Unit-test pure logic: money formatter, link parsing, query key factory, optimistic update logic, quiet-hours display helpers.
- The manual device checklist lives in `docs/`. It covers: notification tap from cold, background, and foreground; each deep link; offline mode and "Last updated"; logout clears the cache; restricted state; payment return and polling.
- Record each result honestly: pass, fail, or not run. A skipped item says why.

---

## 6. Load tests (FR-SYS-09)

- Scripts in `/load-tests`, report in `docs/load-test-report.md`.
- Scenario 1: **200 virtual users load the activity feed** at once. Record p50, p95, p99, requests per second, and error rate, with `CACHE_ENABLED=false` and with it on.
- Scenario 2: the same for the shift calendar.
- The report states the environment honestly (host plan, database tier), the unexpected findings, and what changed because of them.
- Set targets **after** the baseline run. Do not invent targets.
- Load test only against Angel's own deployed or local environment, with his approval for any run against the deployed host.

---

## 7. Evidence (FR-DEL-05)

- `docs/test-results.md` contains **real test output** for permissions, team isolation, and proration (and ideally more). Generate it from real runs. Never write numbers into it by hand (N-17).
- When you report, paste the real command and the real result: how many tests passed, any failures, any skipped. If a command was not run, write "not run" and why.
- Do not report "all tests pass" from reading the code. Run them.

---

## 8. Reject if

- [ ] A feature or bug fix has no test, or the test would pass even if the code were wrong.
- [ ] A test was deleted, skipped, `.only`'d, or weakened to get green.
- [ ] A test mocks Prisma or ioredis for behavior that depends on the real database or Redis.
- [ ] A test calls the real Flutterwave, a real SMTP server, or real Expo push.
- [ ] A test uses real time, `sleep`, or `new Date()` where a fake clock belongs.
- [ ] A permission test checks only the status code and not that the side effect did not happen.
- [ ] A concurrency rule (invites, approvals, webhook duplicates) has no concurrent test.
- [ ] A test depends on the order of other tests or shares data across files.
- [ ] A test disables the ledger trigger, signature check, rate limit, or revocation check.
- [ ] Any of the 17 proration cases or the property test is missing.
- [ ] A row of the section 3 table is missing without Angel's approval.
- [ ] `npm run check` was not run, or you reported results you did not see.
- [ ] `test-results.md` or the load test report contains a number that did not come from a real run.
- [ ] A test is flaky and was "fixed" by retrying.
