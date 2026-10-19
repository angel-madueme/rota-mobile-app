import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { nanoid } from 'nanoid';
import { getRedis, connectAndPing, disconnectRedis } from '../src/lib/redis.js';
import { envSchema, config } from '../src/config/env.js';

function getRedisHostPort(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname || 'localhost';
    const port = parsed.port || '6379';
    return `${host}:${port}`;
  } catch {
    return 'localhost:6379';
  }
}

describe('Redis Client Integration Tests (Real Redis in WSL2)', () => {
  const redis = getRedis();
  const createdKeys: string[] = [];

  function makeKey(prefix: string): string {
    const key = `test:${prefix}:${nanoid(8)}`;
    createdKeys.push(key);
    return key;
  }

  beforeAll(async () => {
    try {
      await connectAndPing(redis);
    } catch (err: unknown) {
      const target = getRedisHostPort(config.REDIS_URL);
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Redis is not reachable at ${target}. In Ubuntu run: sudo service redis-server start. Original error: ${msg}`
      );
    }
  });

  afterAll(async () => {
    try {
      if (createdKeys.length > 0) {
        await redis.del(...createdKeys);
      }
    } catch {
      // Best-effort cleanup
    }
    await disconnectRedis(redis);
  });

  it('PING returns PONG', async () => {
    const pong = await redis.ping();
    expect(pong).toBe('PONG');
  });

  it('SET with TTL, GET and DEL work', async () => {
    const key = makeKey('crud');
    const value = `val_${nanoid(8)}`;

    // SET with 10s TTL
    const setResult = await redis.set(key, value, 'EX', 10);
    expect(setResult).toBe('OK');

    // GET
    const retrieved = await redis.get(key);
    expect(retrieved).toBe(value);

    // TTL check
    const ttl = await redis.ttl(key);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(10);

    // DEL
    const delResult = await redis.del(key);
    expect(delResult).toBe(1);

    // Verify key removed
    const exists = await redis.exists(key);
    expect(exists).toBe(0);
  });

  it('the TTL expires (use a 1 second TTL)', async () => {
    const key = makeKey('ttl_expiry');
    const value = 'transient_payload';

    await redis.set(key, value, 'EX', 1);

    const immediateVal = await redis.get(key);
    expect(immediateVal).toBe(value);

    // Wait 1.1s for 1s TTL expiration
    await new Promise((resolve) => setTimeout(resolve, 1100));

    const expiredVal = await redis.get(key);
    expect(expiredVal).toBeNull();
  });

  it('a missing or invalid REDIS_URL fails env validation', () => {
    // 1. Missing REDIS_URL
    const missingResult = envSchema.safeParse({});
    expect(missingResult.success).toBe(false);
    if (!missingResult.success) {
      const err = missingResult.error.errors.find((e) => e.path.includes('REDIS_URL'));
      expect(err).toBeDefined();
    }

    // 2. Empty REDIS_URL
    const emptyResult = envSchema.safeParse({ REDIS_URL: '' });
    expect(emptyResult.success).toBe(false);

    // 3. Invalid scheme (http instead of redis:// or rediss://)
    const invalidSchemeResult = envSchema.safeParse({ REDIS_URL: 'http://localhost:6379' });
    expect(invalidSchemeResult.success).toBe(false);
    if (!invalidSchemeResult.success) {
      const err = invalidSchemeResult.error.errors.find((e) => e.path.includes('REDIS_URL'));
      expect(err?.message).toContain('REDIS_URL must start with redis:// or rediss://');
    }

    // 4. Valid redis:// scheme
    const validRedisResult = envSchema.safeParse({ REDIS_URL: 'redis://localhost:6379' });
    expect(validRedisResult.success).toBe(true);

    // 5. Valid rediss:// scheme (with credentials for hosted deployments)
    const validRedissResult = envSchema.safeParse({
      REDIS_URL: 'rediss://default:supersecretpassword@redis.render.com:6380',
    });
    expect(validRedissResult.success).toBe(true);
  });
});
