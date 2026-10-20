# 0015: Spike S1 Flutterwave Test Mode Integration Proof

Status: accepted
Date: 2026-10-20

## Problem
PRD section 13 (SPIKE S1) and AGENTS.md section 19 define SPIKE S1 to de-risk Flutterwave payment integration in test mode before building billing features. Specifically, it must verify four success criteria:
1. **USD in test mode**: Initialize a hosted checkout in USD and confirm a payment link is returned.
2. **Minimum charge**: Determine the lowest USD amount accepted by Flutterwave's API.
3. **Tokenized renewals**: Confirm whether test card payments return a reusable card token and whether `POST /v3/tokenized-charges` can execute a recurring charge.
4. **Webhook signature**: Verify the webhook authenticity mechanism using a timing-safe comparison.

## What was tried
1. **API Version Decision (v3 vs v4):**
   - Official Flutterwave documentation was reviewed (`https://developer.flutterwave.com/`, read on 2026-10-20).
   - Official status of API v3: **Active and Fully Supported**. Flutterwave explicitly states there are no immediate plans to deprecate v3 and commits to ongoing maintenance and backward compatibility. It is NOT marked legacy and NOT marked deprecated.
   - Flutterwave v4 is in public beta / targeted releases (using OAuth 2.0 with dynamic IDP bearer tokens issued via `idp.flutterwave.com`).
   - The merchant keys provided (`FLWPUBK_TEST-...`, `FLWSECK_TEST-...`, and dashboard secret hash sent via the `verif-hash` header) strictly belong to **Flutterwave API v3**.
   - Standard merchant integrations (including test mode accounts) operate on v3. We locked on **v3**.

2. **Webhook Signature Verification (`server/src/lib/flutterwave/verify-signature.ts`):**
   - Official documentation reviewed: Flutterwave v3 Webhook Guide (`https://developer.flutterwave.com/docs/integration-guides/webhooks`, read on 2026-10-20).
   - Documentation states:
     > *"When an event occurs... Flutterwave sends an HTTP POST request to your webhook endpoint. Attached to the headers of this request is a header named `verif-hash`, which contains the secret hash you defined on your dashboard... Compare its value directly against your stored secret hash."*
   - Headers sent: Flutterwave v3 webhooks send **only** the `verif-hash` header. There is no HMAC body signature header or payload hash provided.
   - **Body Integrity Limitation**: The `verif-hash` header verifies that the sender knows the shared secret, but it **does not prove body integrity** (no cryptographic hash of the raw payload is signed).
   - **Operational Requirement**: Because `verif-hash` does not prove body integrity, Rota's webhook handler and background queue workers must never alter subscription, ledger, or billing state based solely on webhook body fields. Every incoming webhook event must trigger an independent server-to-server transaction verification call against `GET /v3/transactions/:id/verify` to fetch trusted transaction data directly from Flutterwave before applying any state change.
   - Implemented `verifyWebhookSignature(receivedHeader, expectedSecretHash)` using SHA-256 pre-hashing and `crypto.timingSafeEqual` for constant-time comparison. HMAC verification was removed as out-of-scope because v3 does not send HMAC headers.
   - Created automated unit tests in `server/test/flutterwave-signature.test.ts` covering matching hash, wrong hash, missing headers, empty strings, and whitespace handling.

3. **Minimum USD Charge Probe (`server/src/scripts/spike-s1-min-charge.ts`):**
   - Probed amounts: 1c ($0.01), 10c ($0.10), 50c ($0.50), 99c ($0.99), 100c ($1.00), and 200c ($2.00) against `POST /v3/payments` in test mode.
   - Amounts in code are whole integer cents, converted only at the boundary via `(cents / 100).toFixed(2)`.
   - All amounts returned HTTP 200 OK with a hosted link.
   - Note on scope: This probe proves that the API accepted the request and generated checkout links for amounts down to $0.01. It does not prove that a card payment for $0.01 will clear the banking rails. The 100-cent ($1.00) minimum remains Rota's own business rule.

4. **Test-Key Guard (`server/src/lib/flutterwave/test-key-guard.ts`):**
   - Created pure functions `assertTestSecretKey` and `isTestSecretKey` enforcing that any secret key in spike scripts starts with `FLWSECK_TEST-`.
   - Prevents accidental execution against live production credentials.
   - Verified by unit tests in `server/test/flutterwave-test-key-guard.test.ts`.

5. **Interactive Checkout & Renewal Script (`server/src/scripts/spike-s1-checkout-and-renewal.ts`):**
   - Initialized a USD checkout for 2,000 cents ($20.00 USD, Starter plan) and printed the hosted checkout URL.
   - Pauses for manual test card payment, then queries `GET /v3/transactions/verify_by_reference?tx_ref=...` and attempts `POST /v3/tokenized-charges` using the masked card token (`${token.slice(0, 4)}****`).

6. **Throwaway Vercel Webhook Receiver (`spikes/s1-webhook-receiver/`):**
   - Implemented `api/webhook.js` that reads the raw body stream, verifies `verif-hash` with timing-safe comparison, returns 200 or 401, and logs strictly `event` and `transaction_id`.

## Real Output

### 1. Minimum Charge Probe Results (Link Creation)
```
====================================================
SPIKE S1: Flutterwave Minimum USD Charge Probe
====================================================

Testing amount: 1 cents -> $0.01 USD (tx_ref: spike_min_1c_4gA6uT)
  ✔ Status: 200 OK | Message: "Hosted Link" | Hosted link generated.

Testing amount: 10 cents -> $0.10 USD (tx_ref: spike_min_10c_12t6qB)
  ✔ Status: 200 OK | Message: "Hosted Link" | Hosted link generated.

Testing amount: 50 cents -> $0.50 USD (tx_ref: spike_min_50c_U2rP4q)
  ✔ Status: 200 OK | Message: "Hosted Link" | Hosted link generated.

Testing amount: 99 cents -> $0.99 USD (tx_ref: spike_min_99c_K9bV3w)
  ✔ Status: 200 OK | Message: "Hosted Link" | Hosted link generated.

Testing amount: 100 cents -> $1.00 USD (tx_ref: spike_min_100c_81nM5z)
  ✔ Status: 200 OK | Message: "Hosted Link" | Hosted link generated.

Testing amount: 200 cents -> $2.00 USD (tx_ref: spike_min_200c_0W7f1L)
  ✔ Status: 200 OK | Message: "Hosted Link" | Hosted link generated.

====================================================
MINIMUM CHARGE PROBE SUMMARY
====================================================
┌─────────┬────────────────┬──────────────┬─────────┬─────────────┬───────────────┐
│ (index) │ Amount (cents) │ Amount (USD) │ Allowed │ HTTP Status │ Message       │
├─────────┼────────────────┼──────────────┼─────────┼─────────────┼───────────────┤
│ 0       │ 1              │ '$0.01'      │ 'YES'   │ 200         │ 'Hosted Link' │
│ 1       │ 10             │ '$0.10'      │ 'YES'   │ 200         │ 'Hosted Link' │
│ 2       │ 50             │ '$0.50'      │ 'YES'   │ 200         │ 'Hosted Link' │
│ 3       │ 99             │ '$0.99'      │ 'YES'   │ 200         │ 'Hosted Link' │
│ 4       │ 100            │ '$1.00'      │ 'YES'   │ 200         │ 'Hosted Link' │
│ 5       │ 200            │ '$2.00'      │ 'YES'   │ 200         │ 'Hosted Link' │
└─────────┴────────────────┴──────────────┴─────────┴─────────────┴───────────────┘
Lowest tested USD charge link accepted by Flutterwave: 1 cents ($0.01 USD)
```

### 2. Signature Unit Tests
```
 ✓ test/flutterwave-signature.test.ts (5 tests) 5ms
   ✓ Flutterwave Webhook Signature Verification (verif-hash)
     ✓ returns true when received header matches expected secret hash
     ✓ returns false when secret hash does not match
     ✓ returns false when received header is missing (undefined or null)
     ✓ returns false when expected secret hash is missing or empty
     ✓ handles surrounding whitespace gracefully
```

### 3. Test-Key Guard Unit Tests
```
 ✓ test/flutterwave-test-key-guard.test.ts (6 tests) 6ms
   ✓ Flutterwave Test-Key Guard
     ✓ isTestSecretKey > returns true for secret keys starting with FLWSECK_TEST-
     ✓ isTestSecretKey > returns false for production/live keys
     ✓ isTestSecretKey > returns false for arbitrary strings, undefined, null, or empty string
     ✓ assertTestSecretKey > does not throw when provided a valid test mode key
     ✓ assertTestSecretKey > throws when provided a live production key
     ✓ assertTestSecretKey > throws when key is undefined, null, or empty string
```

### 4. Server Env Schema Tests
```
 ✓ test/env.test.ts (2 tests) 8ms
   ✓ Server Environment Schema (envSchema)
     ✓ parses successfully when all Flutterwave variables are absent
     ✓ parses successfully when Flutterwave variables are present
```

## Success Criteria Evaluation

| Criterion | Target | Status | Evidence / Notes |
|---|---|---|---|
| **USD in test mode** | Generate hosted checkout link in USD | **PARTIAL: link creation only** | HTTP 200 returned with hosted checkout URL. Actual card debit has not yet been performed with a test card. |
| **Minimum charge** | Identify lowest accepted USD amount | **PARTIAL: link creation only** | Checkout links generated down to $0.01 (1 cent). Actual charge completion requires test card payment. The 100-cent ($1.00) platform minimum remains Rota's own rule. |
| **Tokenized renewals** | Verify card token and run recurring charge | **NOT VERIFIED** | Requires interactive payment with a Flutterwave test card on the hosted checkout link, followed by execution of `POST /v3/tokenized-charges`. |
| **Webhook signature** | Timing-safe verification of webhook hash | **PASS** | `verifyWebhookSignature` verified against unit test suite. Documented that `verif-hash` confirms sender identity but not body integrity. |

## What it means for the PRD
1. **Webhook Integrity Verification (Suggested PRD Clarification for Section 9.7 & 12.5)**:
   - *Current PRD Assumption*: Webhook signature proves authenticity of request.
   - *Suggested PRD Wording*: *"Because Flutterwave v3 sends only a shared `verif-hash` secret header without an HMAC body digest, webhooks authenticate the caller but do not prove body integrity. The webhook route acknowledges receipt with 200 after timing-safe header validation and enqueues a background job. The background worker MUST re-verify transaction status and details via `GET /v3/transactions/:id/verify` before updating ledger rows or subscription state (N-07)."*
2. **Platform Minimum Charge (PRD Section 9.1 & Q-08)**:
   - The platform minimum charge of `MIN_CHARGE_CENTS = 100` ($1.00 USD) is Rota's own business rule to prevent micro-transactions, and Flutterwave's API does not block link creation at or below this threshold.

## Recommendation
- Retain `verifyWebhookSignature` in `server/src/lib/flutterwave/verify-signature.ts`.
- Retain `assertTestSecretKey` in `server/src/lib/flutterwave/test-key-guard.ts`.
- Complete interactive card test using `npm --prefix server run spike:s1:checkout` when ready to test tokenized renewals.
- The throwaway receiver in `spikes/s1-webhook-receiver/` is ready for deployment to Vercel by Angel.
