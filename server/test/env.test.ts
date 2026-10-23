import { describe, it, expect } from 'vitest';
import { envSchema } from '../src/config/env.js';

describe('Server Environment Schema (envSchema)', () => {
  const minimalValidEnv = {
    PORT: '3000',
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/rota_global',
    SHARD_0_URL: 'postgresql://postgres:postgres@localhost:5432/rota_shard_0',
    SHARD_1_URL: 'postgresql://postgres:postgres@localhost:5432/rota_shard_1',
    SHARD_COUNT: '2',
    REDIS_URL: 'redis://localhost:6379',
  };

  it('parses successfully when all Flutterwave variables are absent', () => {
    const envWithoutFlutterwave = { ...minimalValidEnv };
    delete (envWithoutFlutterwave as Record<string, unknown>).FLUTTERWAVE_PUBLIC_KEY;
    delete (envWithoutFlutterwave as Record<string, unknown>).FLUTTERWAVE_SECRET_KEY;
    delete (envWithoutFlutterwave as Record<string, unknown>).FLUTTERWAVE_WEBHOOK_SECRET_HASH;
    delete (envWithoutFlutterwave as Record<string, unknown>).FLUTTERWAVE_MERCHANT_COUNTRY;

    const parsed = envSchema.safeParse(envWithoutFlutterwave);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.FLUTTERWAVE_PUBLIC_KEY).toBeUndefined();
      expect(parsed.data.FLUTTERWAVE_SECRET_KEY).toBeUndefined();
      expect(parsed.data.FLUTTERWAVE_WEBHOOK_SECRET_HASH).toBeUndefined();
      expect(parsed.data.FLUTTERWAVE_MERCHANT_COUNTRY).toBeUndefined();
    }
  });

  it('parses successfully when Flutterwave variables are present', () => {
    const envWithFlutterwave = {
      ...minimalValidEnv,
      FLUTTERWAVE_PUBLIC_KEY: 'FLWPUBK_TEST-fake0123456789-X',
      FLUTTERWAVE_SECRET_KEY: 'FLWSECK_TEST-fake0123456789-X',
      FLUTTERWAVE_WEBHOOK_SECRET_HASH: 'my_secret_hash_value',
      FLUTTERWAVE_MERCHANT_COUNTRY: 'NG',
    };

    const parsed = envSchema.safeParse(envWithFlutterwave);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.FLUTTERWAVE_PUBLIC_KEY).toBe('FLWPUBK_TEST-fake0123456789-X');
      expect(parsed.data.FLUTTERWAVE_SECRET_KEY).toBe('FLWSECK_TEST-fake0123456789-X');
      expect(parsed.data.FLUTTERWAVE_WEBHOOK_SECRET_HASH).toBe('my_secret_hash_value');
      expect(parsed.data.FLUTTERWAVE_MERCHANT_COUNTRY).toBe('NG');
    }
  });

  describe('JWT_ACCESS_SECRET Production Safety', () => {
    it('allows default placeholder in development mode', () => {
      const devEnv = { ...minimalValidEnv, NODE_ENV: 'development' };
      delete (devEnv as Record<string, unknown>).JWT_ACCESS_SECRET;

      const parsed = envSchema.safeParse(devEnv);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.JWT_ACCESS_SECRET).toBe('dev-jwt-access-secret-minimum-32-characters-placeholder');
      }
    });

    it('allows default placeholder in test mode', () => {
      const testEnv = { ...minimalValidEnv, NODE_ENV: 'test' };
      delete (testEnv as Record<string, unknown>).JWT_ACCESS_SECRET;

      const parsed = envSchema.safeParse(testEnv);
      expect(parsed.success).toBe(true);
    });

    it('rejects default placeholder in production mode', () => {
      const prodEnv = { ...minimalValidEnv, NODE_ENV: 'production' };
      // Omitted JWT_ACCESS_SECRET resolves to placeholder default
      delete (prodEnv as Record<string, unknown>).JWT_ACCESS_SECRET;

      const parsed = envSchema.safeParse(prodEnv);
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        const err = parsed.error.issues.find((i) => i.path.includes('JWT_ACCESS_SECRET'));
        expect(err).toBeDefined();
        expect(err?.message).toMatch(/cannot equal the development placeholder in production/i);
      }
    });

    it('rejects explicit placeholder in production mode', () => {
      const prodEnv = {
        ...minimalValidEnv,
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: 'dev-jwt-access-secret-minimum-32-characters-placeholder',
      };

      const parsed = envSchema.safeParse(prodEnv);
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        const err = parsed.error.issues.find((i) => i.path.includes('JWT_ACCESS_SECRET'));
        expect(err?.message).toMatch(/cannot equal the development placeholder in production/i);
      }
    });

    it('rejects secret shorter than 32 characters in production mode', () => {
      const shortSecret = 'short-secret-under-32-chars';
      const prodEnv = {
        ...minimalValidEnv,
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: shortSecret,
      };

      const parsed = envSchema.safeParse(prodEnv);
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        const err = parsed.error.issues.find((i) => i.path.includes('JWT_ACCESS_SECRET'));
        expect(err?.message).toMatch(/must be at least 32 characters in production/i);
        // Strict privacy check: ensure the value itself is NOT leaked in the error message
        expect(err?.message).not.toContain(shortSecret);
      }
    });

    it('rejects empty secret in production mode', () => {
      const prodEnv = {
        ...minimalValidEnv,
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: '   ',
      };

      const parsed = envSchema.safeParse(prodEnv);
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        const err = parsed.error.issues.find((i) => i.path.includes('JWT_ACCESS_SECRET'));
        expect(err?.message).toMatch(/required in production and cannot be empty/i);
      }
    });

    it('accepts valid 32+ character secret in production mode', () => {
      const validProdSecret = 'a-secure-production-jwt-access-secret-at-least-32-chars';
      const prodEnv = {
        ...minimalValidEnv,
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: validProdSecret,
      };

      const parsed = envSchema.safeParse(prodEnv);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.JWT_ACCESS_SECRET).toBe(validProdSecret);
      }
    });
  });
});
