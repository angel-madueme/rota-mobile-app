import readline from 'node:readline';
import { nanoid } from 'nanoid';
import { config } from '../config/env.js';
import { assertTestSecretKey } from '../lib/flutterwave/test-key-guard.js';
import { parseCheckoutArgs, resolveEffectiveAmounts } from '../lib/flutterwave/checkout-args.js';

interface VerifyResponse {
  status: string;
  message: string;
  data?: {
    id: number;
    tx_ref: string;
    flw_ref?: string;
    amount: number;
    currency: string;
    status: string;
    processor_response?: string;
    charge_response_code?: string;
    charge_response_message?: string;
    auth_model?: string;
    created_at?: string;
    customer?: {
      email: string;
      name?: string;
    };
    card?: {
      first_6digits?: string;
      last_4digits?: string;
      issuer?: string;
      country?: string;
      type?: string;
      token?: string;
      life_time_token?: string;
    };
  };
}

interface TokenChargeResponse {
  status: string;
  message: string;
  data?: {
    id: number;
    tx_ref: string;
    flw_ref?: string;
    amount: number;
    currency: string;
    status: string;
    auth_model?: string;
    auth_url?: string;
    charge_response_code?: string;
    charge_response_message?: string;
    meta?: {
      authorization?: {
        mode?: string;
        redirect?: string;
      };
    };
  };
  meta?: {
    authorization?: {
      mode?: string;
      redirect?: string;
    };
  };
}

function maskToken(token?: string): string {
  if (!token) return 'NONE';
  if (token.length <= 4) return '****';
  return `${token.slice(0, 4)}****`;
}

function ask(question: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function verifyTransaction(secretKey: string, txRefOrId: string | number): Promise<VerifyResponse> {
  const isId = typeof txRefOrId === 'number' || /^\d+$/.test(String(txRefOrId));
  const verifyUrl = isId
    ? `https://api.flutterwave.com/v3/transactions/${txRefOrId}/verify`
    : `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(String(txRefOrId))}`;

  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(verifyUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
        },
      });

      return (await res.json()) as VerifyResponse;
    } catch (err) {
      lastError = err;
      if (attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
  }

  throw lastError;
}

async function runCheckoutAndRenewalSpike() {
  const parsedArgs = parseCheckoutArgs(process.argv.slice(2));
  const {
    reference: existingRef,
    country: cliCountry,
    dryRun,
  } = parsedArgs;

  let { paymentAmountCents, renewalAmountCents } = parsedArgs;

  if (dryRun) {
    console.log('--- Dry Run Mode ---');
    console.log(`Payment amount: ${paymentAmountCents} cents`);
    console.log(`Renewal amount: ${renewalAmountCents} cents`);
    console.log(`Reference:      ${existingRef ?? 'none'}`);
    console.log(`Merchant country: ${cliCountry ?? config.FLUTTERWAVE_MERCHANT_COUNTRY ?? 'NG'}`);
    return;
  }

  console.log('====================================================');
  console.log('SPIKE S1: Flutterwave USD Checkout & Tokenized Renewal');
  console.log('====================================================\n');

  if (!existingRef) {
    console.log(`Payment amount: ${paymentAmountCents} cents`);
  }

  const secretKey = config.FLUTTERWAVE_SECRET_KEY;
  assertTestSecretKey(secretKey);

  let cardToken: string | undefined;
  let customerEmail = 'angel_spike@example.com';

  if (existingRef) {
    console.log(`--- Skipping Checkout: Re-verifying existing reference: ${existingRef} ---`);
    const verifyData = await verifyTransaction(secretKey, existingRef);

    if (verifyData.status !== 'success' || !verifyData.data) {
      throw new Error(`Failed to verify transaction ${existingRef}: ${verifyData.message}`);
    }

    const tx = verifyData.data;
    const resolved = resolveEffectiveAmounts(parsedArgs, tx.amount);
    paymentAmountCents = resolved.paymentAmountCents;
    renewalAmountCents = resolved.renewalAmountCents;

    console.log(`Payment amount: ${paymentAmountCents} cents`);
    console.log('Existing Transaction Verified:');
    console.log(`  Transaction ID: ${tx.id}`);
    console.log(`  Reference:      ${tx.tx_ref}`);
    console.log(`  Amount:         $${tx.amount} ${tx.currency}`);
    console.log(`  Status:         ${tx.status}`);

    cardToken = tx.card?.token || tx.card?.life_time_token;
    customerEmail = tx.customer?.email || customerEmail;
    console.log(`  Card Token:     ${maskToken(cardToken)}`);
    console.log(`  Card Country:   ${tx.card?.country}`);
    console.log(`  Card Issuer:    ${tx.card?.issuer}`);
    console.log(`  Card Type:      ${tx.card?.type}`);

    if (!cardToken) {
      throw new Error('Transaction verified successfully but no reusable card token was found in card details.');
    }
  } else {
    // 1. Create USD Payment
    const amountDollars = (paymentAmountCents / 100).toFixed(2);
    const txRef = `spike_s1_${paymentAmountCents}c_${nanoid(8)}`;

    console.log('\n--- Step 1: Initialize USD Hosted Checkout ---');
    console.log(`Amount: ${paymentAmountCents} cents -> $${amountDollars} USD`);
    console.log(`Merchant Reference: ${txRef}`);
    console.log(`Customer: ${customerEmail}`);

    const initRes = await fetch('https://api.flutterwave.com/v3/payments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        tx_ref: txRef,
        amount: Number(amountDollars),
        currency: 'USD',
        redirect_url: 'https://example.com/checkout-complete',
        customer: {
          email: customerEmail,
          name: 'Angel Test',
        },
        customizations: {
          title: 'Rota Subscription (Test Mode)',
          description: `Test payment of ${paymentAmountCents} cents ($${amountDollars} USD)`,
        },
      }),
    });

    const initData = (await initRes.json()) as { status: string; message: string; data?: { link: string } };
    if (!initRes.ok || initData.status !== 'success' || !initData.data?.link) {
      throw new Error(`Failed to initialize payment (${initRes.status}): ${initData.message}`);
    }

    const checkoutUrl = initData.data.link;
    console.log('\n✔ Hosted Checkout Link Created:');
    console.log(`\n  👉 ${checkoutUrl}\n`);

    // 2. Wait for user to pay with Flutterwave test card
    console.log('--- Step 2: Complete Test Card Payment ---');
    console.log('Open the link above in your browser and complete payment with a Flutterwave TEST card.');

    const answer = await ask('\nPress Enter after you have completed payment (or paste transaction_id if redirected): ');

    // 3. Verify Transaction
    console.log('\n--- Step 3: Verify Transaction via Flutterwave API ---');
    const verifyTarget = answer && /^\d+$/.test(answer) ? answer : txRef;
    console.log(`Verifying: ${verifyTarget}`);

    const verifyData = await verifyTransaction(secretKey, verifyTarget);
    if (verifyData.status !== 'success' || !verifyData.data) {
      console.error(`Verification API response: ${verifyData.message}`);
      return;
    }

    const tx = verifyData.data;
    console.log('Verification Result:');
    console.log(`  Transaction ID: ${tx.id}`);
    console.log(`  Reference:      ${tx.tx_ref}`);
    console.log(`  Amount:         $${tx.amount} ${tx.currency}`);
    console.log(`  Status:         ${tx.status}`);

    cardToken = tx.card?.token || tx.card?.life_time_token;
    customerEmail = tx.customer?.email || customerEmail;
    console.log(`  Card Token:     ${maskToken(cardToken)}`);
    console.log(`  Card Country:   ${tx.card?.country}`);
    console.log(`  Card Issuer:    ${tx.card?.issuer}`);
    console.log(`  Card Type:      ${tx.card?.type}`);

    if (!cardToken) {
      console.warn('\n⚠ No reusable card token was returned in the transaction object.');
      return;
    }
  }

  // 4. Attempt Tokenized Renewal Charge with required redirect_url and merchant country
  console.log('\n--- Step 4: Attempt Tokenized Renewal Charge ---');
  console.log(`Renewal amount: ${renewalAmountCents} cents`);
  const renewalDollars = (renewalAmountCents / 100).toFixed(2);
  const renewalTxRef = `spike_renewal_${renewalAmountCents}c_${nanoid(8)}`;

  console.log(`Attempting recurring charge of ${renewalAmountCents} cents ($${renewalDollars} USD)...`);
  console.log(`Renewal tx_ref: ${renewalTxRef}`);

  const merchantCountry = cliCountry || config.FLUTTERWAVE_MERCHANT_COUNTRY || 'NG';
  console.log(`Using merchant country code: ${merchantCountry}`);

  const renewalPayload: Record<string, unknown> = {
    token: cardToken,
    currency: 'USD',
    country: merchantCountry,
    amount: Number(renewalDollars),
    email: customerEmail,
    tx_ref: renewalTxRef,
    redirect_url: 'https://example.com/renewal-complete',
  };

  const renewalRes = await fetch('https://api.flutterwave.com/v3/tokenized-charges', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(renewalPayload),
  });

  const renewalData = (await renewalRes.json()) as TokenChargeResponse;
  console.log(`\nTokenized Charge HTTP Status: ${renewalRes.status}`);
  console.log(`Response Status:  ${renewalData.status}`);
  console.log(`Response Message: "${renewalData.message}"`);

  let renewalTransactionId: number | undefined;
  if (renewalData.data) {
    renewalTransactionId = renewalData.data.id;
    console.log(`Renewal TX ID:    ${renewalData.data.id}`);
    console.log(`Renewal Status:   ${renewalData.data.status}`);
  }

  // Exact JSON key paths: meta.authorization.mode and meta.authorization.redirect
  const authMode =
    renewalData.meta?.authorization?.mode ??
    renewalData.data?.meta?.authorization?.mode ??
    renewalData.data?.auth_model ??
    'unknown';

  const authLink =
    renewalData.meta?.authorization?.redirect ??
    renewalData.data?.meta?.authorization?.redirect ??
    renewalData.data?.auth_url;

  console.log(`\nAuthorization Mode: ${authMode}`);
  if (authLink) {
    console.log(`\n👉 Customer Authentication Link:`);
    console.log(`   ${authLink}\n`);
  } else {
    console.log('\n(No redirect link returned in meta.authorization.redirect)');
  }

  await ask('Press Enter after completing 3DS verification in your browser to poll transaction verification: ');

  // 5. Verify the renewal transaction via GET /v3/transactions/:id/verify (poll up to 60s)
  console.log('\n--- Step 5: Verify Renewal Transaction (Polling up to 60s) ---');
  const verifyTarget = renewalTransactionId || renewalTxRef;
  console.log(`Querying verification for renewal: ${verifyTarget}...`);

  let renewalVerify: VerifyResponse | undefined;
  const maxAttempts = 12; // 12 * 5s = 60s
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    renewalVerify = await verifyTransaction(secretKey, verifyTarget);
    if (renewalVerify.status === 'success' && renewalVerify.data) {
      console.log(`  [Poll ${attempt}/${maxAttempts} (${attempt * 5}s)] Status: "${renewalVerify.data.status}"`);
      if (renewalVerify.data.status !== 'pending') {
        break;
      }
    } else {
      console.log(`  [Poll ${attempt}/${maxAttempts} (${attempt * 5}s)] Lookup message: ${renewalVerify?.message}`);
    }
  }

  if (renewalVerify?.status === 'success' && renewalVerify.data) {
    const rtx = renewalVerify.data;
    console.log('\nFinal Renewal Verification Diagnostic Fields:');
    console.log(`  status:                  ${rtx.status}`);
    console.log(`  processor_response:      ${rtx.processor_response ?? 'undefined'}`);
    console.log(`  charge_response_code:    ${rtx.charge_response_code ?? 'undefined'}`);
    console.log(`  charge_response_message: ${rtx.charge_response_message ?? 'undefined'}`);
    console.log(`  auth_model:              ${rtx.auth_model ?? 'undefined'}`);
    console.log(`  created_at:              ${rtx.created_at ?? 'undefined'}`);
    console.log(`  amount:                  ${rtx.amount}`);
    console.log(`  currency:                ${rtx.currency}`);

    if (rtx.status === 'successful') {
      console.log('\n✔ TOKENIZED RENEWAL VERIFIED SUCCESSFUL');
    } else {
      console.log(`\n⚠ Tokenized renewal status is "${rtx.status}", not "successful".`);
    }
  } else {
    console.log(`\n✖ Renewal verification lookup failed: ${renewalVerify?.message}`);
  }

  console.log('\n====================================================');
  console.log('SPIKE S1 RUN COMPLETED');
  console.log('====================================================');
}

runCheckoutAndRenewalSpike().catch((err) => {
  console.error('Error executing spike:', err.message);
  process.exit(1);
});
