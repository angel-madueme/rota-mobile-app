import { describe, it, expect } from 'vitest';
import { verifyWebhookSignature } from '../src/lib/flutterwave/verify-signature.js';

describe('Flutterwave Webhook Signature Verification (verif-hash)', () => {
  const secretHash = 'flw_test_secret_hash_2026_xyz';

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

  it('handles surrounding whitespace gracefully', () => {
    expect(verifyWebhookSignature(`  ${secretHash}  \n`, secretHash)).toBe(true);
  });
});
