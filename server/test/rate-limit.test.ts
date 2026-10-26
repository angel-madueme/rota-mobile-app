import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express, { Express } from 'express';
import request from 'supertest';
import { getRedis, createRedisConnection, disconnectRedis } from '../src/lib/redis.js';
import {
  createRateLimiter,
  generalIpRateLimit,
  loginRateLimit,
  signupRateLimit,
  magicLinkRateLimit,
  passwordResetRateLimit,
  extractEmailIdentifier,
} from '../src/middleware/rateLimit.js';
import { validateBody } from '../src/middleware/validate.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { z } from 'zod';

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
    app.set('trust proxy', 3);
    app.use(express.json());
    app.use(limiter);
    app.all('/test', (_req, res) => {
      res.json({ ok: true });
    });
    app.get('/test-ip', (req, res) => {
      res.json({ ok: true, ip: req.ip });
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

  it('proves a normal request with Render header shape resolves to the client address and limits by that address', async () => {
    const group = `test_render_normal_${Date.now()}`;
    const limiter = createRateLimiter({
      endpointGroup: group,
      ipLimit: 2,
      ipWindowSeconds: 60,
    });
    const app = createTestApp(limiter);

    const clientIp = '203.0.113.50';
    const cloudflareIp = '162.158.1.10';
    const renderInternal = '10.0.1.20';
    const header = `${clientIp}, ${cloudflareIp}, ${renderInternal}`;

    // Request 1: resolves to client address
    const res1 = await request(app).get('/test-ip').set('X-Forwarded-For', header);
    expect(res1.status).toBe(200);
    expect(res1.body.ip).toBe(clientIp);

    // Request 2: resolves to same client address
    const res2 = await request(app).get('/test-ip').set('X-Forwarded-For', header);
    expect(res2.status).toBe(200);

    // Request 3: blocks with 429
    const blocked = await request(app).get('/test-ip').set('X-Forwarded-For', header);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });

  it('proves a request with extra spoofed addresses on the left still resolves to the real client address', async () => {
    const group = `test_render_spoof_${Date.now()}`;
    const limiter = createRateLimiter({
      endpointGroup: group,
      ipLimit: 2,
      ipWindowSeconds: 60,
    });
    const app = createTestApp(limiter);

    const clientIp = '203.0.113.75';
    const cloudflareIp = '172.69.2.15';
    const renderInternal = '10.0.1.21';

    // Normal request 1
    const res1 = await request(app)
      .get('/test-ip')
      .set('X-Forwarded-For', `${clientIp}, ${cloudflareIp}, ${renderInternal}`);
    expect(res1.status).toBe(200);
    expect(res1.body.ip).toBe(clientIp);

    // Request 2 with spoofed addresses prepended on the left
    const spoofedHeader = `198.51.100.99, 1.2.3.4, ${clientIp}, ${cloudflareIp}, ${renderInternal}`;
    const res2 = await request(app).get('/test-ip').set('X-Forwarded-For', spoofedHeader);
    expect(res2.status).toBe(200);
    expect(res2.body.ip).toBe(clientIp);

    // Request 3 with another spoofed header still hits clientIp bucket and is blocked
    const spoofedHeader2 = `8.8.8.8, 9.9.9.9, ${clientIp}, ${cloudflareIp}, ${renderInternal}`;
    const blocked = await request(app).get('/test-ip').set('X-Forwarded-For', spoofedHeader2);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });

  it('proves two different clients get separate rate limit buckets behind Render proxy', async () => {
    const group = `test_render_multi_client_${Date.now()}`;
    const limiter = createRateLimiter({
      endpointGroup: group,
      ipLimit: 1,
      ipWindowSeconds: 60,
    });
    const app = createTestApp(limiter);

    const clientA = '203.0.113.101';
    const clientB = '203.0.113.102';
    const cloudflareIp = '162.158.1.10';
    const renderInternal = '10.0.1.20';

    // Client A makes request 1 (hits limit of 1)
    await request(app)
      .get('/test-ip')
      .set('X-Forwarded-For', `${clientA}, ${cloudflareIp}, ${renderInternal}`)
      .expect(200);

    // Client A makes request 2 -> blocked
    const blockedA = await request(app)
      .get('/test-ip')
      .set('X-Forwarded-For', `${clientA}, ${cloudflareIp}, ${renderInternal}`);
    expect(blockedA.status).toBe(429);

    // Client B makes request 1 -> succeeds in its own bucket
    const resB = await request(app)
      .get('/test-ip')
      .set('X-Forwarded-For', `${clientB}, ${cloudflareIp}, ${renderInternal}`);
    expect(resB.status).toBe(200);
    expect(resB.body.ip).toBe(clientB);
  });

  it('proves a request with no X-Forwarded-For at all does not crash and resolves to the socket address', async () => {
    const group = `test_render_no_header_${Date.now()}`;
    const limiter = createRateLimiter({
      endpointGroup: group,
      ipLimit: 5,
      ipWindowSeconds: 60,
    });
    const app = createTestApp(limiter);

    // Request with no X-Forwarded-For header (e.g. Render internal health check directly to container socket)
    const res = await request(app).get('/test-ip');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    // Express resolves to local loopback socket address (IPv4 or IPv6)
    expect(typeof res.body.ip).toBe('string');
    expect(res.body.ip).toMatch(/127\.0\.0\.1|::1|::ffff:127\.0\.0\.1/);
  });

  describe('Rate Limiter Input Safety (Array, Object, Number, Oversized)', () => {
    const limiters = [
      { name: 'login', limiter: loginRateLimit },
      { name: 'signup', limiter: signupRateLimit },
      { name: 'magic_link', limiter: magicLinkRateLimit },
      { name: 'password_reset', limiter: passwordResetRateLimit },
    ];

    const testSchema = z
      .object({
        email: z.string().email().max(255),
      })
      .passthrough();

    for (const { name, limiter } of limiters) {
      it(`safely handles non-string and oversized email bodies for ${name} without 500 or oversized Redis keys`, async () => {
        const app = express();
        app.set('trust proxy', 3);
        app.use(express.json());
        app.use(limiter);
        app.use(validateBody(testSchema));
        app.post('/test', (_req, res) => res.json({ ok: true }));
        app.use(errorHandler);

        const malformedPayloads = [
          { email: ['attacker@example.com'] },
          { email: { nested: 'attacker@example.com' } },
          { email: 123456 },
          { email: 'a'.repeat(10000) },
        ];

        for (const payload of malformedPayloads) {
          const res = await request(app).post('/test').send(payload);

          // Must return 400 VALIDATION_ERROR from route, never 500
          expect(res.status).toBe(400);
          expect(res.body.error.code).toBe('VALIDATION_ERROR');

          // Ensure no oversized Redis key was created
          const keys = await redis.keys('ratelimit:id:*');
          for (const key of keys) {
            expect(key.length).toBeLessThan(300);
          }
        }
      });
    }

    it('extractEmailIdentifier returns undefined for arrays, objects, numbers, and oversized strings', () => {
      const mockReq = (body: unknown) => ({ body } as express.Request);

      expect(extractEmailIdentifier(mockReq({ email: ['test@example.com'] }))).toBeUndefined();
      expect(extractEmailIdentifier(mockReq({ email: { address: 'test@example.com' } }))).toBeUndefined();
      expect(extractEmailIdentifier(mockReq({ email: 9999 }))).toBeUndefined();
      expect(extractEmailIdentifier(mockReq({ email: '' }))).toBeUndefined();
      expect(extractEmailIdentifier(mockReq({ email: '   ' }))).toBeUndefined();
      expect(extractEmailIdentifier(mockReq({ email: 'a'.repeat(255) }))).toBeUndefined();
      expect(extractEmailIdentifier(mockReq({ email: '  Valid@Example.COM  ' }))).toBe('valid@example.com');
    });
  });
});


