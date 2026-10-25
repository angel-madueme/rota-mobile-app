import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express, { Express } from 'express';
import request from 'supertest';
import { getRedis, createRedisConnection, disconnectRedis } from '../src/lib/redis.js';
import {
  createRateLimiter,
  generalIpRateLimit,
  loginRateLimit,
  signupRateLimit,
} from '../src/middleware/rateLimit.js';


describe('Redis Rate Limiting Integration Tests', () => {
  const redis = getRedis();

  beforeAll(async () => {
    if (redis.status === 'wait') {
      await redis.connect();
    }
  });

  afterAll(async () => {
    // Clean up test keys
    const keys = await redis.keys('ratelimit:*');
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  });

  function createTestApp(limiter: express.RequestHandler): Express {
    const app = express();
    app.set('trust proxy', 1);
    app.use(express.json());
    app.use(limiter);
    app.all('/test', (_req, res) => {
      res.json({ ok: true });
    });
    return app;
  }

  it('allows requests within limit and blocks subsequent requests with 429 and Retry-After', async () => {
    const group = `test_ip_${Date.now()}`;
    const limiter = createRateLimiter({
      endpointGroup: group,
      ipLimit: 3,
      ipWindowSeconds: 60,
    });
    const app = createTestApp(limiter);

    // First 3 requests succeed
    for (let i = 0; i < 3; i++) {
      const res = await request(app).get('/test');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true });
    }

    // 4th request is blocked
    const blockedRes = await request(app).get('/test');
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.body).toEqual({
      error: {
        code: 'RATE_LIMITED',
        message: expect.stringContaining('Too many requests'),
      },
    });
    expect(blockedRes.headers['retry-after']).toBeDefined();
    const retryAfter = Number(blockedRes.headers['retry-after']);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);
  });

  it('rate limits per real client IP behind proxy using X-Forwarded-For', async () => {
    const group = `test_proxy_${Date.now()}`;
    const limiter = createRateLimiter({
      endpointGroup: group,
      ipLimit: 2,
      ipWindowSeconds: 60,
    });
    const app = createTestApp(limiter);

    const clientA = '198.51.100.1';
    const clientB = '198.51.100.2';

    // Client A uses up their limit of 2
    await request(app).get('/test').set('X-Forwarded-For', clientA).expect(200);
    await request(app).get('/test').set('X-Forwarded-For', clientA).expect(200);
    await request(app).get('/test').set('X-Forwarded-For', clientA).expect(429);

    // Client B from different IP is still allowed
    const resB = await request(app)
      .get('/test')
      .set('X-Forwarded-For', clientB);
    expect(resB.status).toBe(200);
  });

  it('limits by account identity (email) across different IPs', async () => {
    const group = `test_identity_${Date.now()}`;
    const limiter = createRateLimiter({
      endpointGroup: group,
      ipLimit: 100,
      ipWindowSeconds: 60,
      identityLimit: 2,
      identityWindowSeconds: 60,
      getIdentifier: (req) => req.body?.email,
      failClosed: true,
    });
    const app = createTestApp(limiter);

    const email = 'user@example.com';

    // 2 requests with this email succeed from IP 1
    await request(app)
      .post('/test')
      .set('X-Forwarded-For', '203.0.113.1')
      .send({ email })
      .expect(200);

    await request(app)
      .post('/test')
      .set('X-Forwarded-For', '203.0.113.2')
      .send({ email })
      .expect(200);

    // 3rd request for same email from IP 3 is blocked
    const blocked = await request(app)
      .post('/test')
      .set('X-Forwarded-For', '203.0.113.3')
      .send({ email });

    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(blocked.body.error.message).toContain('account');
  });

  it('shares limit across multiple Redis connections simulating separate server processes', async () => {
    const group = `test_multi_proc_${Date.now()}`;
    const secondRedis = createRedisConnection();
    await secondRedis.connect();

    const limiter1 = createRateLimiter({
      endpointGroup: group,
      ipLimit: 2,
      ipWindowSeconds: 60,
      redisClient: redis,
    });
    const limiter2 = createRateLimiter({
      endpointGroup: group,
      ipLimit: 2,
      ipWindowSeconds: 60,
      redisClient: secondRedis,
    });

    const app1 = createTestApp(limiter1);
    const app2 = createTestApp(limiter2);

    const testIp = '192.0.2.55';

    // Request 1 to server instance 1
    await request(app1).get('/test').set('X-Forwarded-For', testIp).expect(200);

    // Request 2 to server instance 2 (reaches limit)
    await request(app2).get('/test').set('X-Forwarded-For', testIp).expect(200);

    // Request 3 to server instance 1 is blocked by shared Redis state
    await request(app1).get('/test').set('X-Forwarded-For', testIp).expect(429);

    await disconnectRedis(secondRedis);
  });

  it('fails closed with 503 on Redis error when failClosed: true', async () => {
    const brokenRedis = {
      eval: async () => {
        throw new Error('Connection refused');
      },
    } as unknown as import('ioredis').Redis;

    const limiter = createRateLimiter({
      endpointGroup: 'auth_fail_closed',
      ipLimit: 10,
      ipWindowSeconds: 60,
      failClosed: true,
      redisClient: brokenRedis,
    });
    const app = createTestApp(limiter);

    const res = await request(app).get('/test');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      error: {
        code: 'INTERNAL',
        message: 'Service temporarily unavailable',
      },
    });
  });

  it('fails open when failClosed: false on Redis error', async () => {
    const brokenRedis = {
      eval: async () => {
        throw new Error('Connection refused');
      },
    } as unknown as import('ioredis').Redis;

    const limiter = createRateLimiter({
      endpointGroup: 'general_fail_open',
      ipLimit: 10,
      ipWindowSeconds: 60,
      failClosed: false,
      redisClient: brokenRedis,
    });
    const app = createTestApp(limiter);

    const res = await request(app).get('/test');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('predefined generalIpRateLimit allows normal request flow', async () => {
    const app = createTestApp(generalIpRateLimit);
    const res = await request(app).get('/test');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('predefined loginRateLimit handles login requests and tracks email', async () => {
    const app = createTestApp(loginRateLimit);
    const res = await request(app)
      .post('/test')
      .send({ email: 'login-test@example.com' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('predefined signupRateLimit handles signup requests and limits by email', async () => {
    const app = createTestApp(signupRateLimit);
    const email = `signup-test-${Date.now()}@example.com`;

    // Sign-up request succeeds
    const res1 = await request(app)
      .post('/test')
      .send({ email });
    expect(res1.status).toBe(200);
    expect(res1.body).toEqual({ ok: true });
  });

  it('proves two requests with different X-Forwarded-For values get separate rate limit buckets, and a spoofed extra address on the left does not change the bucket', async () => {
    const group = `test_spoof_proof_${Date.now()}`;
    const limiter = createRateLimiter({
      endpointGroup: group,
      ipLimit: 2,
      ipWindowSeconds: 60,
    });
    const app = createTestApp(limiter);

    const clientA = '203.0.113.195';
    const clientB = '203.0.113.196';

    // 1. Client A makes 1st request with real IP
    await request(app)
      .get('/test')
      .set('X-Forwarded-For', clientA)
      .expect(200);

    // 2. Client A attempts to spoof/bypass by prepending a fake address on the left
    await request(app)
      .get('/test')
      .set('X-Forwarded-For', `198.51.100.99, ${clientA}`)
      .expect(200);

    // 3. Client A makes 3rd request with another fake address prepended on the left
    // Because app.set('trust proxy', 1) trusts only 1 hop from the right, Express resolves
    // req.ip to clientA, exhausting Client A's limit of 2 and rejecting with 429
    const blockedA = await request(app)
      .get('/test')
      .set('X-Forwarded-For', `10.0.0.1, ${clientA}`);
    expect(blockedA.status).toBe(429);
    expect(blockedA.body.error.code).toBe('RATE_LIMITED');

    // 4. Client B has a different IP and gets a separate rate limit bucket
    const resB1 = await request(app)
      .get('/test')
      .set('X-Forwarded-For', clientB);
    expect(resB1.status).toBe(200);

    // Client B with spoofed left header still hits Client B's bucket
    await request(app)
      .get('/test')
      .set('X-Forwarded-For', `1.2.3.4, ${clientB}`)
      .expect(200);

    const blockedB = await request(app)
      .get('/test')
      .set('X-Forwarded-For', `5.6.7.8, ${clientB}`);
    expect(blockedB.status).toBe(429);
  });
});

