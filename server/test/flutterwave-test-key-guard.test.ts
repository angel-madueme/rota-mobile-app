import { describe, it, expect } from 'vitest';
import {
  assertTestSecretKey,
  isTestSecretKey,
} from '../src/lib/flutterwave/test-key-guard.js';

describe('Flutterwave Test-Key Guard', () => {
  const validTestKey = 'FLWSECK_TEST-samplefakekey12345678-X';
  const liveKey = 'FLWSECK-samplelivekey12345678-X';

  describe('isTestSecretKey', () => {
    it('returns true for secret keys starting with FLWSECK_TEST-', () => {
      expect(isTestSecretKey(validTestKey)).toBe(true);
    });

    it('returns false for production/live keys', () => {
      expect(isTestSecretKey(liveKey)).toBe(false);
    });

    it('returns false for arbitrary strings, undefined, null, or empty string', () => {
      expect(isTestSecretKey('random_string')).toBe(false);
      expect(isTestSecretKey(undefined)).toBe(false);
      expect(isTestSecretKey(null)).toBe(false);
      expect(isTestSecretKey('')).toBe(false);
    });
  });

  describe('assertTestSecretKey', () => {
    it('does not throw when provided a valid test mode key', () => {
      expect(() => assertTestSecretKey(validTestKey)).not.toThrow();
    });

    it('throws when provided a live production key', () => {
      expect(() => assertTestSecretKey(liveKey)).toThrow(
        /Refusing to run: FLUTTERWAVE_SECRET_KEY is missing or not a test mode key/
      );
    });

    it('throws when key is undefined, null, or empty string', () => {
      expect(() => assertTestSecretKey(undefined)).toThrow(/Refusing to run/);
      expect(() => assertTestSecretKey(null)).toThrow(/Refusing to run/);
      expect(() => assertTestSecretKey('')).toThrow(/Refusing to run/);
    });
  });
});
