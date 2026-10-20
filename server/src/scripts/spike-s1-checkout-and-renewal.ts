import readline from 'node:readline';
import { nanoid } from 'nanoid';
import { config } from '../config/env.js';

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
    charge_response_code?: string;
    charge_response_message?: string;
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

async function runCheckoutAndRenewalSpike() {
  console.log('====================================================');
  console.log('SPIKE S1: Flutterwave USD Checkout & Tokenized Renewal');
  console.log('====================================================\n');

  const secretKey = config.FLUTTERWAVE_SECRET_KEY;
  if (!secretKey || !secretKey.startsWith('FLWSECK_TEST-')) {
    throw new Error(
      'Refusing to run: FLUTTERWAVE_SECRET_KEY is missing or not a test mode key (must start with FLWSECK_TEST-)'
    );
  }

  // 1. Create USD Payment (Starter plan: 2000 cents -> $20.00 USD)
  const amountCents = 2000;
  const amountDollars = (amountCents / 100).toFixed(2);
  const txRef = `spike_s1_${amountCents}c_${nanoid(8)}`;
  const customerEmail = 'angel_spike@example.com';

  console.log('--- Step 1: Initialize USD Hosted Checkout ---');
  console.log(`Amount: ${amountCents} cents -> $${amountDollars} USD`);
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
        description: 'Starter plan initial checkout ($20.00)',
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
  console.log('(For test card details, use valid test card numbers from Flutterwave dashboard / test docs).');

  const answer = await ask('\nPress Enter after you have completed payment (or paste transaction_id if redirected): ');

  // 3. Verify Transaction
  console.log('\n--- Step 3: Verify Transaction via Flutterwave API ---');
  let verifyUrl = `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(txRef)}`;
  if (answer && /^\d+$/.test(answer)) {
    verifyUrl = `https://api.flutterwave.com/v3/transactions/${answer}/verify`;
    console.log(`Verifying by transaction ID: ${answer}`);
  } else {
    console.log(`Verifying by reference: ${txRef}`);
  }

  const verifyRes = await fetch(verifyUrl, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/json',
    },
  });

  const verifyData = (await verifyRes.json()) as VerifyResponse;
  if (!verifyRes.ok || verifyData.status !== 'success' || !verifyData.data) {
    console.error(`Verification API response (${verifyRes.status}): ${verifyData.message}`);
    console.log('Note: If payment was not completed yet, transaction verification will return not found/failed.');
    return;
  }

  const tx = verifyData.data;
  console.log('Verification Result:');
  console.log(`  Transaction ID: ${tx.id}`);
  console.log(`  Reference:      ${tx.tx_ref}`);
  console.log(`  Amount:         $${tx.amount} ${tx.currency}`);
  console.log(`  Status:         ${tx.status}`);

  const cardToken = tx.card?.token || tx.card?.life_time_token;
  console.log(`  Card Token:     ${maskToken(cardToken)}`);

  if (!cardToken) {
    console.warn('\n⚠ No reusable card token was returned in the transaction object.');
    console.log('Recurring tokenized renewals cannot be attempted without a token.');
    return;
  }

  console.log('\n✔ Reusable card token obtained successfully.');

  // 4. Attempt Tokenized Renewal Charge
  console.log('\n--- Step 4: Attempt Tokenized Renewal Charge ---');
  const renewalCents = 2000;
  const renewalDollars = (renewalCents / 100).toFixed(2);
  const renewalTxRef = `spike_renewal_${renewalCents}c_${nanoid(8)}`;

  console.log(`Attempting recurring charge of ${renewalCents} cents ($${renewalDollars} USD)...`);
  console.log(`Renewal tx_ref: ${renewalTxRef}`);

  const renewalRes = await fetch('https://api.flutterwave.com/v3/tokenized-charges', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      token: cardToken,
      currency: 'USD',
      country: 'US',
      amount: Number(renewalDollars),
      email: tx.customer?.email || customerEmail,
      tx_ref: renewalTxRef,
    }),
  });

  const renewalData = (await renewalRes.json()) as TokenChargeResponse;
  console.log(`\nTokenized Charge HTTP Status: ${renewalRes.status}`);
  console.log(`Response Status:  ${renewalData.status}`);
  console.log(`Response Message: "${renewalData.message}"`);

  if (renewalData.data) {
    console.log(`Renewal TX ID:    ${renewalData.data.id}`);
    console.log(`Renewal Status:   ${renewalData.data.status}`);
    console.log(`Response Code:    ${renewalData.data.charge_response_code}`);
    console.log(`Response Text:    ${renewalData.data.charge_response_message}`);
  }

  console.log('\n====================================================');
  console.log('SPIKE S1 RUN COMPLETED');
  console.log('====================================================');
}

runCheckoutAndRenewalSpike().catch((err) => {
  console.error('Error executing spike:', err.message);
  process.exit(1);
});
