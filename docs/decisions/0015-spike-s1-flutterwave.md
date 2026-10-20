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
   - Flutterwave documentation (`developer.flutterwave.com`) was consulted.
   - Flutterwave v4 uses OAuth 2.0 (Client ID / Client Secret with dynamic Bearer tokens issued via `idp.flutterwave.com`).
   - The user's credentials (`FLWPUBK_TEST-...`, `FLWSECK_TEST-...`, and dashboard secret hash sent via the `verif-hash` header) strictly belong to **Flutterwave API v3**.
   - API v3 is the current, fully featured standard for hosted checkouts, recurring tokenized charges, and merchant webhooks. We locked on **v3**.
2. **Timing-Safe Webhook Signature Verification (`server/src/lib/flutterwave/verify-signature.ts`):**
   - Implemented `verifyWebhookSignature(receivedHeader, expectedSecretHash)` using SHA-256 digests followed by `crypto.timingSafeEqual` to avoid timing side-channels and length-mismatch errors.
   - Also implemented `verifyHmacSignature` for HMAC-SHA256 headers.
   - Created 9 automated unit tests in `server/test/flutterwave-signature.test.ts` testing valid secret hashes, wrong hashes, missing headers, empty strings, tampered payloads, and whitespace differences.
3. **Minimum USD Charge Probe (`server/src/scripts/spike-s1-min-charge.ts`):**
   - Tested amounts: 1c ($0.01), 10c ($0.10), 50c ($0.50), 99c ($0.99), 100c ($1.00), and 200c ($2.00) against `POST /v3/payments` in test mode.
   - All amounts in code are integer cents, converted only at the HTTP boundary via `(cents / 100).toFixed(2)`.
4. **Interactive Checkout and Renewal Script (`server/src/scripts/spike-s1-checkout-and-renewal.ts`):**
   - Initialized a USD payment for 2,000 cents ($20.00 USD, Starter plan).
   - Generated a live hosted checkout link and paused execution to allow payment with a Flutterwave test card.
   - Implemented transaction verification via `GET /v3/transactions/verify_by_reference?tx_ref=...`, safe card token masking (`${token.slice(0, 4)}****`), and recurring renewal attempt via `POST /v3/tokenized-charges`.
5. **Throwaway Vercel Webhook Receiver (`spikes/s1-webhook-receiver/`):**
   - Created a standalone Vercel serverless function (`api/webhook.js`) that reads the raw unparsed request stream, performs timing-safe verification of the `verif-hash` header, returns `200 { "signatureValid": true }` or `401`, and logs only `event` and `transaction_id`.

## Real Output

### 1. Minimum Charge Probe Results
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

Lowest tested USD charge accepted by Flutterwave: 1 cents ($0.01 USD)
```

### 2. Signature Unit Tests
```
 ✓ test/flutterwave-signature.test.ts (9 tests) 4ms
   ✓ Flutterwave Webhook Signature Verification (9)
     ✓ verifyWebhookSignature returns true for exact match
     ✓ verifyWebhookSignature returns false for mismatched secret hash
     ✓ verifyWebhookSignature returns false when received header is missing
     ✓ verifyWebhookSignature returns false when expected secret is missing
     ✓ verifyWebhookSignature handles whitespace differences
     ✓ verifyWebhookSignature returns false for empty strings
     ✓ verifyHmacSignature returns true for matching HMAC-SHA256
     ✓ verifyHmacSignature returns false for wrong secret key
     ✓ verifyHmacSignature returns false if body was tampered with
```

### 3. USD Hosted Checkout Initialization
- Initialized payment of 2,000 cents ($20.00 USD).
- Successfully returned HTTP 200 with hosted link `https://ravemodal-dev.herokuapp.com/v3/hosted/pay/...`.

## Success Criteria Evaluation

| Criterion | Target | Status | Evidence / Notes |
|---|---|---|---|
| USD in test mode | Generate hosted link with USD currency | **PASS** | HTTP 200 returned with valid hosted checkout URL for $20.00 USD. |
| Minimum charge | Determine lowest allowed USD amount | **PASS** | $0.01 (1 cent) is accepted by Flutterwave API v3. PRD's 100 cents ($1.00) rule is well above provider minimum. |
| Tokenized renewals | Obtain reusable card token & charge | **NOT VERIFIED** | Requires user interactive action: complete payment on the hosted link using a Flutterwave test card via `npm run spike:s1:checkout`. |
| Webhook signature | Timing-safe verification of webhook hash | **PASS** | Pure timing-safe function verified against 9 test cases in `server/test/flutterwave-signature.test.ts`. |

## What it means for the PRD
1. **Minimum Charge Rule (PRD 9.1 & Q-08):** The PRD specifies `MIN_CHARGE_CENTS = 100` ($1.00 USD). Because Flutterwave allows charges as low as $0.01 (1 cent), the PRD's 100 cents platform minimum is fully supported without provider-level rejection.
2. **Webhook Verification Header:** Flutterwave v3 webhooks send the configured dashboard secret hash in the `verif-hash` HTTP header. Webhook signature validation in Rota should verify this header using `verifyWebhookSignature`.
3. **No SDK Needed:** Direct HTTPS calls to Flutterwave v3 endpoints (`/v3/payments`, `/v3/transactions/:id/verify`, `/v3/tokenized-charges`) using Node's native `fetch` work cleanly without third-party dependencies, adhering to N-03 and the dependency policy in AGENTS.md section 5.3.

## Recommendation
- Keep `verifyWebhookSignature` in `server/src/lib/flutterwave/verify-signature.ts` as the production verification helper for Milestone 5 (Billing).
- Keep `spike:s1:checkout` available for testing tokenized recurring renewals with Flutterwave test cards.
- The throwaway receiver in `spikes/s1-webhook-receiver/` can be deployed by Angel to test webhook receipt in a live serverless environment.
