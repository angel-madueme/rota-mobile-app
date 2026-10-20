# 0015: Spike S1 Flutterwave Test Mode Integration Proof

Status: accepted
Date: 2026-10-20

## Problem
PRD section 13 (SPIKE S1) and AGENTS.md section 19 define SPIKE S1 to de-risk Flutterwave payment integration in test mode before building billing features. Specifically, it must verify four success criteria:
1. **USD in test mode**: Initialize a hosted checkout in USD and confirm a payment link is returned and payable.
2. **Minimum charge**: Determine the lowest USD amount accepted by Flutterwave's API.
3. **Tokenized renewals**: Confirm whether test card payments return a reusable card token and whether `POST /v3/tokenized-charges` can execute a recurring charge.
4. **Webhook signature**: Verify the webhook authenticity mechanism using a timing-safe comparison.

## What was tried
1. **API Version Decision (v3 vs v4):**
   - Official Flutterwave documentation was reviewed (`developer.flutterwave.com`, read on 2026-10-20).
   - Official status of API v3: "No, we have no immediate plans to deprecate v3." and "It will continue to be supported, and we'll provide ample notice before any deprecation happens."
   - The merchant keys provided (`FLWPUBK_TEST-...`, `FLWSECK_TEST-...`, and dashboard secret hash sent via the `verif-hash` header) belong to **Flutterwave API v3**. We locked on **v3**.
   - Quotes checked against the fetched pages on 2026-10-20.

2. **Webhook Signature Verification (`server/src/lib/flutterwave/verify-signature.ts` & Live Vercel Receiver):**
   - Official documentation reviewed: Webhooks page (`developer.flutterwave.com/docs/integration-guides/webhooks`, read on 2026-10-20).
   - Documentation states:
     > "If you specify a secret hash, we'll include it in our request to your webhook URL, in a header called verif-hash"
     > "In the webhook endpoint, check if the verif-hash header is present and that it matches the secret hash you set."
   - Quotes checked against the fetched pages on 2026-10-20.
   - The documentation page does not name an API version, so "v3 sends only verif-hash" is our inference.
   - The page's Django and Rails samples spell the header "verifi-hash". The live test confirmed the real incoming header name is `verif-hash`.
   - **Body Integrity Limitation**: The `verif-hash` header verifies that the sender knows the shared secret, but it **does not prove body integrity** (no cryptographic hash of the raw payload is signed).
   - **Operational Requirement**: Because `verif-hash` does not prove body integrity, Rota's webhook handler and background queue workers must never alter subscription, ledger, or billing state based solely on webhook body fields. Every incoming webhook event must trigger an independent server-to-server transaction verification call against `GET /v3/transactions/:id/verify` to fetch trusted transaction data directly from Flutterwave before applying any state change.
   - Implemented `verifyWebhookSignature(receivedHeader, expectedSecretHash)` using SHA-256 pre-hashing and `crypto.timingSafeEqual` for constant-time comparison. HMAC verification was removed as out-of-scope because v3 does not send HMAC headers.
   - Automated unit tests in `server/test/flutterwave-signature.test.ts` (5 tests) passed.
   - **Live Webhook Evidence**: The throwaway Vercel serverless function (`spikes/s1-webhook-receiver/`) received a live webhook from Flutterwave during test payment. The Vercel execution log confirmed:
     `POST /api/webhook 200`
     `[SPIKE WEBHOOK] SUCCESS: event=charge.completed, transaction_id=10564052`
     The header name `verif-hash` was matched and authenticated.

3. **Minimum USD Charge Probe (`server/src/scripts/spike-s1-min-charge.ts`):**
   - Probed amounts: 1c ($0.01), 10c ($0.10), 50c ($0.50), 99c ($0.99), 100c ($1.00), and 200c ($2.00) against `POST /v3/payments` in test mode.
   - Amounts in code are whole integer cents, converted only at the boundary via `(cents / 100).toFixed(2)`.
   - All amounts returned HTTP 200 OK with a hosted link.
   - Note on scope & limitation: This probe proves that the API generated checkout links for amounts down to $0.01. Test mode may not enforce the live minimum charge on banking rails. The 100-cent ($1.00) platform minimum remains Rota's own business rule.

4. **Test-Key Guard (`server/src/lib/flutterwave/test-key-guard.ts`):**
   - Created pure functions `assertTestSecretKey` and `isTestSecretKey` enforcing that any secret key in spike scripts starts with `FLWSECK_TEST-`.
   - Prevents accidental execution against live production credentials.
   - Verified by unit tests in `server/test/flutterwave-test-key-guard.test.ts`.

5. **Interactive Checkout & Renewal Script (`server/src/scripts/spike-s1-checkout-and-renewal.ts`):**
   - **Initial Checkout & Card Payment**: Paid with a Flutterwave test card for Starter plan (2,000 cents -> $20.00 USD).
     - Merchant Reference: `spike_s1_2000c_t2Rngt2C`
     - Transaction ID: `10564052`
     - Amount: `$20.00 USD`
     - Status: `successful`
     - Card Details: `NIGERIA NG`, `CREDIT`, `MASTERCARD`
     - Reusable Card Token: Returned successfully (`flw-****`).
   - **Tokenized Recurring Renewal (`POST /v3/tokenized-charges`)**:
     - *Issue 1 (Redirect URL)*: Initial call produced `HTTP 400: "Please enter a valid redirect url"`. Official documentation confirms `redirect_url` is a mandatory body parameter for tokenized charges. Fixed by adding `redirect_url: 'https://example.com/renewal-complete'`.
     - *Issue 2 (Country & DCC)*: When sending `country: 'US'` for a card issued in `NIGERIA NG`, Flutterwave returned `HTTP 400: "DCC Rate not set for currency. Contact support."`. Setting the country parameter to the merchant/card ISO code (`country: 'NG'`) resolved this.
     - *Result*: `POST /v3/tokenized-charges` succeeded with `HTTP 200 OK`, `status: "success"`, message `"Charge initiated"`, and returned renewal transaction ID `10564111`.
     - *Verification Result*: When verified via `GET /v3/transactions/10564111/verify`, the transaction status was `pending` across 5 polling attempts. Because the renewal verified as `pending` rather than `successful`, this criterion remains unverified until an explicit `successful` state is returned.

6. **Throwaway Vercel Webhook Receiver (`spikes/s1-webhook-receiver/`):**
   - Standalone Vercel function deployed by Angel. Verified live receipt of Flutterwave test webhook with timing-safe hash authentication and minimal identifier logging.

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

### 2. Live Tokenized Renewal Run Output
```
====================================================
SPIKE S1: Flutterwave USD Checkout & Tokenized Renewal
====================================================

--- Skipping Checkout: Re-verifying existing reference: spike_s1_2000c_t2Rngt2C ---
Existing Transaction Verified:
  Transaction ID: 10564052
  Reference:      spike_s1_2000c_t2Rngt2C
  Amount:         $20 USD
  Status:         successful
  Card Token:     flw-****
  Card Country:   NIGERIA NG
  Card Issuer:     CREDIT
  Card Type:      MASTERCARD

--- Step 4: Attempt Tokenized Renewal Charge ---
Attempting recurring charge of 2000 cents ($20.00 USD)...
Renewal tx_ref: spike_renewal_2000c_CIdnsi22
Using merchant country code: NG

Tokenized Charge HTTP Status: 200
Response Status:  success
Response Message: "Charge initiated"
Renewal TX ID:    10564111
Renewal Status:   pending
Response Code:    undefined
Response Text:    undefined

--- Step 5: Verify Renewal Transaction Directly via API ---
Querying verification for renewal: 10564111...
  [Poll 1/5] Status is still "pending", waiting 3s...
  [Poll 2/5] Status is still "pending", waiting 3s...
  [Poll 3/5] Status is still "pending", waiting 3s...
  [Poll 4/5] Status is still "pending", waiting 3s...
Renewal Verification API Result:
  Transaction ID:  10564111
  Reference:       spike_renewal_2000c_CIdnsi22
  Amount:          $20 USD
  Verified Status: pending

⚠ Tokenized renewal status is "pending", not "successful".

====================================================
SPIKE S1 RUN COMPLETED
====================================================
```

### 3. Signature Unit Tests
```
 ✓ test/flutterwave-signature.test.ts (5 tests) 13ms
   ✓ Flutterwave Webhook Signature Verification (verif-hash)
     ✓ returns true when received header matches expected secret hash
     ✓ returns false when secret hash does not match
     ✓ returns false when received header is missing (undefined or null)
     ✓ returns false when expected secret hash is missing or empty
     ✓ handles surrounding whitespace gracefully
```

### 4. Test-Key Guard Unit Tests
```
 ✓ test/flutterwave-test-key-guard.test.ts (6 tests) 13ms
   ✓ Flutterwave Test-Key Guard
     ✓ isTestSecretKey > returns true for secret keys starting with FLWSECK_TEST-
     ✓ isTestSecretKey > returns false for production/live keys
     ✓ isTestSecretKey > returns false for arbitrary strings, undefined, null, or empty string
     ✓ assertTestSecretKey > does not throw when provided a valid test mode key
     ✓ assertTestSecretKey > throws when provided a live production key
     ✓ assertTestSecretKey > throws when key is undefined, null, or empty string
```

### 5. Server Env Schema Tests
```
 ✓ test/env.test.ts (2 tests) 10ms
   ✓ Server Environment Schema (envSchema)
     ✓ parses successfully when all Flutterwave variables are absent
     ✓ parses successfully when Flutterwave variables are present
```

## Success Criteria Evaluation

| Criterion | Target | Status | Evidence / Notes |
|---|---|---|---|
| **USD in test mode** | Generate hosted checkout link and process payment in USD | **PASS** | Hosted link generated for $20.00 USD. Test card payment completed; transaction `10564052` verified via API as `status: "successful"`. |
| **Minimum charge** | Identify lowest accepted USD amount | **PARTIAL: link creation only** | Checkout links generated down to $0.01 (1 cent). Test mode may not enforce the live minimum charge on banking rails. The 100-cent ($1.00) platform minimum remains Rota's own rule. |
| **Tokenized renewals** | Verify card token and run recurring charge | **NOT VERIFIED** | Reusable card token `flw-****` obtained. `POST /v3/tokenized-charges` initiated with HTTP 200 (`status: "success"`), but transaction verification returned `pending`, not `successful`. |
| **Webhook signature** | Timing-safe verification of webhook hash | **PASS** | Confirmed by live Vercel execution log for `event=charge.completed` with `verif-hash` header returning HTTP 200, and verified by 5 automated unit tests. |

## What it means for the PRD
1. **Webhook Integrity Verification (Suggested PRD Clarification for Section 9.7 & 12.5)**:
   - *Current PRD Assumption*: Webhook signature proves authenticity of request.
   - *Suggested PRD Wording*: *"Because Flutterwave v3 sends only a shared `verif-hash` secret header without an HMAC body digest, webhooks authenticate the caller but do not prove body integrity. The webhook route acknowledges receipt with 200 after timing-safe header validation and enqueues a background job. The background worker MUST re-verify transaction status and details via `GET /v3/transactions/:id/verify` before updating ledger rows or subscription state (N-07)."*
2. **Platform Minimum Charge (PRD Section 9.1 & Q-08)**:
   - The platform minimum charge of `MIN_CHARGE_CENTS = 100` ($1.00 USD) is Rota's own business rule to prevent micro-transactions, and Flutterwave's API does not block link creation at or below this threshold.
3. **Tokenized Charges Requirement (PRD Section 9.5)**:
   - Tokenized charges require passing `redirect_url` and matching the merchant country code (`country: 'NG'`). In test mode, tokenized charges enter `pending` state upon initiation and may rely on asynchronous webhooks or provider settlement before reaching `successful`.

## Recommendation
- Retain `verifyWebhookSignature` in `server/src/lib/flutterwave/verify-signature.ts`.
- Retain `assertTestSecretKey` in `server/src/lib/flutterwave/test-key-guard.ts`.
- Retain `spike:s1:checkout` with `--reference` and `--amount` flags for testing.
