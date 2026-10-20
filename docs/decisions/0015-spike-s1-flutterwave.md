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
   - The page's Django and Rails samples spell the header "verifi-hash". The live test confirmed the incoming header name is `verif-hash`.
   - **Body Integrity Limitation**: The `verif-hash` header verifies that the sender knows the shared secret, but it **does not prove body integrity** (no cryptographic hash of the raw payload is signed).
   - **Operational Requirement**: Because `verif-hash` does not prove body integrity, Rota's webhook handler and background queue workers must never alter subscription, ledger, or billing state based solely on webhook body fields. Every incoming webhook event must trigger an independent server-to-server transaction verification call against `GET /v3/transactions/:id/verify` to fetch trusted transaction data directly from Flutterwave before applying any state change (N-07).
   - Implemented `verifyWebhookSignature(receivedHeader, expectedSecretHash)` using SHA-256 pre-hashing and `crypto.timingSafeEqual` for constant-time comparison. HMAC verification was removed as out-of-scope because v3 does not send HMAC headers.
   - Automated unit tests in `server/test/flutterwave-signature.test.ts` (5 tests) passed.
   - **Live Webhook Evidence**: Vercel execution logs show 2 real webhooks received, both returning HTTP 200 with timing-safe hash authentication confirmed:
     - 15:17 UTC: `POST /api/webhook 200` with `[SPIKE WEBHOOK] SUCCESS: event=charge.completed, transaction_id=10564052` (USD 20.00 payment)
     - 16:06 UTC: `POST /api/webhook 200` with `[SPIKE WEBHOOK] SUCCESS: event=charge.completed, transaction_id=10564167` (USD 1.00 payment)
     - No webhook arrived for any renewal attempt.

3. **USD Payments & Minimum Charge Probing:**
   - Link creation probe: tested amounts 1c ($0.01), 10c ($0.10), 50c ($0.50), 99c ($0.99), 100c ($1.00), and 200c ($2.00) against `POST /v3/payments`. All returned HTTP 200 OK with checkout links.
   - Real test card payments on Flutterwave test mode:
     - USD 20.00 payment (10564052): Successful at 15:17.
     - USD 1.00 payment (10564167): Successful at 16:06.
     - An earlier NGN 0.01 payment also succeeded in test mode on 2026-09-21.
   - Limitation: Test mode accepted even NGN 0.01, so test mode may not enforce the live minimum charge on banking rails. The live minimum charge is NOT VERIFIED. The 100-cent ($1.00) platform minimum remains Rota's own business rule.

4. **Test-Key Guard (`server/src/lib/flutterwave/test-key-guard.ts`):**
   - Created pure functions `assertTestSecretKey` and `isTestSecretKey` enforcing that any secret key in spike scripts starts with `FLWSECK_TEST-`.
   - Verified by 6 unit tests in `server/test/flutterwave-test-key-guard.test.ts`.

5. **Tokenized Renewal Charges (`POST /v3/tokenized-charges`):**
   - Reusable card token `flw-****` obtained from transactions `10564052` and `10564167`.
   - Required fields from official documentation (`developer.flutterwave.com`): `token`, `email`, `currency`, `country` (merchant ISO country code), `amount`, `tx_ref`, and `redirect_url`.
   - Note on `redirect_url`: An earlier call without `redirect_url` gave HTTP 400 "Please enter a valid redirect url". `redirect_url` is mandatory.
   - **DCC Error History (HTTP 400 "DCC Rate not set for currency. Contact support.")**:
     | Card Token Source | Country Param | Renewal Amount | Result / Status |
     |---|---|---|---|
     | USD 20 payment (`10564052`) | US | $20 | HTTP 400 "DCC Rate not set for currency. Contact support." |
     | USD 1 payment (`10564167`) | NG | $20 | HTTP 400 "DCC Rate not set for currency. Contact support." |
     | USD 20 payment (`10564052`) | NG | $20 | Accepted (HTTP 200, initiated) |
     | USD 1 payment (`10564167`) | US | $20 | Accepted (HTTP 200, initiated) |
     | USD 1 payment (`10564167`) | NG | $1 | Accepted (HTTP 200, initiated) |
     *Cause not proven. No single variable explains the DCC error across runs.*
   - **Renewal Runs & Authentication**:
     - Earlier unauthenticated renewals: Transactions `10564062`, `10564111`, and `10564169` initiated with HTTP 200 `status: "success"`, message `"Charge initiated"`. These were never authenticated and remain in status `pending`. No webhook arrived for them.
     - Authenticated renewal: Renewal `10564388` (USD 1.00, country `NG`, token from payment `10564167`) returned HTTP 200 "Charge initiated", status `pending`, authorization mode `"redirect"`, and a customer authentication redirect link at `meta.authorization.redirect` (a `ravesandboxapi.flutterwave.com` mockvbvpage link).
     - After opening the link and completing the test 3DS authentication, the verify endpoint returned status `"successful"` on the first poll (`auth_model: VBVSECURECODE`, `processor_response: Approved`).
     - **Renewal Webhook Evidence**: Vercel execution logs confirmed receipt of a `charge.completed` webhook at 18:27:21 UTC (POST 200) with `transaction_id=10564388` immediately after completing test authentication.

## Diagnostic Fields (Renewals)

Queried via `GET /v3/transactions/:id/verify`:

| Field | Transaction 10564062 | Transaction 10564111 | Transaction 10564169 | Transaction 10564388 (Authenticated) |
|---|---|---|---|---|
| `status` | `pending` | `pending` | `pending` | `successful` |
| `processor_response` | `Approved` | `Approved` | `Approved` | `Approved` |
| `charge_response_code` | `undefined` | `undefined` | `undefined` | `00` |
| `charge_response_message` | `undefined` | `undefined` | `undefined` | `Approved` |
| `auth_model` | `VBVSECURECODE` | `VBVSECURECODE` | `VBVSECURECODE` | `VBVSECURECODE` |
| `created_at` | `2026-10-20T14:22:27.000Z` | `2026-10-20T14:42:47.000Z` | `2026-10-20T15:06:24.000Z` | `2026-10-20T17:26:45.000Z` |
| `amount` | `20` | `20` | `20` | `1` |
| `currency` | `USD` | `USD` | `USD` | `USD` |

## Official Documentation on Tokenized Charge Completion

- **Source**: `https://developer.flutterwave.com/docs/tokenization` (read 2026-10-20)
- **Quotes**:
  - "By default, subsequent tokenized transactions are processed via 3D Secure (3DS)."
  - "NOAUTH: This model enables a smoother customer experience by bypassing identity verification."
  - Enabling NOAUTH requires contacting Flutterwave's support team "to have this feature enabled on your account."
  - The sample pending response includes a redirect_url "that directs the customer to the authentication page for verification."
- **Test Mode Auto-Completion**: How a pending tokenized charge completes automatically in test mode without an interactive OTP/3DS step is **not documented**.

## Success Criteria Evaluation

| Criterion | Target | Status | Evidence / Notes |
|---|---|---|---|
| **USD in test mode** | Generate hosted checkout link and process payment in USD | **PASS** | Both USD 20.00 (tx `10564052`) and USD 1.00 (tx `10564167`) payments succeeded on the test card and verified as `successful`. |
| **Minimum charge** | Identify lowest accepted USD amount | **PASS (100 cents in test mode only)** | USD 1.00 (100 cents) test card payment completed and verified as `successful` (tx `10564167`). Limitation: test mode accepted NGN 0.01 on 2026-09-21, so test mode may not enforce the live minimum. The live minimum charge is **NOT VERIFIED**. |
| **Tokenized renewals** | Verify card token and run recurring charge | **PASS WITH CONDITION: the renewal completes only after the customer completes 3DS authentication at the link in meta.authorization.redirect (verified in test mode with the sandbox mock page). Unattended renewals need NOAUTH (enabled by Flutterwave support on request, not requested, not verified)** | Reusable card token `flw-****` obtained. Renewal `10564388` (USD 1.00) completed with status `successful` after completing 3DS verification at the link returned in `meta.authorization.redirect` (`processor_response: Approved`), and a `charge.completed` webhook arrived at Vercel. Unauthenticated renewals (`10564062`, `10564111`, `10564169`) remain `pending` under `VBVSECURECODE`. |
| **Webhook signature** | Timing-safe verification of webhook hash | **PASS** | Confirmed by real webhooks received at Vercel (`10564052`, `10564167`, and renewal `10564388`) returning HTTP 200 with `verif-hash` header verified, and 5 automated unit tests passing. |

## Limitations
1. **Account Currency Limitation**: Test mode USD does not prove my live Nigerian merchant account can accept USD.
2. **Banking Rails Limitation**: Test mode accepted even NGN 0.01, so it may not enforce the live minimum charge on banking rails. The live minimum charge is NOT VERIFIED.
3. **Payload Integrity Limitation**: `verif-hash` authenticates the caller but does not sign body bytes. Rota must re-verify every transaction via `GET /v3/transactions/:id/verify` before updating billing state.

## Consequences for the PRD (proposed, not applied)

The following architectural consequences are identified from SPIKE S1 evidence for Angel's review (these are proposed recommendations and do not edit the PRD directly):

1. **(a) Asynchronous Renewal & Customer Authentication**: A renewal charge is asynchronous and may need customer authentication (`auth_model: VBVSECURECODE`) unless NOAUTH is provisioned by Flutterwave support.
2. **(b) Payment Attempt Lifecycle**: A renewal attempt stays `INITIATED` until a webhook or verify confirms it, and unauthenticated attempts must expire (`EXPIRED`).
3. **(c) Authentication Link Delivery & Grace Period**: The authentication link (`meta.authorization.redirect`) must be delivered to the Owner (push and email), which feeds the existing grace flow (PRD 9.8).
4. **(d) Webhook Re-verification & Idempotency**: The webhook handler re-verifies through `GET /v3/transactions/:id/verify` before changing billing state, and ignores duplicate or late webhooks (N-07, N-08).
5. **(e) Environment Variables**: PRD line 914 must replace `FLUTTERWAVE_WEBHOOK_SECRET` with `FLUTTERWAVE_WEBHOOK_SECRET_HASH` and add `FLUTTERWAVE_PUBLIC_KEY`.
6. **(f) Required Tokenized Charge Parameters**: `redirect_url` is required on tokenized charges (omitting it returns HTTP 400 "Please enter a valid redirect url").

