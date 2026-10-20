import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import {
  verifyWebhookSignature,
  verifyHmacSignature,
} from '../src/lib/flutterwave/verify-signature.js';

describe('Flutterwave Webhook Signature Verification', () => {
  const secretHash = 'flw_test_secret_hash_2026_xyz';
  const secretKey = 'FLWSECK_TEST-fake0123456789abcdef-X';

  describe('verifyWebhookSignature (verif-hash header check)', () => {
    it('returns true when received header matches expected secret hash', () => {
      const isValid = verifyWebhookSignature(secretHash, secretHash);
      expect(isValid).toBe(true);
    });

    it('returns false when secret hash does not match', () => {
      const isValid = verifyWebhookSignature('wrong_secret_hash', secretHash);
      expect(isValid).toBe(false);
    });

    it('returns false when received header is missing (undefined or null)', () => {
      expect(verifyWebhookSignature(undefined, secretHash)).toBe(false);
      expect(verifyWebhookSignature(null, secretHash)).toBe(false);
      expect(verifyWebhookSignature('', secretHash)).toBe(false);
    });

    it('returns false when expected secret hash is missing or empty', () => {
      expect(verifyWebhookSignature(secretHash, undefined)).toBe(false);
      expect(verifyWebhookSignature(secretHash, null)).toBe(false);
      expect(verifyWebhookSignature(secretHash, '')).toBe(false);
    });
  });

  describe('verifyHmacSignature (HMAC-SHA256 raw body check)', () => {
    const rawPayload = JSON.stringify({
      event: 'charge.completed',
      data: {
        id: 123456,
        tx_ref: 'tx_ref_spike_100',
        amount: 20,
        currency: 'USD',
        status: 'successful',
      },
    });

    const validSignature = crypto
      .createHmac('sha256', secretKey)
      .update(rawPayload)
      .digest('hex');

    it('returns true when HMAC signature matches the raw body', () => {
      const isValid = verifyHmacSignature(rawPayload, validSignature, secretKey);
      expect(isValid).toBe(true);
    });

    it('returns false when secret key is wrong', () => {
      const wrongKey = 'FLWSECK_TEST-wrongkey-X';
      const isValid = verifyHmacSignature(rawPayload, validSignature, wrongKey);
      expect(isValid).toBe(false);
    });

    it('returns false when signature header is missing or empty', () => {
      expect(verifyHmacSignature(rawPayload, undefined, secretKey)).toBe(false);
      expect(verifyHmacSignature(rawPayload, null, secretKey)).toBe(false);
      expect(verifyHmacSignature(rawPayload, '', secretKey)).toBe(false);
    });

    it('returns false when raw body is tampered with', () => {
      const tamperedPayload = rawPayload.replace('123456', '999999');
      const isValid = verifyHmacSignature(tamperedPayload, validSignature, secretKey);
      expect(isValid).toBe(false);
    });

    it('returns false when payload has differing whitespace', () => {
      const reFormattedPayload = JSON.stringify(JSON.parse(rawPayload), null, 2);
      const isValid = verifyHmacSignature(reFormattedPayload, validSignature, secretKey);
      expect(isValid).toBe(false);
    });
  });
});
