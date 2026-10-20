# Spike S1: Throwaway Vercel Webhook Receiver

> **NOTICE: This is a temporary, throwaway receiver for Flutterwave SPIKE S1 manual testing.**
> The real webhook handler stays inside the Rota server (`server/src/`).
> This function exists solely to test live webhook delivery from Flutterwave's test environment without exposing local development machines.

---

## What It Does
1. Receives incoming `POST` requests from Flutterwave webhooks.
2. Reads the raw unparsed request stream.
3. Performs a timing-safe hash comparison between the incoming `verif-hash` header and the `FLUTTERWAVE_WEBHOOK_SECRET_HASH` environment variable.
4. Returns:
   - `200 { "signatureValid": true }` on valid signature.
   - `401 { "error": "Invalid webhook signature" }` on missing or mismatched signature.
5. Logs only non-sensitive identifiers: event type and transaction ID. Never logs sensitive payload bodies or tokens.

---

## How to Deploy to Vercel (Manual Deployment)

As specified in the spike plan, this is **not** deployed by automated tooling. Angel will deploy this to a NEW Vercel project:

1. In your terminal, navigate to this directory:
   ```bash
   cd spikes/s1-webhook-receiver
   ```
2. Deploy using the Vercel CLI (or link via Vercel Dashboard):
   ```bash
   vercel
   ```
3. In your Vercel Project Settings -> **Environment Variables**, add:
   - **Key**: `FLUTTERWAVE_WEBHOOK_SECRET_HASH`
   - **Value**: Your Flutterwave webhook secret hash (same value as in your `server/.env`)
4. Redeploy to production:
   ```bash
   vercel --prod
   ```
5. Copy your production deployment URL (e.g., `https://s1-webhook-receiver-xxxx.vercel.app/api/webhook`).
6. In your **Flutterwave Dashboard (Test Mode)** -> **Settings** -> **Webhooks**:
   - Set the webhook URL to: `https://<your-project>.vercel.app/api/webhook`
   - Ensure the secret hash in Flutterwave matches `FLUTTERWAVE_WEBHOOK_SECRET_HASH`.
   - Save settings.
7. Trigger a test event or make a test payment. Check the **Vercel Function Logs** to verify that `[SPIKE WEBHOOK] SUCCESS` is logged and `200` is returned.
