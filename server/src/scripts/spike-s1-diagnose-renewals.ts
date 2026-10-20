import { config } from '../config/env.js';
import { assertTestSecretKey } from '../lib/flutterwave/test-key-guard.js';

interface VerifyData {
  id: number;
  tx_ref?: string;
  status: string;
  processor_response?: string;
  charge_response_code?: string;
  charge_response_message?: string;
  auth_model?: string;
  created_at?: string;
  amount: number;
  currency: string;
}

interface VerifyResponse {
  status: string;
  message: string;
  data?: VerifyData;
}

async function fetchTx(secretKey: string, id: number): Promise<VerifyData | null> {
  const res = await fetch(`https://api.flutterwave.com/v3/transactions/${id}/verify`, {
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/json',
    },
  });

  const json = (await res.json()) as VerifyResponse;
  return json.data || null;
}

async function run() {
  const secretKey = config.FLUTTERWAVE_SECRET_KEY;
  assertTestSecretKey(secretKey);

  const ids = [10564062, 10564111, 10564169, 10564167];
  console.log('--- Diagnosing Transactions ---');

  for (const id of ids) {
    const data = await fetchTx(secretKey, id);
    if (!data) {
      console.log(`Transaction ${id}: Not found or error`);
      continue;
    }

    console.log(`\nTransaction ${id}:`);
    console.log(`  tx_ref:                  ${data.tx_ref ?? 'undefined'}`);
    console.log(`  status:                  ${data.status}`);
    console.log(`  processor_response:      ${data.processor_response ?? 'undefined'}`);
    console.log(`  charge_response_code:    ${data.charge_response_code ?? 'undefined'}`);
    console.log(`  charge_response_message: ${data.charge_response_message ?? 'undefined'}`);
    console.log(`  auth_model:              ${data.auth_model ?? 'undefined'}`);
    console.log(`  created_at:              ${data.created_at ?? 'undefined'}`);
    console.log(`  amount:                  ${data.amount}`);
    console.log(`  currency:                ${data.currency}`);
  }
}

run().catch((err) => {
  console.error('Diagnosis failed:', err.message);
  process.exit(1);
});
