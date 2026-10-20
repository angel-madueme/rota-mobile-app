import crypto from 'node:crypto';

/**
 * Verifies incoming Flutterwave v3 webhook using the secret hash mechanism.
 * Flutterwave sends the secret hash configured in the dashboard in the 'verif-hash' header.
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

/**
 * Optional / secondary: Verifies HMAC-SHA256 signature over raw request body
 * if provided in 'flutterwave-signature' header.
 * 
 * @param rawBody The unmodified raw buffer or UTF-8 string of the incoming request body
 * @param signatureHeader The signature header provided by the webhook sender
 * @param secretKey The secret key used to compute the HMAC
 */
export function verifyHmacSignature(
  rawBody: string | Buffer,
  signatureHeader: string | undefined | null,
  secretKey: string | undefined | null,
): boolean {
  if (!signatureHeader || !secretKey) {
    return false;
  }

  const trimmedSignature = signatureHeader.trim();
  if (trimmedSignature.length === 0) {
    return false;
  }

  const computedHex = crypto
    .createHmac('sha256', secretKey)
    .update(rawBody)
    .digest('hex');

  const bufComputed = crypto.createHash('sha256').update(computedHex).digest();
  const bufReceived = crypto.createHash('sha256').update(trimmedSignature).digest();

  return crypto.timingSafeEqual(bufComputed, bufReceived);
}
