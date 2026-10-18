---
name: ledger-and-subscription-state
description: Use when writing ledger rows, applying or scheduling plan changes, renewals, grace and restricted status, the append-only trigger, or the billing:rebuild script in Rota.
---

# Skill: Ledger and subscription state

| | |
|---|---|
| Rules to read first | `.agents/rules/money-and-billing.md` (sections 4.3, 9, 10), `.agents/rules/database-and-sharding.md` (sections 3, 4, 7), `.agents/rules/testing.md` |
| PRD | FR-BILL-02, FR-BILL-07, FR-BILL-08, D-16, D-17, D-19, section 10.1 (`subscriptions`, `payment_attempts`, `ledger_entries`) |
| Related skills | `proration-engine` (the amounts), `webhooks-and-idempotency` (what triggers a write) |
| Milestone | M5 |

## The idea

The ledger is the book of record. It only ever grows. The `subscriptions` row is a **convenience copy** of "what the ledger says now". If the two ever disagree, the ledger wins, and `npm run billing:rebuild` proves they agree.

All of it lives in the **global database**.

## Step 1: Make the ledger append-only (migration)

Add this in a migration. The trigger blocks `UPDATE`, `DELETE`, and `TRUNCATE`. (Row-level triggers do not fire on `TRUNCATE`, so it needs its own trigger.) The unique partial index is here too because it protects the same flow. This SQL was run on PGlite (PostgreSQL compiled to WebAssembly): all three statements were blocked, the rows stayed, the second `INITIATED` attempt was refused, and a conditional update changed one row then zero.

```sql
-- migration: make ledger_entries append-only (verified on PostgreSQL semantics)
CREATE FUNCTION ledger_entries_block_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries is append-only (% not allowed)', TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_entries_no_update_delete
  BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION ledger_entries_block_mutation();

-- row-level triggers do not fire on TRUNCATE, so block it separately
CREATE TRIGGER ledger_entries_no_truncate
  BEFORE TRUNCATE ON ledger_entries
  FOR EACH STATEMENT EXECUTE FUNCTION ledger_entries_block_mutation();

-- unique partial index: one INITIATED payment attempt per team (verified too)
CREATE UNIQUE INDEX one_initiated_attempt_per_team
  ON payment_attempts (team_id) WHERE status = 'INITIATED';
```

Adjust table and column names to what Prisma generates (check the `@@map` names). Never disable the trigger, including in tests.

## Step 2: The only way to write a ledger row

One repository function, `appendLedgerEntry(tx, entry)`, that does an `INSERT` and nothing else. There is no update or delete function anywhere. It must be called with a transaction client that already holds the **team row lock**.

Fields (PRD 9.7): `id`, `teamId`, `kind`, `amountCents` (signed cash effect: charge positive, refund negative, state-only zero), `currency` (`USD`), `planAfter`, `seatLimitAfter`, `periodStart`, `periodEnd`, `components` (JSON), `providerRef`, `paymentAttemptId`, `idempotencyKey`, `createdAt`.

### What each kind means and what it writes

| Kind | When | `amountCents` | `planAfter` / `seatLimitAfter` | Other |
|---|---|---|---|---|
| `INITIAL_CHARGE` | First checkout succeeds (D-17) | the charge | the purchased plan and limit | `periodStart` = confirmation time, `periodEnd` = +30 days. Team becomes `ACTIVE` |
| `PRORATION_CHARGE` | A price-raising change is paid | `chargeNow` | the new plan and limit | `components`: credit, cost, daysLeft, both monthly prices |
| `CARRY_FORWARD` | Price-raising change with `0 < charge < 100` | `0` | the new plan and limit (the change applies now) | `components.carriedCents` = the amount |
| `CHANGE_SCHEDULED` | Price equal or lower: wait for period end | `0` | the **target** plan and limit | The team's current plan does not change yet |
| `CHANGE_CANCELLED` | Scheduled change replaced, or the Owner cancels it | `0` | none | |
| `CHANGE_APPLIED` | Renewal applies the scheduled change | `0` | the new plan and limit | Written **before** the renewal row |
| `CHANGE_SKIPPED` | Renewal finds seats in use exceed the scheduled target | `0` | none | Owner is notified |
| `RENEWAL_CHARGE` | Renewal payment succeeds | the charge (monthly plus any carry-forward) | plan and limit after any applied change | New `periodStart`/`periodEnd`. `components`: monthly and `carryForwardCollectedCents` |
| `REFUND`, `ADJUSTMENT` | Manual admin script only | signed | none | State is not affected |

The `components` shapes are a proposal (the PRD says "JSON breakdown"). Record them in a decision record so `rebuild` and the writers agree.

Do not invent other kinds.

### Rules that keep it honest

- A ledger row exists only after a **verified webhook** confirmed the money, or when a scheduled change is applied. Failed or abandoned attempts stay in `payment_attempts`.
- The row and the `subscriptions` update happen in **one transaction** under the **team row lock**, together with the attempt's conditional update (see `webhooks-and-idempotency`).
- A price-raising change while a change is scheduled: write `CHANGE_CANCELLED` first, then the charge row (test case 17).
- A new scheduled change while one exists: `CHANGE_CANCELLED` for the old one, then `CHANGE_SCHEDULED`.
- Only one scheduled change exists at a time. It is stored on `subscriptions` as `scheduledPlanId` and `scheduledSeatLimit`.
- Quotes always start from the **current** plan and seat limit, never the scheduled one.

## Step 3: Rebuild is a pure function (verified)

`rebuild(rows)` replays rows in `(createdAt, id)` order and returns plan, seat limit, period, scheduled change, and carry-forward. It was run on a scenario with a carry-forward, a cancelled and a re-scheduled change, an applied change, and a renewal, and gave the expected states. It gives the same answer when the input order is shuffled.

```ts
export type LedgerKind =
  | 'INITIAL_CHARGE' | 'RENEWAL_CHARGE' | 'PRORATION_CHARGE' | 'CARRY_FORWARD'
  | 'CHANGE_SCHEDULED' | 'CHANGE_APPLIED' | 'CHANGE_CANCELLED' | 'CHANGE_SKIPPED'
  | 'REFUND' | 'ADJUSTMENT';

export interface LedgerRow {
  id: string; teamId: string; kind: LedgerKind; amountCents: number;
  planAfter: string | null; seatLimitAfter: number | null;
  periodStart: Date | null; periodEnd: Date | null;
  components: { carriedCents?: number } | null;
  createdAt: Date;
}
export interface SubState {
  planId: string | null; seatLimit: number | null;
  periodStart: Date | null; periodEnd: Date | null;
  scheduled: { planId: string; seatLimit: number } | null;
  carryForwardCents: number;
}
export const emptyState = (): SubState =>
  ({ planId: null, seatLimit: null, periodStart: null, periodEnd: null, scheduled: null, carryForwardCents: 0 });

/** Pure. Replays rows in (createdAt, id) order. No database, no clock. */
export function rebuild(rows: LedgerRow[]): SubState {
  const ordered = [...rows].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
  const s = emptyState();
  for (const r of ordered) {
    switch (r.kind) {
      case 'INITIAL_CHARGE':
        s.planId = r.planAfter; s.seatLimit = r.seatLimitAfter; s.periodStart = r.periodStart; s.periodEnd = r.periodEnd; break;
      case 'PRORATION_CHARGE':
        s.planId = r.planAfter; s.seatLimit = r.seatLimitAfter; break;
      case 'CARRY_FORWARD':
        s.planId = r.planAfter; s.seatLimit = r.seatLimitAfter; s.carryForwardCents += r.components?.carriedCents ?? 0; break;
      case 'CHANGE_SCHEDULED':
        s.scheduled = { planId: r.planAfter!, seatLimit: r.seatLimitAfter! }; break;
      case 'CHANGE_CANCELLED': case 'CHANGE_SKIPPED':
        s.scheduled = null; break;
      case 'CHANGE_APPLIED':
        s.planId = r.planAfter; s.seatLimit = r.seatLimitAfter; s.scheduled = null; break;
      case 'RENEWAL_CHARGE':
        s.periodStart = r.periodStart; s.periodEnd = r.periodEnd; s.carryForwardCents = 0; break;
      case 'REFUND': case 'ADJUSTMENT': break; // cash only, no state
    }
  }
  return s;
}
```

Notes:

- `REFUND` and `ADJUSTMENT` do not touch state.
- `RENEWAL_CHARGE` clears the carry-forward because that renewal collected it.
- Status (`PAST_DUE`, `RESTRICTED`) is **not** rebuilt from the ledger (Step 5).
- If you add a field to `subscriptions`, ask whether the ledger can rebuild it. If not, it needs a ledger row that can.

### The script

`npm run billing:rebuild`:

1. For every team with a subscription, load its ledger rows, run `rebuild`, compare with the stored row (plan, seat limit, period start and end, scheduled plan and limit, carry-forward).
2. Print every difference and exit non-zero if any exist.
3. It is a **dry run** by default. Overwriting stored state would need an explicit `--apply` flag, and you never run `--apply` against a real database without Angel's approval.

A test creates a team, runs a sequence of changes through the real services (immediate, carry-forward, scheduled, cancelled, renewal), then runs the rebuild and asserts a match.

## Step 4: Renewals

A `billing` job runs at each period end. It takes the **team row lock**, so a renewal and an Owner change can never overlap.

1. If a scheduled change exists: does it still fit (seats in use now, including pending invites, at most the target limit)? Yes: write `CHANGE_APPLIED` and update the subscription. No: write `CHANGE_SKIPPED` and notify the Owner.
2. Renewal amount = `monthly(plan, seatLimit)` plus `carryForwardCents`.
3. Charge. SPIKE S1 decides how: a Flutterwave tokenized charge on the saved card, or an emailed payment link (Q-04). Both end in the same verified webhook path. The webhook job writes `RENEWAL_CHARGE`.
4. Success: new period starts at the old `periodEnd` for an on-time renewal, or at the **payment time** after a failure (PRD 9.8). The carry-forward resets to 0.
5. Failure: create a failed attempt record, set the team and subscription to `PAST_DUE`, start the grace period, notify the Owner.

## Step 5: Grace and restricted status

Status comes from dates and attempts. This function was run on every boundary, including one second before grace ends (still `PAST_DUE`) and exactly at the end (`RESTRICTED`).

```ts
export type TeamStatus = 'PENDING_PAYMENT' | 'ACTIVE' | 'PAST_DUE' | 'RESTRICTED';
export const GRACE_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface StatusInput {
  now: Date;
  hasInitialPayment: boolean;   // an INITIAL_CHARGE ledger row exists
  periodEnd: Date | null;
  firstFailureAt: Date | null;  // first failed renewal charge for the current unpaid period, from payment_attempts
}

/** Pure. Status comes from dates and attempts, not from the ledger (PRD 9.7). */
export function deriveStatus(i: StatusInput): TeamStatus {
  if (!i.hasInitialPayment) return 'PENDING_PAYMENT';
  if (!i.periodEnd || i.now < i.periodEnd) return 'ACTIVE';
  if (!i.firstFailureAt) return 'ACTIVE'; // period ended but the renewal job has not tried yet
  const graceEnds = new Date(i.firstFailureAt.getTime() + GRACE_DAYS * DAY_MS);
  return i.now < graceEnds ? 'PAST_DUE' : 'RESTRICTED';
}

/** When to notify the Owner during grace: at the failure, one day later, and on the last day. */
export function graceNotifyTimes(firstFailureAt: Date): Date[] {
  return [0, 1, 2].map((d) => new Date(firstFailureAt.getTime() + d * DAY_MS));
}
```

Schedule, from the PRD (9.8):

- At the failure: set `PAST_DUE`, notify the Owner.
- A daily job retries the charge once per day during grace.
- Owner notifications: at the failure, one day later, and on the last day of grace (push and email, through jobs). The helper above uses 0, 1, and 2 days after the failure; day 2 is the start of the third and last day of grace (decision record 0008).
- Grace ends unpaid: `RESTRICTED`.
- A successful payment at any time returns the team to `ACTIVE`.

Two proposals the PRD does not settle (record both in decision records):

1. A `billing` job runs **at least hourly** and writes the derived status to `teams.status` and `subscriptions.status`, so the middleware gate (which reads `teams.status` from the primary) lags grace expiry by at most an hour.
2. The status job and the renewal job share the same team row lock rule.

The status gate is enforced by middleware on the server (see `backend-architecture.md` section 3). The app only shows banners.

## Things that go wrong

| Trap | Fix |
|---|---|
| Updating a ledger row to fix a mistake | Never. Append `ADJUSTMENT` or a corrective row |
| Writing a ledger row for an unpaid attempt | Only after a verified webhook |
| Subscription updated outside the ledger transaction | Same transaction, same lock |
| Forgetting `CHANGE_CANCELLED` when a new request replaces a schedule | Write it, then the new row |
| Carry-forward never collected | The renewal adds `carryForwardCents`, then resets it |
| Rebuild not covering a field you added | Extend the ledger and `rebuild`, then the test |
| Status stored but never re-derived | The billing job and `deriveStatus` |
| Computing grace from the wall clock inside the function | Pass `now` in |
| Disabling the trigger in tests | Use fresh data per test |
| A renewal racing an Owner change | Both take the team row lock |

## Tests to write

- Trigger: `UPDATE`, `DELETE`, and `TRUNCATE` on `ledger_entries` all fail, and the rows remain.
- Each ledger kind is written with the right fields in the right situation.
- Rebuild equals stored state after: first checkout, immediate upgrade, carry-forward, scheduled downgrade, cancelled schedule, replaced schedule, applied schedule, skipped schedule, late renewal, refund.
- Case 17: schedule then price-raising change gives `CHANGE_CANCELLED`, the charge row, and no schedule left.
- Scheduled change is skipped when seats no longer fit, and the Owner is notified.
- Renewal: failure starts grace; notifications fire on schedule; grace expiry restricts; payment in grace restores; payment after restriction restores with the new period starting at the payment time; scheduled downgrade applies; carry-forward is collected once.
- A renewal and an Owner change do not overlap (lock test).
- Status boundaries: day 1, 2, 3 of grace, one second before and at the end.
- Every write route returns `TEAM_RESTRICTED` for a restricted team, billing routes still work.

## Evidence to put in your report

Real test output, the rebuild script's real output (no differences), and the decision records for the `components` shapes, the status job, and the notification schedule (decision record 0008).

## Done when

- No code can change or delete a ledger row, and a test proves the database blocks it.
- `billing:rebuild` reports no differences after the full scenario test.
- Grace, restriction, and restoration behave exactly as the PRD describes, with tests.
