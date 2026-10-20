import { nanoid } from 'nanoid';
import { config } from '../config/env.js';

interface FlutterwavePaymentResponse {
  status: string;
  message: string;
  data?: {
    link: string;
  };
}

async function probeAmount(cents: number, secretKey: string) {
  // Conversion at boundary: cents integer converted to decimal USD
  const dollars = (cents / 100).toFixed(2);
  const txRef = `spike_min_${cents}c_${nanoid(6)}`;

  console.log(`\nTesting amount: ${cents} cents -> $${dollars} USD (tx_ref: ${txRef})`);

  try {
    const res = await fetch('https://api.flutterwave.com/v3/payments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        tx_ref: txRef,
        amount: Number(dollars),
        currency: 'USD',
        redirect_url: 'https://example.com/payment-complete',
        customer: {
          email: 'spike_test_user@example.com',
          name: 'Spike Test User',
        },
        customizations: {
          title: 'Rota Subscription Spike',
          description: `Minimum charge probe for ${cents} cents`,
        },
      }),
    });

    const body = (await res.json()) as FlutterwavePaymentResponse;
    const isSuccess = res.ok && body.status === 'success';

    if (isSuccess) {
      console.log(`  ✔ Status: ${res.status} OK | Message: "${body.message}" | Hosted link generated.`);
      return { cents, dollars, allowed: true, status: res.status, message: body.message };
    } else {
      console.log(`  ✖ Status: ${res.status} REJECTED | Message: "${body.message}"`);
      return { cents, dollars, allowed: false, status: res.status, message: body.message };
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.log(`  ✖ Network/Fetch error: ${msg}`);
    return { cents, dollars, allowed: false, status: 0, message: msg };
  }
}

async function runMinChargeSpike() {
  console.log('====================================================');
  console.log('SPIKE S1: Flutterwave Minimum USD Charge Probe');
  console.log('====================================================');

  const secretKey = config.FLUTTERWAVE_SECRET_KEY;
  if (!secretKey || !secretKey.startsWith('FLWSECK_TEST-')) {
    throw new Error(
      'Refusing to run: FLUTTERWAVE_SECRET_KEY is missing or not a test mode key (must start with FLWSECK_TEST-)'
    );
  }

  // Test candidate amounts: 1c, 10c, 50c, 99c, 100c ($1.00), 200c ($2.00)
  const candidateAmountsInCents = [1, 10, 50, 99, 100, 200];
  const results = [];

  for (const cents of candidateAmountsInCents) {
    const result = await probeAmount(cents, secretKey);
    results.push(result);
  }

  console.log('\n====================================================');
  console.log('MINIMUM CHARGE PROBE SUMMARY');
  console.log('====================================================');
  console.table(
    results.map((r) => ({
      'Amount (cents)': r.cents,
      'Amount (USD)': `$${r.dollars}`,
      Allowed: r.allowed ? 'YES' : 'NO',
      'HTTP Status': r.status,
      Message: r.message,
    }))
  );

  const lowestAllowed = results.find((r) => r.allowed);
  if (lowestAllowed) {
    console.log(
      `\nLowest tested USD charge accepted by Flutterwave: ${lowestAllowed.cents} cents ($${lowestAllowed.dollars} USD)`
    );
  } else {
    console.log('\nNo tested amount was accepted.');
  }
}

runMinChargeSpike().catch((err) => {
  console.error('Spike failed:', err.message);
  process.exit(1);
});
