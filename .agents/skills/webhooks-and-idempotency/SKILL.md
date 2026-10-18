---
name: webhooks-and-idempotency
description: Use when building the PaymentProvider adapter and fake, the Flutterwave webhook route and job, payment attempts, or the Idempotency-Key handling for payment-initiating requests in Rota.
---

# Skill: Webhooks and idempotency

| | |
|---|---|
| Rules to read first | `.agents/rules/money-and-billing.md` (sections 6 to 8), `.agents/rules/security.md` (section 10), `.agents/rules/backend-architecture.md` (jobs), `.agents/rules/testing.md` |
| PRD | FR-BILL-05, FR-BILL-06, FR-SYS-06, FR-SYS-07, IQ-05, R-04, R-06 |
| Related skills | `ledger-and-subscription-state` (what the job writes), `proration-engine` (the amount) |
| Blocked by | **SPIKE S1** for anything that depends on Flutterwave behavior |
| Milestone | M0 (spike), M5 |

## The one idea

The app never decides that money arrived. A webhook is only a **hint**. The server believes a payment only after: the signature checks out, the event is stored once, a job re-verifies the transaction directly with the provider, and the amount, currency, and `tx_ref` match the attempt. Then, and only then, a conditional update changes state.

## Files

| File | Job |
|---|---|
| `server/src/lib/paymentProvider.ts` | The `PaymentProvider` interface (the Adapter pattern) |
| `server/src/lib/paymentProvider.flutterwave.ts` | The real adapter. Uses `fetch`. Built after SPIKE S1 |
| `server/src/lib/paymentProvider.fake.ts` | The fake for tests |
| `server/src/modules/billing/webhook.route.ts` | The webhook route (raw body) |
| `server/src/jobs/webhookProcessor.ts` | The job that verifies and applies |
| `server/src/middleware/idempotency.ts` | `Idempotency-Key` handling |
| `server/src/jobs/reconciler.ts` | Re-enqueues stored but unprocessed events |

## Step 0: SPIKE S1 (before the real adapter)

Prove on a Flutterwave test account, with real output saved in a decision record:

1. Does test mode accept **USD** checkout with the test cards?
2. What is the smallest accepted amount? (Q-08 default is 100 cents.)
3. Can a saved card token be charged in test mode for renewals? (Q-04. If not, renewals send a payment link and use the same webhook path.)
4. How is the webhook signature sent and checked? Copy the exact header name and method from the **current** Flutterwave docs. Do not write it from memory.
5. What is in the webhook payload: event id, `tx_ref`, status, amount, currency?
6. What does the verify-transaction endpoint return?
7. How are decimals handled? The adapter is the only place that converts cents to the provider's decimal format and back, with its own test (N-02).

If any answer breaks the PRD, stop and report (N-18). Do not choose a fallback yourself.

## Step 1: The interface

The rest of the code depends on this interface, never on Flutterwave directly. Everything uncertain from S1 hides behind it.

```ts
// pattern: names are a proposal, the shapes follow PRD FR-BILL-05
export interface VerifiedTransaction {
  txRef: string;
  status: 'SUCCESSFUL' | 'FAILED' | 'PENDING' | 'NOT_FOUND';
  amountCents: number;      // converted from the provider's format inside the adapter
  currency: string;
  providerRef: string;
}
export interface ParsedEvent { eventId: string; txRef: string | null; type: string }

export interface PaymentProvider {
  createCheckout(i: { txRef: string; amountCents: number; currency: 'USD'; customerEmail: string; redirectUrl: string }): Promise<{ checkoutUrl: string }>;
  verifyTransaction(txRef: string): Promise<VerifiedTransaction>;
  chargeToken(i: { token: string; txRef: string; amountCents: number; currency: 'USD'; customerEmail: string }): Promise<{ accepted: boolean }>;
  verifySignature(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): boolean;
  parseEvent(rawBody: Buffer): ParsedEvent;
}
```

`tx_ref` is the **payment attempt id**.

## Step 2: The fake provider

Tests never call Flutterwave. The fake must be able to simulate: success, failure, pending, amount mismatch, currency mismatch, unknown `tx_ref`, bad signature, duplicate events, and a slow response. It signs bodies with an HMAC so the **raw-body test is real**. (The fake's HMAC is only a test device. The real scheme comes from S1, hidden inside the real adapter.)

## Step 3: The webhook route

Rules: raw body, verify first, store once, enqueue, answer fast, no payment logic here. This demo was run: a valid body gives 200, a duplicate gives 200, a re-serialized body gives 401, a missing signature gives 401.

```ts
import express from 'express';
import { createHmac, timingSafeEqual, createHash } from 'node:crypto';

// ---- fake provider signature (HMAC-SHA256 over the RAW bytes) ----
const SECRET = 'whsec_test';
export const sign = (raw: Buffer | string) => createHmac('sha256', SECRET).update(raw).digest('hex');
export function verifySignature(raw: Buffer, header: string | undefined): boolean {
  if (!header) return false;
  const a = Buffer.from(sign(raw)); const b = Buffer.from(header);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---- canonical JSON for idempotency request hashes ----
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v as object).sort().map(k => JSON.stringify(k) + ':' + canonical((v as any)[k])).join(',') + '}';
  }
  return JSON.stringify(v);
}
export const requestHash = (method: string, route: string, body: unknown) =>
  createHash('sha256').update(canonical({ method, route, body })).digest('hex');

// ---- app: webhook route mounted BEFORE express.json() ----
const seen = new Set<string>();
const app = express();
app.post('/api/v1/webhooks/flutterwave', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
  const raw = req.body as Buffer;
  if (!verifySignature(raw, req.header('x-fake-signature'))) return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Invalid signature' } });
  const evt = JSON.parse(raw.toString('utf8'));
  if (seen.has(evt.id)) return res.status(200).json({ data: { duplicate: true } });
  seen.add(evt.id);
  res.status(200).json({ data: { received: true } });
});
app.use(express.json());

const server = app.listen(0, async () => {
  const port = (server.address() as any).port; const url = `http://127.0.0.1:${port}/api/v1/webhooks/flutterwave`;
  const body = '{"id":"evt_1","tx_ref":"att_1"}';
  const post = async (b: string, sig: string) => (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fake-signature': sig }, body: b })).status;
  console.log('valid raw body       ->', await post(body, sign(body)), '(expect 200)');
  console.log('same event again     ->', await post(body, sign(body)), '(expect 200, duplicate)');
  const reserialized = JSON.stringify(JSON.parse(body), null, 2);
  console.log('re-serialized body   ->', await post(reserialized, sign(body)), '(expect 401)');
  console.log('no signature         ->', await post(body, ''), '(expect 401)');
  console.log('hash same order      ->', requestHash('POST', '/x', { a: 1, b: 2 }) === requestHash('POST', '/x', { b: 2, a: 1 }));
  console.log('hash diff body       ->', requestHash('POST', '/x', { a: 1 }) !== requestHash('POST', '/x', { a: 2 }));
  server.close();
});
```

In the real route, replace the in-memory `seen` set with an insert into `webhook_events` (unique on `(provider, providerEventId)`):

```ts
// pattern, not yet run against a database
try {
  await db.webhookEvent.create({ data: { provider: 'flutterwave', providerEventId: evt.eventId, payload, signatureValid: true, status: 'RECEIVED', receivedAt: clock.now() } });
} catch (e) {
  if (isUniqueViolation(e)) return res.status(200).json({ data: { duplicate: true } }); // do nothing
  throw e;
}
await webhooksQueue.add('process', { eventId: stored.id }, { jobId: `webhook-${stored.id}` }); // see the job id note
return res.status(200).json({ data: { received: true } });
```

Notes:

- **Job id note.** The PRD example is `webhook:<eventId>`. BullMQ may reject custom ids that contain `:` or that look like integers. Check the pinned BullMQ version. If it rejects them, use `webhook-<id>`, and note it in a decision record.
- If the enqueue fails after the event is stored, log an error and still return `200`. The **reconciler** re-enqueues it.
- The signature step must come first. An invalid signature returns `401` and stores nothing trusted.
- The body size limit is small. Unknown routes or methods never reach this handler.

## Step 4: The processing job

Input: an event id. The job is **idempotent** and safe to retry. Steps:

1. Load the event. If already processed, return.
2. Find the attempt by `tx_ref` (the attempt id). **None found:** mark the event as ignored, log it (`warn`), return. This is the "unknown event" rule.
3. `provider.verifyTransaction(txRef)`.
   - `PENDING` or a provider error: throw, so BullMQ retries with backoff.
   - `FAILED`: conditionally mark the attempt failed, notify the Owner, mark the event processed.
   - `NOT_FOUND`: log an error. Do not apply.
4. For `SUCCESSFUL`, compare **amount, currency, and `tx_ref`** with the attempt. Any mismatch: do **not** apply. Log an `error` with `paymentAttemptId` and `txRef`, mark the event as failed verification, and tell Angel in the report (do not retry forever).
5. In **one database transaction with the team row lock**:
   1. Conditional update of the attempt: only if its status is still `INITIATED` (or `EXPIRED`, the stale case below). If zero rows changed, another job already applied it. Stop quietly.
   2. Apply the plan change and write the ledger rows (see `ledger-and-subscription-state`).
   3. Mark the event processed.
6. After the commit, enqueue the Owner notification.

**Stale attempts (the PRD rule):** if success arrives after the attempt expired (30 minutes), the money is recorded, the change is applied from that moment, a `warn` is logged, and the Owner is notified. Nothing is dropped. If the target plan no longer fits (for example seats in use now exceed it), do not apply it silently. Record the money and stop for Angel's decision.

Attempt status names (`INITIATED`, `SUCCEEDED`, `FAILED`, `EXPIRED`) are a proposal beyond the PRD, which only names `INITIATED`. Record them in a decision record.

## Step 5: The reconciler

A `maintenance` job, every minute: find `webhook_events` with status `RECEIVED` and `receivedAt` older than 60 seconds, and enqueue them with the same deterministic job id. This closes the gap if the server crashes between "event stored" and "job enqueued" (R-06 context). It also helps after a free-tier spin-down (R-04).

A second `maintenance` job expires attempts after 30 minutes (`INITIATED` to `EXPIRED`).

## Step 6: Idempotency keys (FR-BILL-06)

Applies to payment-initiating requests (`POST /teams/:teamId/billing/changes`). Stored in the **database** table `idempotency_keys` `(key, userId, route, requestHash, response, createdAt)`, unique `(userId, key)`. Never only in Redis.

Flow:

1. Header required and must be a UUID. Missing or invalid: `400 VALIDATION_ERROR`.
2. `requestHash` = SHA-256 of canonical JSON (sorted keys) of method, route pattern, and body. The demo above includes `canonical` and `requestHash` and was run.
3. Insert the row with `response = null`.
4. On a unique violation, load the existing row:
   - different `requestHash`: `422 IDEMPOTENCY_KEY_REUSED`.
   - same hash and `response` is set: replay the stored status and body.
   - same hash and `response` is null: `409 REQUEST_IN_PROGRESS`.
5. Run the handler. Store the final status and body in `response` for any result below 500. For a 5xx result, delete the row so the client can retry.
6. Keys expire after 24 hours (maintenance job).

PRD gap: the PRD does not say what happens to a row stuck with `response = null` after a crash. Proposal for a decision record: treat an in-progress row older than 2 minutes as abandoned (delete it and run again). Ask Angel to confirm.

Every payment-initiating request also needs the **one active attempt per team** rule: a unique partial index on `payment_attempts(teamId) WHERE status = 'INITIATED'`. A second change request while one is live returns `409 PAYMENT_IN_PROGRESS`. Idempotency and this index solve different problems. Keep both.

## Things that go wrong

| Trap | Fix |
|---|---|
| `express.json()` runs before the webhook route | Mount the raw route first. A re-serialized body fails the signature |
| Doing payment logic in the handler | Handler stores and enqueues only |
| Trusting the webhook payload as proof | Re-verify with the provider, compare amount, currency, `tx_ref` |
| Two jobs both apply a change | Conditional update on the attempt inside the team-lock transaction |
| Idempotency kept only in Redis | Database table |
| Same key, different body treated as a replay | `422 IDEMPOTENCY_KEY_REUSED` |
| Throwing on a duplicate event | Return `200` and do nothing |
| Enqueue before the transaction commits | Enqueue after |
| Logging the payload or secrets | Redaction. Log ids and cents only |
| Treating the redirect page as proof | The landing page never changes state. The app polls the attempt |
| Real Flutterwave in tests | Fake provider only |

## Tests to write

- Invalid signature: `401`, no event stored.
- Valid signature, same event sent three times: one `webhook_events` row, one job, one ledger effect (IQ-05).
- Two copies of the job run at once: only one applies the change.
- Re-serialized body fails verification; the exact raw body passes.
- Amount mismatch, currency mismatch, and unknown `tx_ref`: nothing applied, logged correctly.
- Provider re-verify says `PENDING`: the job retries, then applies when `SUCCESSFUL`.
- Stale attempt: money recorded, change applied, warning logged, Owner notified.
- Reconciler picks up an event stored but never enqueued.
- Idempotency: same key and body gives the stored response; same key and a different body gives `422`; two concurrent identical requests give one `409 REQUEST_IN_PROGRESS`; 5xx removes the key.
- A second change while an attempt is `INITIATED` gives `409 PAYMENT_IN_PROGRESS`.
- Adapter conversion cents to provider format and back (the one decimal test).

## Evidence to put in your report

The real test output, the S1 spike record (when relevant), and a sample of real log lines for one fake payment showing `paymentAttemptId` and `txRef` on every line (this feeds the worked trace in `ARCHITECTURE.md`).

## Done when

- No code path marks a payment successful without a signature check, a provider re-verify, and a matching amount, currency, and `tx_ref`.
- Duplicates and races are proven harmless by tests.
- Angel can answer IQ-05: the same webhook arrives three times, and exactly one effect happens, and why.
