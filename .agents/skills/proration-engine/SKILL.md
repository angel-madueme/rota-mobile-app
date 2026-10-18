---
name: proration-engine
description: Use when writing or changing plan, seat, price, quote, or proration logic for Rota billing. Gives the exact method, a verified pure function, the 17 reference cases, and the property test.
---

# Skill: Proration engine

| | |
|---|---|
| Rules to read first | `.agents/rules/money-and-billing.md`, `.agents/rules/testing.md` |
| PRD | FR-BILL-01 to 04, D-09, D-15, D-16, D-19, D-20, Q-02, Q-08 |
| Files | `server/src/modules/billing/plans.ts`, `proration.ts`, `proration.test.ts`, `proration.property.test.ts` |
| Output | A pure function that turns "current plan and seats" plus "target plan and seats" plus "days left" into a result. No database. No clock |

## Why this skill exists

This is the part of the project that is easiest to get wrong and hardest to notice. The PRD found one real bug already: with this price table, a plan "upgrade" can lower the price, and a naive formula returns a negative charge. Follow the method below step by step.

## Method

0. **What this function is not for.** The first checkout of a `PENDING_PAYMENT` team is not a proration. The first period starts at the confirmation time (PRD 9.1, D-17), so the charge is the full `monthlyCents` of the chosen plan and seat limit, recorded as `INITIAL_CHARGE`. Use `monthlyCents` there, and `computeChange` only for teams that already have a subscription.
1. **Write `plans.ts` first.** One file, the only place prices and seat numbers exist. Use the table in the code below. Export `PLATFORM_SEAT_CAP = 200` next to it. `GET /api/v1/billing/plans` reads from this file.
2. **Write `monthlyCents`.** `base + max(0, seatLimit - included) * extraSeatPrice`. Starter has extra seat price 0 and a hard seat limit of 5, enforced by validation (step 6), not by the price.
3. **Write `daysLeft(periodStart, now)`.** Whole UTC days: `floor((now - periodStart) / 1 day)`, then `30 - elapsed`. The result must be 1 to 30. Outside that range it is not a plan change, it is the renewal path, so throw and ask Angel instead of clamping.
4. **Write `computeChange`.** Order of decisions:
   1. Same plan and same seat limit: `NO_CHANGE`.
   2. Compare **real monthly prices**. Target price equal or lower: `SCHEDULED`, charge 0, no refund (D-19).
   3. Otherwise `credit = floor(currentMonthly * left / 30)` and `cost = floor(targetMonthly * left / 30)`. Floor each one **separately**, then subtract.
   4. If `0 < charge < MIN_CHARGE_CENTS (100)`: the change applies now, the provider is asked for 0, and the charge is **carried forward**. Exactly 100 is charged.
5. **Write the validation function** (separate from the math), run before `computeChange`:
   - Starter: `seatLimit` must be exactly 5. Anything else: `409 PLAN_NO_EXTRA_SEATS`.
   - Team and Business: `seatLimit` at least the included seats and at most `PLATFORM_SEAT_CAP`.
   - Target `seatLimit` must be at least the seats in use now (active members plus pending invites): else `409 SEATS_EXCEED_TARGET`.
   - Seats in use is a primary-database read, never cached. It comes **into** the function as a number, so the function stays pure.
6. **Wrap it in the quote service.** The quote service loads the subscription and seats in use, calls `daysLeft` with the injected clock, validates, calls `computeChange`, and returns the result. The quote route has no side effects. The change route runs the same code again at confirmation (the app never sends an amount).
7. **Write the tests** (below) before you wire the routes.

## Verified starting point

This code was run against all the PRD reference numbers. Adapt names to the codebase, but do not change the arithmetic.

```ts
// server/src/modules/billing/proration.ts  (pure: no database, no clock)
export type PlanId = 'STARTER' | 'TEAM' | 'BUSINESS';

export interface Plan {
  id: PlanId;
  basePriceCents: number;
  includedSeats: number;
  extraSeatPriceCents: number; // 0 means extra seats are not available
}

export const PLANS: Record<PlanId, Plan> = {
  STARTER: { id: 'STARTER', basePriceCents: 2000, includedSeats: 5, extraSeatPriceCents: 0 },
  TEAM: { id: 'TEAM', basePriceCents: 5000, includedSeats: 15, extraSeatPriceCents: 300 },
  BUSINESS: { id: 'BUSINESS', basePriceCents: 12000, includedSeats: 40, extraSeatPriceCents: 200 },
};

export const PERIOD_DAYS = 30;
export const MIN_CHARGE_CENTS = 100;

export interface Subscription { planId: PlanId; seatLimit: number }

export function monthlyCents(s: Subscription): number {
  const plan = PLANS[s.planId];
  const extraSeats = Math.max(0, s.seatLimit - plan.includedSeats);
  return plan.basePriceCents + extraSeats * plan.extraSeatPriceCents;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole UTC days left in the 30-day period, 1..30. The caller passes `now`. */
export function daysLeft(periodStart: Date, now: Date): number {
  const elapsed = Math.floor((now.getTime() - periodStart.getTime()) / DAY_MS);
  const left = PERIOD_DAYS - elapsed;
  if (left < 1 || left > PERIOD_DAYS) {
    throw new Error(`daysLeft out of range: ${left}`); // ask Angel: this is the renewal path, not a change
  }
  return left;
}

export type ChangeTiming = 'NOW' | 'SCHEDULED' | 'NO_CHANGE';

export interface ChangeResult {
  timing: ChangeTiming;
  creditCents: number;
  costCents: number;
  chargeNowCents: number;   // what the provider is asked to charge now (0 when carried forward)
  carryForwardCents: number; // > 0 only when 0 < charge < MIN_CHARGE_CENTS
  currentMonthlyCents: number;
  targetMonthlyCents: number;
}

export function computeChange(current: Subscription, target: Subscription, left: number): ChangeResult {
  const currentMonthlyCents = monthlyCents(current);
  const targetMonthlyCents = monthlyCents(target);
  const base = { currentMonthlyCents, targetMonthlyCents, creditCents: 0, costCents: 0, chargeNowCents: 0, carryForwardCents: 0 };

  if (targetMonthlyCents === currentMonthlyCents && current.planId === target.planId && current.seatLimit === target.seatLimit) {
    return { ...base, timing: 'NO_CHANGE' };
  }
  // D-19: look at the real price, never at the plan names.
  if (targetMonthlyCents <= currentMonthlyCents) {
    return { ...base, timing: 'SCHEDULED' };
  }
  const creditCents = Math.floor((currentMonthlyCents * left) / PERIOD_DAYS);
  const costCents = Math.floor((targetMonthlyCents * left) / PERIOD_DAYS);
  const charge = costCents - creditCents; // positive: the target price is higher
  if (charge > 0 && charge < MIN_CHARGE_CENTS) {
    return { ...base, timing: 'NOW', creditCents, costCents, carryForwardCents: charge };
  }
  return { ...base, timing: 'NOW', creditCents, costCents, chargeNowCents: charge };
}
```

Notes on this code:

- `chargeNowCents` is what the provider is asked to charge now. When the charge is carried forward it is 0 and `carryForwardCents` holds the amount. The ledger row for that case is `CARRY_FORWARD`.
- `SCHEDULED` returns zeros. The caller writes the scheduled change (see the `ledger-and-subscription-state` skill).
- Nothing here reads the clock. `daysLeft` takes `now` as an argument.

## Things that go wrong

| Trap | What to do |
|---|---|
| Comparing plan names ("upgrade" means more money) | Compare `monthlyCents` of target and current. Team 55 seats is 17000, Business 55 seats is 15000 |
| `Math.round` or one `floor` on the difference | Floor credit and cost separately |
| Floats from `/ 30` leaking into a stored value | `Math.floor` immediately. Never store the unfloored value |
| Using the wrong "old" values for a second change | The second change starts from the state **after** the first, with `daysLeft` recomputed |
| Quote starts from the scheduled plan | A quote always starts from the **current** state |
| Treating Starter extra seats as a price problem | It is a validation rejection, `PLAN_NO_EXTRA_SEATS` |
| Reading the clock inside the function | Pass `now` in |
| Hard-coding 2000/5000/12000 outside `plans.ts` | Import from `plans.ts` (test files may assert literal numbers on purpose) |
| Sending or trusting an amount from the app | Recompute on the server at confirmation |

## Tests to write

**Table test (all 17 cases, exact numbers).** The code above produces these for the pure cases. Cases 7, 12, 13, 16, and 17 need more than the pure function:

| # | Case | Days left | Expected |
|---|---|---|---|
| 1 | Starter (5) to Team (15) | 20 | 2000 |
| 2 | Team (15) to Business (40) | 10 | 2334 (cost 4000, credit 1666) |
| 3 | Team 15 to 18 seats | 12 | 360 (cost 2360, credit 2000) |
| 4 | Business 40 to 42 seats | 15 | 200 |
| 5 | Starter to Team, first day | 30 | 3000 |
| 6 | Starter to Team, last day | 1 | 100 (cost 166, credit 66) |
| 7 | Starter to Team (24 left), then Team to Business (9 left) | 24, 9 | 2400, then 2100 (total 4500, with the first 2000 it is 6500) |
| 8 | Team 18 seats to Business | 20 | 4067 (cost 8000, credit 3933) |
| 9 | Business 40 to 41 seats, last day | 1 | 0 charged, 6 carried forward |
| 10 | Business 40 to Team 15, 10 members | any | 0, scheduled |
| 11 | Team 20 to 18 seats | any | 0, scheduled (renewal 6500 to 5900) |
| 12 | Add seats on Starter | any | rejected `PLAN_NO_EXTRA_SEATS` (validation test) |
| 13 | 8 members, target Starter | any | rejected `SEATS_EXCEED_TARGET` (validation test) |
| 14 | Team 55 to Business 55 | any | 0, scheduled (17000 vs 15000) |
| 15 | Business 55 to Team 55 | 20 | 1333 (cost 11333, credit 10000) |
| 16 | Boundary: case 6 (exactly 100 charged) and case 9 (6 carried) | 1 | 100 charged, 6 carried |
| 17 | Downgrade scheduled, then Team 15 to 18 | 12 | 360, and the schedule is dropped with a `CHANGE_CANCELLED` row (service-level test) |

Also test: `daysLeft` at day 0, day 29, and the day 30 throw; the function never returns a negative number; the pure function does not touch the clock (run it with a frozen clock and a different clock, same answer).

**Property test.** Random sequences of price-raising changes in one period. The sum paid stays within 1 cent per change of the exact time-weighted cost. No charge is ever negative. Use a seeded random generator and print the seed on failure. This version was run (20,000 sequences) and gave a worst error of 0.667 cents per change, matching the PRD's 0.67.

```ts
import { computeChange, monthlyCents, Subscription, PlanId } from './proration';

// Small seeded random number generator so a failure can be reproduced.
function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

const TOLERANCE_CENTS_PER_CHANGE = 1; // PRD 9.4: within 1 cent per change of the exact time-weighted cost

function runOnce(rand: () => number) {
  const ids: PlanId[] = ['STARTER', 'TEAM', 'BUSINESS'];
  let current: Subscription = { planId: 'STARTER', seatLimit: 5 };
  const initial = monthlyCents(current); // bought on day 0 with 30 days left
  let paid = initial;
  let lastLeft = 30;
  const segments: { sub: Subscription; fromLeft: number }[] = [{ sub: current, fromLeft: 30 }];
  let changes = 0;
  const lefts = Array.from({ length: 4 }, () => 1 + Math.floor(rand() * 29)).sort((a, b) => b - a);
  for (const left of lefts) {
    if (left >= lastLeft) continue;
    const planId = ids[Math.floor(rand() * 3)];
    const seatLimit = planId === 'STARTER' ? 5 : (planId === 'TEAM' ? 15 : 40) + Math.floor(rand() * 30);
    const target: Subscription = { planId, seatLimit };
    const r = computeChange(current, target, left);
    if (r.chargeNowCents < 0) throw new Error('negative charge');
    if (r.timing !== 'NOW') continue; // price-lowering changes wait for the period end, so they change nothing now
    paid += r.chargeNowCents + r.carryForwardCents; // carried cents are still owed
    segments.push({ sub: target, fromLeft: left });
    current = target; lastLeft = left; changes++;
  }
  segments.push({ sub: current, fromLeft: 0 });
  let exact = 0; // exact time-weighted cost, as a fraction of a cent
  for (let i = 0; i < segments.length - 1; i++) {
    exact += (monthlyCents(segments[i].sub) * (segments[i].fromLeft - segments[i + 1].fromLeft)) / 30;
  }
  return { error: Math.abs(paid - exact), changes };
}

const SEED = 12345;
const rand = makeRng(SEED);
let worst = 0;
for (let i = 0; i < 20000; i++) {
  const { error, changes } = runOnce(rand);
  const allowed = Math.max(1, changes) * TOLERANCE_CENTS_PER_CHANGE;
  if (error > allowed) throw new Error(`property failed, seed ${SEED}, run ${i}, error ${error}`);
  worst = Math.max(worst, changes ? error / changes : error);
}
console.log('property ok, worst error per change:', worst.toFixed(3));
```

When you adapt it to Vitest, keep the tolerance constant and the comment that names its source.

## Evidence to put in your report

- The command and the real output of the table test and the property test (pass counts).
- The worst error per change that the property test measured.
- Confirmation that `plans.ts` is the only file with prices.

## Done when

- All 17 cases and the property test pass.
- `plans.ts` is the only place with prices, and the app gets plans from the API.
- The quote route has no side effects, and the change route recomputes the amount.
- Angel can explain `credit`, `cost`, and why `floor` is applied separately, using the Team 12-days-left example (360 cents).
