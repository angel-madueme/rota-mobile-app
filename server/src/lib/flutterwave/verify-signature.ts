import crypto from 'node:crypto';

/**
 * Verifies incoming Flutterwave v3 webhook using the secret hash mechanism.
 * Flutterwave sends the secret hash configured in the dashboard in the 'verif-hash' header.
 *
 * NOTE: The 'verif-hash' header proves that the sender possesses the configured
 * secret string, but it DOES NOT prove payload/body integrity (no cryptographic digest
 * of the body is signed). Therefore, Rota's webhook handler must never alter billing state
 * based purely on webhook body contents, and must re-verify each transaction directly
 * via Flutterwave's GET /v3/transactions/:id/verify API.
 *
 * Uses SHA-256 digest before timingSafeEqual to ensure constant-time comparison
 * and avoid length-mismatch exceptions.
 *
 * @param receivedHeader The 'verif-hash' header value from the incoming HTTP request
 * @param expectedSecretHash The configured FLUTTERWAVE_WEBHOOK_SECRET_HASH
 * @returns boolean indicating whether the secret hash matches
 */
export function verifyWebhookSignature(
  receivedHeader: string | undefined | null,
  expectedSecretHash: string | undefined | null,
): boolean {
  if (!receivedHeader || !expectedSecretHash) {
    return false;
  }

  const trimmedReceived = receivedHeader.trim();
  const trimmedExpected = expectedSecretHash.trim();

  if (trimmedReceived.length === 0 || trimmedExpected.length === 0) {
    return false;
  }

  // Hash both inputs to fixed 32-byte buffers to prevent length leakage and avoid timingSafeEqual throwing
  const hashReceived = crypto.createHash('sha256').update(trimmedReceived).digest();
  const hashExpected = crypto.createHash('sha256').update(trimmedExpected).digest();

  return crypto.timingSafeEqual(hashReceived, hashExpected);
}
