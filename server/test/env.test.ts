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
});
