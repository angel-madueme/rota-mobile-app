# Rule: Money and billing

| | |
|---|---|
| Version | 1.1 (audited against PRD v1.4 and AGENTS.md v1.9) |
| Applies when | You touch plans, seats, prices, proration, quotes, checkout, webhooks, payment attempts, idempotency keys, the ledger, renewals, grace, or restricted mode |

| PRD requirements | FR-BILL-01 to 09, FR-TEAM-02 (seat check), FR-SYS-07, FR-ENG-01, D-07, D-09, D-15 to D-17, D-19, D-20 |
| AGENTS.md rules | N-02, N-07, N-08, N-09, N-13, N-14, N-18 |
| Also read | `.agents/skills/proration-engine`, `webhooks-and-idempotency`, `ledger-and-subscription-state` |

Read PRD section 9 in full before you write any line of billing code. If this file and the PRD disagree, stop and ask Angel.

---

## 1. Money is whole cents

- Every amount is an integer number of cents (USD). Database columns are integers. API fields end in `Cents`. No floats, no decimals, no `Math.round`, no `toFixed`, no `/ 100` in business logic.
- Division happens only in the proration formula, and it uses `Math.floor` on non-negative integers.
- The **only** place a decimal appears is the Flutterwave boundary (the adapter converts cents to the decimal string the provider wants, and back). That conversion has its own test.
- The app formats cents for display with one helper. See `mobile-app.md`.
- Currency is `USD` everywhere until SPIKE S1 says otherwise. If S1 fails, the fallback (Q-03) needs Angel's approval and a decision record.

---

## 2. Plans (FR-BILL-01)

Plans live in **one server file, `plans.ts`**, next to the platform cap constant. No price or seat number appears in any other file, test fixture excepted (tests assert against the numbers below on purpose).

| Plan | Base price | Included seats | Extra seat | Max extra seats |
|---|---|---|---|---|
| Starter | 2000 cents | 5 | Not available | 0 |
| Team | 5000 cents | 15 | 300 cents | up to the platform cap |
| Business | 12000 cents | 40 | 200 cents | up to the platform cap |

- Platform cap: **200** total seats (Q-02, placeholder constant).
- The app reads plans from `GET /api/v1/billing/plans`. It never hard-codes a price.
- Billing periods are fixed 30-day blocks. Days are whole UTC days (D-15).

Constants (one constants file). The PRD fixes the names `MIN_CHARGE_CENTS` (100) and `OWNER_COUNTS_AS_SEAT` (true). The rest are suggested names: `PLATFORM_SEAT_CAP` (200), `PERIOD_DAYS` (30), `GRACE_DAYS` (3), `ATTEMPT_EXPIRY_MINUTES` (30).

---

## 3. Seats (FR-BILL-02, FR-TEAM-02)

- A subscription stores `planId` and `seatLimit` (purchased capacity).
- `extraSeats = max(0, seatLimit - includedSeats)`.
- **Seats in use** = every active member (Owner and Managers included, D-20) **plus every pending invite**.
- Starter's `seatLimit` is always exactly 5.
- Invite rule: reject when `seatsInUse + 1 > seatLimit` with `409 SEAT_LIMIT_REACHED`, returning the limit and the current count.
- The seat check and the invite insert run in **one transaction with a row lock on the team row** (global DB). Two simultaneous invites at the limit: one succeeds, one gets 409. This needs a test.
- Seat counts are read from the **primary** database, never cached.
- Removing a member frees a seat inside the current limit. It does **not** change billing (D-16).
- Change validation (server side) for a target `(plan, seatLimit)`:
  - Starter: `seatLimit` must be exactly 5. Extra seats on Starter: `409 PLAN_NO_EXTRA_SEATS`.
  - Other plans: `seatLimit` at least the plan's included seats and at most the platform cap.
  - The target must be at least the seats currently in use, else `409 SEATS_EXCEED_TARGET`.

---

## 4. The formulas (FR-BILL-03)

```
monthly(plan, seatLimit) = plan.basePriceCents
                         + max(0, seatLimit - plan.includedSeats) * plan.extraSeatPriceCents

daysElapsed = floor((now_utc - periodStart_utc) / 1 day)   // whole UTC days
daysLeft    = 30 - daysElapsed                              // 1..30

credit = floor( monthly(old) * daysLeft / 30 )
cost   = floor( monthly(new) * daysLeft / 30 )

chargeNow = cost - credit      // only when the target price is higher (D-19)
```

Rules:

1. **Credit and cost are rounded down separately, then subtracted.** Never round the difference.
2. The function is **pure**: inputs in, integer out. No database, no clock. The caller passes `now`.
3. The function never returns a negative number.
4. Changes in the same period **compose**: the second change's "old" values are the state after the first, and `daysLeft` is recomputed.
5. Integer overflow is not a concern at these sizes, but keep the multiply before the divide.
6. Keep the function small enough that Angel can read it in one screen and explain it.

### 4.1 Price direction (D-19)

Compare `monthly(current)` with `monthly(target)`. **Never compare plan names.**

| Target price | What happens | `chargeNow` |
|---|---|---|
| Higher | Applies **now**, prorated | `cost - credit` |
| Equal or lower | Scheduled for the **end of the period** | `0`, no charge, no refund |

Why: Team costs more than Business from 39 seats up (12200 against 12000). A plan "upgrade" can lower the price and a "downgrade" can raise it. Example: Team with 55 seats is 17000 cents, Business with 55 seats is 15000. Moving to Business is scheduled. Moving from Business to Team at 55 seats raises the price, so it applies now.

### 4.2 Minimum charge

If `0 < chargeNow < MIN_CHARGE_CENTS` (100), the change applies **immediately** and the amount is **carried forward** to the next renewal as a `CARRY_FORWARD` ledger row (`amountCents = 0`, the carried amount in `components`). Exactly 100 is charged. 99 is carried. The real provider minimum is confirmed in SPIKE S1.

### 4.3 Scheduled changes

- **One scheduled change at a time.** It holds a target plan and a target seat limit.
- Any new request, immediate or scheduled, **replaces** it. An immediate change that replaces it writes `CHANGE_CANCELLED`.
- The Owner can cancel it before period end: `DELETE /api/v1/teams/:teamId/billing/scheduled-change`.
- A quote always starts from the **current** state, never the scheduled one.
- When it is applied at renewal and seats in use now exceed the target, it is **skipped** (`CHANGE_SKIPPED`), the team stays as is, and the Owner is notified.

### 4.4 Reference table (the unit tests assert these exactly)

| # | Case | Days left | `chargeNow` |
|---|---|---|---|
| 1 | Starter to Team | 20 | 2000 |
| 2 | Team to Business | 10 | 2334 |
| 3 | Team limit 15 to 18 | 12 | 360 |
| 4 | Business limit 40 to 42 | 15 | 200 |
| 5 | Starter to Team, first day | 30 | 3000 |
| 6 | Starter to Team, last day | 1 | 100 |
| 7 | Starter to Team (24 left), then Team to Business (9 left) | 24, 9 | 2400, then 2100 (total 4500; with the initial 2000, 6500) |
| 8 | Team limit 18 to Business | 20 | 4067 |
| 9 | Business add 1 seat, last day | 1 | 6, carried forward |
| 10 | Business (40) to Team (15), 10 members | any | 0, scheduled |
| 11 | Team limit 20 to 18 | any | 0, scheduled (renewal 6500 to 5900) |
| 12 | Add seats on Starter | any | rejected `PLAN_NO_EXTRA_SEATS` |
| 13 | 8 members, target Starter | any | rejected `SEATS_EXCEED_TARGET` |
| 14 | Team 55 seats to Business 55 seats | any | 0, scheduled (17000 vs 15000) |
| 15 | Business 55 seats to Team 55 seats | 20 | 1333 (cost 11333, credit 10000) |
| 16 | Boundary: Starter to Team last day vs Business +1 seat last day | 1 | 100 charged; 6 carried |
| 17 | Downgrade scheduled, then Team limit 15 to 18 | 12 | 360, and the schedule is dropped (`CHANGE_CANCELLED`) |

Also required: the **property test**. For random sequences of price-raising changes in one period, the charges stay within 1 cent per change of the exact time-weighted cost, and no charge is ever negative. State the tolerance in the test.

If your code disagrees with a number in this table, your code is wrong. Do not change the table.

---

## 5. Quote and change (FR-BILL-03, FR-BILL-05)

- `POST /api/v1/teams/:teamId/billing/quote` (Owner): no side effects. Returns the amount, whether it applies now or is scheduled, and the new monthly price.
- `POST /api/v1/teams/:teamId/billing/changes` (Owner): requires an `Idempotency-Key` header. The body names the **target plan and target seat limit only**. **The app never sends an amount.** The server recomputes everything at confirmation.
- Both routes are rate limited (see `security.md`).

---

## 6. Payment attempts and checkout (FR-BILL-05)

Flow:

1. App calls quote and shows it.
2. App calls changes with an `Idempotency-Key` (a UUID the app makes per attempt).
3. In one transaction with the **team row lock**: validate the target, compute the amount, create a `payment_attempt` with status `INITIATED` (store the amount, the `daysLeft` snapshot, and the target as JSON). `tx_ref` is the attempt id.
4. Server asks the provider (through `PaymentProvider`) to create a checkout and returns the URL.
5. App opens the URL in an in-app browser (`expo-web-browser`).
6. After paying, the provider redirects to the HTTPS `/l/pay-return` page, which opens the app.
7. App **polls** `GET /api/v1/teams/:teamId/billing/attempts/:attemptId` for up to 2 minutes, then shows "Still confirming. We will notify you." The BILLING push confirms the result later.

Attempt rules:

- **One `INITIATED` attempt per team**, enforced by a unique partial index. A second change request returns `409 PAYMENT_IN_PROGRESS`.
- Attempts expire after 30 minutes.
- A scheduled change (price equal or lower) creates no payment attempt. It writes a `CHANGE_SCHEDULED` ledger row.
- The first checkout for a `PENDING_PAYMENT` team is `INITIAL_CHARGE`. Success makes the team `ACTIVE` and starts the first period at the confirmation time (D-17).

---

## 7. Webhooks (FR-BILL-05, FR-SYS-06)

Route: `POST /api/v1/webhooks/flutterwave`. Steps in the handler, in this order:

1. Verify the static `verif-hash` header in constant time (`crypto.timingSafeEqual`). Wrong or missing header: `401`. Mounted before general middleware (auth, team context, rate limits).
2. Parse the JSON payload (raw-body reading and byte-level signatures are not required; body fields are never trusted for payment state).
3. Insert into `webhook_events` (unique `(provider, providerEventId)`). A duplicate returns `200` and does nothing.
4. Enqueue a job with a deterministic id (`webhook:<eventId>`).
5. Return `200` quickly. No payment logic in the handler.

The job:

1. Re-verify the transaction with the provider. Compare **amount, currency, and `tx_ref`** to the attempt.
2. In one transaction with the team row lock: do a **conditional update** on the attempt (`WHERE status = 'INITIATED'` or the expected state), apply the plan change, write the ledger rows, mark the event processed.
3. Notify the Owner (enqueue a notification job).

Edge cases (each needs a test):

| Case | Behavior |
|---|---|
| Same event sent 3 times | One row, one job. Copies return 200 and do nothing |
| Two jobs run for the same attempt | The conditional update lets only one apply the change |
| Success arrives after the attempt expired | Money is recorded, the change applies from that moment, a warning is logged, the Owner is notified. Nothing is dropped |
| Verified event with a `tx_ref` that matches no attempt | Stored, logged, ignored |
| Provider re-verify fails or mismatches | Do not apply. Log with `paymentAttemptId` and `txRef`. The job retries per backoff |
| Server crashes between "event stored" and "job enqueued" | The **reconciler** (maintenance job, every minute) re-enqueues `webhook_events` that are stored but not processed after 60 seconds |
| Mismatched body amount | When the webhook body says one amount and the verify endpoint says another, the verified data wins and the body is never used |

Rules:

- All provider calls go through the **`PaymentProvider` interface**: create checkout, verify transaction, charge token. Tests use a **fake provider**. Never call Flutterwave from a test.
- Never trust the redirect, the app, or the webhook payload alone (N-07).
- SPIKE S1 decides the signature header, the minimum amount, USD support, and token charging. Do not code those as facts before the spike report exists. Isolate each assumption in the adapter so changing it touches one file.

---

## 8. Idempotency (FR-BILL-06)

- Every payment-initiating request needs an `Idempotency-Key` header (UUID). Missing: `400 VALIDATION_ERROR`.
- Stored in the **database** table `idempotency_keys` (never only Redis): `key`, `userId`, `route`, `requestHash`, `response`, `createdAt`. Unique on `(userId, key)`.
- Same key and same request: return the **stored response**.
- Same key and a different body: `422 IDEMPOTENCY_KEY_REUSED`.
- Concurrent duplicate while the first is still running: `409 REQUEST_IN_PROGRESS`.
- Keys expire after 24 hours (the maintenance job removes them).
- Hash the request canonically (stable key order) so the same request always hashes the same.

---

## 9. The ledger (FR-BILL-07)

- `ledger_entries` is **append-only**. A database trigger raises an error on `UPDATE` and `DELETE`. Never disable it. Corrections are new rows.
- Fields: `id`, `teamId`, `kind`, `amountCents` (signed cash effect: charge positive, refund negative, state-only events zero), `currency`, `planAfter`, `seatLimitAfter`, `periodStart`, `periodEnd`, `components` (JSON breakdown), `providerRef`, `paymentAttemptId`, `idempotencyKey`, `createdAt`.
- Kinds: `INITIAL_CHARGE`, `RENEWAL_CHARGE`, `PRORATION_CHARGE`, `CARRY_FORWARD`, `CHANGE_SCHEDULED`, `CHANGE_APPLIED`, `CHANGE_CANCELLED`, `CHANGE_SKIPPED`, `REFUND`, `ADJUSTMENT`. Do not invent a kind.
- Ledger rows are written **only** after a verified webhook confirms the money, or when a scheduled change is applied. Failed and abandoned attempts live in `payment_attempts`, not the ledger.
- `CARRY_FORWARD` has `amountCents = 0`, carries `planAfter` and `seatLimitAfter` (it applies the change now), and stores the carried amount in `components`. The renewal that later collects it is a normal `RENEWAL_CHARGE`.
- **Rebuild:** `npm run billing:rebuild` replays ledger rows in order and recomputes plan, seat limit, period, scheduled change, and carry-forward for every subscription. A test compares the result to stored state. Status (`PAST_DUE`, `RESTRICTED`) is derived from dates and attempts, not from the ledger.
- Refunds are out of scope except manual ones by an admin script, which write a `REFUND` or `ADJUSTMENT` row.
- Ledger writes and the subscription update happen in the **same transaction**.

---

## 10. Renewals, grace, restricted mode (FR-BILL-08)

- A scheduled job at each period end: apply scheduled downgrades and seat reductions, compute `monthly(plan, seatLimit)` plus carry-forward, and charge. SPIKE S1 decides tokenized charge versus an emailed payment link (Q-04). Both use the same webhook path.
- Renewal, webhook application, and Owner-confirmed changes all take the **same team row lock**, so a renewal and an Owner change cannot overlap.
- Failure: subscription `PAST_DUE`, team `PAST_DUE`, a **3-day grace** starts, the team works normally.
- Owner notifications at the failure, 1 day later, and on the last day of grace (push and email, through jobs). A daily job retries the charge once per day during grace.
- Grace ends unpaid: `RESTRICTED`. A successful payment at any time returns to `ACTIVE`, and the new period starts from the payment time.
- **Restricted mode** (middleware, every team-scoped write route): Managers cannot create, edit, or delete shifts. The Owner cannot invite. Swap approvals are blocked. Reads and the offline cache still work. The Owner can reach billing and pay. Blocked requests get `TEAM_RESTRICTED` (402). The PRD test says every write route is blocked for a restricted team, with the billing routes as the exception. If you are unsure whether a route counts as a write route, ask.
- A `PENDING_PAYMENT` team lets the Owner reach only billing routes.
- Tests: failed renewal starts grace, notifications on schedule, grace expiry restricts, payment in grace restores, payment after restriction restores, scheduled downgrade applies, carry-forward is added, every write route is blocked for a restricted team.

---

## 11. Logging payments

Every payment log line carries `paymentAttemptId` and `txRef` so a payment is traceable end to end. Log ids and cents. Never log card data or webhook secrets. `ARCHITECTURE.md` includes a worked trace from real log lines of a test payment (FR-SYS-08).

---

## 12. Reject if

- [ ] A float, decimal, `toFixed`, or `Math.round` touches a money value outside the provider adapter.
- [ ] A price, seat count, or plan constant is written anywhere except `plans.ts` and the constants file.
- [ ] The app sends an amount, or the server uses an amount from the request.
- [ ] Credit and cost are not floored separately, or the difference is rounded.
- [ ] Plan names are compared instead of real monthly prices, or `chargeNow` can be negative.
- [ ] A price-lowering change charges or refunds anything.
- [ ] The proration function reads the clock or the database.
- [ ] Any of the 17 reference cases or the property test is missing, changed, or failing.
- [ ] A payment is marked successful without a verified signature, a provider re-verify, and an amount/currency/`tx_ref` match.
- [ ] The webhook handler does payment logic itself, or parses JSON before verifying the signature.
- [ ] A duplicate webhook event, key, or job can apply a second effect.
- [ ] A conditional update is missing where two jobs could race.
- [ ] A payment-initiating route works without an `Idempotency-Key`, or idempotency lives only in Redis.
- [ ] Billing state is cached, or seat counts come from a replica or cache.
- [ ] A ledger row is updated or deleted, the trigger is disabled, or a ledger kind is invented.
- [ ] `billing:rebuild` does not reproduce stored state in a test.
- [ ] A change confirmation, renewal, or webhook application runs without the team row lock.
- [ ] Restricted or pending-payment gating is only in the app.
- [ ] A test calls the real Flutterwave.
- [ ] A Flutterwave assumption (USD, minimum, token charge, signature) is hard-coded before SPIKE S1 is reported.
