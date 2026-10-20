import crypto from 'node:crypto';

export const config = {
  api: {
    bodyParser: false,
  },
};

/**
 * Timing-safe secret hash comparison matching Rota server logic.
 */
function verifySecretHash(received, expected) {
  if (!received || !expected) {
    return false;
  }
  const r = String(received).trim();
  const e = String(expected).trim();
  if (!r || !e) {
    return false;
  }
  const hashReceived = crypto.createHash('sha256').update(r).digest();
  const hashExpected = crypto.createHash('sha256').update(e).digest();
  return crypto.timingSafeEqual(hashReceived, hashExpected);
}

/**
 * Reads the incoming HTTP request stream as a raw Buffer.
 */
async function getRawBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const rawBuffer = await getRawBody(req);
    const signatureHeader = req.headers['verif-hash'];
    const expectedSecretHash = process.env.FLUTTERWAVE_WEBHOOK_SECRET_HASH;

    const isValid = verifySecretHash(signatureHeader, expectedSecretHash);

    if (!isValid) {
      console.warn('[SPIKE WEBHOOK] Signature verification failed or missing verif-hash header.');
      return res.status(401).json({ error: 'Invalid webhook signature' });
    }

    // Parse body strictly to log non-secret identifiers (event type and transaction ID only)
    try {
      const rawString = rawBuffer.toString('utf8');
      const parsed = rawString ? JSON.parse(rawString) : {};
      const eventType = parsed?.event || parsed?.['event.type'] || 'unknown';
      const txId = parsed?.data?.id || parsed?.data?.tx_ref || 'unknown';
      console.log(`[SPIKE WEBHOOK] SUCCESS: event=${eventType}, transaction_id=${txId}`);
    } catch {
      console.log('[SPIKE WEBHOOK] SUCCESS: signature verified, payload not JSON');
    }

    return res.status(200).json({ signatureValid: true });
  } catch (error) {
    console.error('[SPIKE WEBHOOK] Internal error:', error?.message);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
