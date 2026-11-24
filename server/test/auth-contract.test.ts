import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import { app } from '../src/app.js';
import { getGlobal } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { signAccessToken } from '../src/lib/tokens.js';
import { nanoid } from 'nanoid';
import { VALID_TEST_PASSWORD } from './helpers/testPasswords.js';

describe('Milestone 1 API Contract Verification & Regression Tests', () => {
  const db = getGlobal('write');
  const redis = getRedis();

  let testUserId: string;
  let testSessionId: string;
  let validAccessToken: string;

  beforeAll(async () => {
    if (redis.status !== 'ready' && redis.status !== 'connecting' && redis.status !== 'connect') {
      try {
        await redis.connect();
      } catch {
        // Already connecting/connected
      }
    }

    testUserId = `test-contract-user-${nanoid()}`;
    testSessionId = `test-contract-session-${nanoid()}`;

    // Create a fixture user and session in database for authenticated routes
    await db.user.create({
      data: {
        id: testUserId,
        email: `contract-${nanoid()}@example.com`,
        passwordHash: 'dummy-hash',
        emailVerifiedAt: new Date(),
      },
    });

    await db.authSession.create({
      data: {
        id: testSessionId,
        userId: testUserId,
        familyId: nanoid(),
        createdAt: new Date(),
        revokedAt: null,
      },
    });

    validAccessToken = signAccessToken({
      sub: testUserId,
      sid: testSessionId,
    });
  });

  afterAll(async () => {
    await db.authSession.deleteMany({
      where: { userId: testUserId },
    });
    await db.user.deleteMany({
      where: { id: testUserId },
    });
  });

  // 1. Router-level Cache-Control: no-store on all nine routes
  describe('1. Router-level Cache-Control: no-store on all auth routes', () => {
    const cases: Array<{ name: string; path: string; token?: string; body: object }> = [
      {
        name: 'POST /signup',
        path: '/api/v1/auth/signup',
        body: { email: `contract-signup-${nanoid()}@example.com`, password: VALID_TEST_PASSWORD },
      },
      {
        name: 'POST /login',
        path: '/api/v1/auth/login',
        body: { email: 'nonexistent@example.com', password: VALID_TEST_PASSWORD },
      },
      {
        name: 'POST /magic-link',
        path: '/api/v1/auth/magic-link',
        body: { email: 'user@example.com' },
      },
      {
        name: 'POST /magic-link/verify',
        path: '/api/v1/auth/magic-link/verify',
        body: { token: 'invalid-token' },
      },
      {
        name: 'POST /refresh',
        path: '/api/v1/auth/refresh',
        body: { refreshToken: 'invalid-token' },
      },
      {
        name: 'POST /logout',
        path: '/api/v1/auth/logout',
        token: 'PLACEHOLDER',
        body: {},
      },
      {
        name: 'POST /logout-all',
        path: '/api/v1/auth/logout-all',
        token: 'PLACEHOLDER',
        body: {},
      },
      {
        name: 'POST /password-reset/request',
        path: '/api/v1/auth/password-reset/request',
        body: { email: 'user@example.com' },
      },
      {
        name: 'POST /password-reset/confirm',
        path: '/api/v1/auth/password-reset/confirm',
        body: { token: 'invalid-token', password: VALID_TEST_PASSWORD },
      },
      {
        name: 'POST /password-reset/check',
        path: '/api/v1/auth/password-reset/check',
        body: { token: 'invalid-token' },
      },
    ];

    for (const c of cases) {
      it(`sets Cache-Control: no-store on ${c.name}`, async () => {
        const req = request(app).post(c.path);
        if (c.token) {
          req.set('Authorization', `Bearer ${validAccessToken}`);
        }
        const res = await req.send(c.body);

        expect(res.headers['cache-control']).toBe('no-store');
      });
    }
  });

  // 2. Table-driven tests for strict schema rejection on the 6 routes lacking them
  describe('2. Table-driven strict schema rejection (400 VALIDATION_ERROR)', () => {
    const tableCases = [
      // /signup
      {
        endpoint: '/api/v1/auth/signup',
        desc: 'signup rejects malformed email',
        payload: { email: 'not-an-email', password: VALID_TEST_PASSWORD },
      },
      {
        endpoint: '/api/v1/auth/signup',
        desc: 'signup rejects password > 128 characters',
        payload: { email: `contract-${nanoid()}@example.com`, password: 'a'.repeat(129) },
      },
      {
        endpoint: '/api/v1/auth/signup',
        desc: 'signup rejects unrecognized key',
        payload: { email: `contract-${nanoid()}@example.com`, password: VALID_TEST_PASSWORD, extraField: 'malicious' },
      },

      // /login
      {
        endpoint: '/api/v1/auth/login',
        desc: 'login rejects malformed email',
        payload: { email: 'not-an-email', password: VALID_TEST_PASSWORD },
      },
      {
        endpoint: '/api/v1/auth/login',
        desc: 'login rejects password > 128 characters',
        payload: { email: `contract-${nanoid()}@example.com`, password: 'a'.repeat(129) },
      },
      {
        endpoint: '/api/v1/auth/login',
        desc: 'login rejects unrecognized key',
        payload: { email: `contract-${nanoid()}@example.com`, password: VALID_TEST_PASSWORD, extraField: 'malicious' },
      },

      // /magic-link
      {
        endpoint: '/api/v1/auth/magic-link',
        desc: 'magic-link rejects malformed email',
        payload: { email: 'not-an-email' },
      },
      {
        endpoint: '/api/v1/auth/magic-link',
        desc: 'magic-link rejects unrecognized key',
        payload: { email: `contract-${nanoid()}@example.com`, extraField: 'malicious' },
      },

      // /magic-link/verify
      {
        endpoint: '/api/v1/auth/magic-link/verify',
        desc: 'magic-link/verify rejects token > 500 characters',
        payload: { token: 'a'.repeat(501) },
      },
      {
        endpoint: '/api/v1/auth/magic-link/verify',
        desc: 'magic-link/verify rejects unrecognized key',
        payload: { token: 'valid-token', extraField: 'malicious' },
      },

      // /password-reset/request
      {
        endpoint: '/api/v1/auth/password-reset/request',
        desc: 'password-reset/request rejects malformed email',
        payload: { email: 'not-an-email' },
      },
      {
        endpoint: '/api/v1/auth/password-reset/request',
        desc: 'password-reset/request rejects unrecognized key',
        payload: { email: `contract-${nanoid()}@example.com`, extraField: 'malicious' },
      },

      // /password-reset/confirm
      {
        endpoint: '/api/v1/auth/password-reset/confirm',
        desc: 'password-reset/confirm rejects token > 500 characters',
        payload: { token: 'a'.repeat(501), password: VALID_TEST_PASSWORD },
      },
      {
        endpoint: '/api/v1/auth/password-reset/confirm',
        desc: 'password-reset/confirm rejects password > 128 characters',
        payload: { token: 'valid-token', password: 'a'.repeat(129) },
      },
      {
        endpoint: '/api/v1/auth/password-reset/confirm',
        desc: 'password-reset/confirm rejects unrecognized key',
        payload: { token: 'valid-token', password: VALID_TEST_PASSWORD, extraField: 'malicious' },
      },

      // /password-reset/check
      {
        endpoint: '/api/v1/auth/password-reset/check',
        desc: 'password-reset/check rejects token > 128 characters',
        payload: { token: 'a'.repeat(129) },
      },
      {
        endpoint: '/api/v1/auth/password-reset/check',
        desc: 'password-reset/check rejects token with invalid characters',
        payload: { token: 'invalid!token@chars' },
      },
      {
        endpoint: '/api/v1/auth/password-reset/check',
        desc: 'password-reset/check rejects unrecognized key',
        payload: { token: 'valid-token-123', extraField: 'malicious' },
      },
    ];

    for (const tc of tableCases) {
      it(tc.desc, async () => {
        const octet3 = Math.floor(Math.random() * 240) + 10;
        const octet4 = Math.floor(Math.random() * 240) + 10;
        const clientIp = `198.51.${octet3}.${octet4}`;

        const keysToCleanup = [
          `ratelimit:ip:signup:${clientIp}`,
          `ratelimit:ip:login:${clientIp}`,
          `ratelimit:ip:magic_link:${clientIp}`,
          `ratelimit:ip:password_reset_request:${clientIp}`,
          `ratelimit:ip:password_reset_check:${clientIp}`,
          `ratelimit:ip:general:${clientIp}`,
        ];
        if (
          typeof tc.payload === 'object' &&
          tc.payload !== null &&
          'email' in tc.payload &&
          typeof (tc.payload as Record<string, unknown>).email === 'string'
        ) {
          const rawEmail = ((tc.payload as Record<string, unknown>).email as string).trim().toLowerCase();
          keysToCleanup.push(
            `ratelimit:id:signup:${rawEmail}`,
            `ratelimit:id:login:${rawEmail}`,
            `ratelimit:id:magic_link:${rawEmail}`,
            `ratelimit:id:password_reset_request:${rawEmail}`,
          );
        }

        // Clean up every Redis rate limit key this test relies on before starting
        await redis.del(...keysToCleanup);

        try {
          const res = await request(app)
            .post(tc.endpoint)
            .set('X-Forwarded-For', `${clientIp}, 162.158.0.1, 10.0.0.1`)
            .send(tc.payload);

          expect(res.status).toBe(400);
          expect(res.body).toEqual({
            error: {
              code: 'VALIDATION_ERROR',
              message: expect.any(String),
            },
          });
        } finally {
          await redis.del(...keysToCleanup);
        }
      });
    }
  });

  // 3. Route-level fail-closed tests on signup, login, magic-link, and password-reset/request
  describe('3. Route-level fail-closed behavior on Redis failure (503 INTERNAL)', () => {
    const failClosedEndpoints = [
      { path: '/api/v1/auth/signup', body: { email: 'test@example.com', password: VALID_TEST_PASSWORD } },
      { path: '/api/v1/auth/login', body: { email: 'test@example.com', password: VALID_TEST_PASSWORD } },
      { path: '/api/v1/auth/magic-link', body: { email: 'test@example.com' } },
      { path: '/api/v1/auth/password-reset/request', body: { email: 'test@example.com' } },
      { path: '/api/v1/auth/password-reset/check', body: { token: 'test-token-123' } },
    ];

    for (const ep of failClosedEndpoints) {
      it(`returns 503 INTERNAL when rate limiter Redis call fails on ${ep.path}`, async () => {
        const originalEval = redis.eval.bind(redis);
        try {
          // Simulate Redis error strictly inside this test and restore immediately
          vi.spyOn(redis, 'eval').mockRejectedValue(new Error('Simulated Redis outage'));

          const res = await request(app)
            .post(ep.path)
            .set('X-Forwarded-For', '198.51.100.55, 162.158.0.1, 10.0.0.1')
            .send(ep.body);

          expect(res.status).toBe(503);
          expect(res.body).toEqual({
            error: {
              code: 'INTERNAL',
              message: 'Service temporarily unavailable',
            },
          });
        } finally {
          vi.restoreAllMocks();
          redis.eval = originalEval;
        }
      });
    }
  });

  // 4. General 300/min IP rate limiter on a real route (magic-link/verify)
  describe('4. General 300/min IP rate limiter on POST /api/v1/auth/magic-link/verify', () => {
    it('blocks the 301st request from an IP with 429 and Retry-After', async () => {
      const clientIp = '198.51.100.77';
      const generalKey = `ratelimit:ip:general:${clientIp}`;

      try {
        // Pre-seed Redis key to 300 with 60s TTL
        await redis.set(generalKey, '300', 'EX', 60);

        // 301st request should be rejected by generalIpRateLimit
        const res = await request(app)
          .post('/api/v1/auth/magic-link/verify')
          .set('X-Forwarded-For', `${clientIp}, 162.158.0.1, 10.0.0.1`)
          .send({ token: 'test-token' });

        expect(res.status).toBe(429);
        expect(res.body).toEqual({
          error: {
            code: 'RATE_LIMITED',
            message: 'Too many requests from this IP. Please try again later.',
          },
        });
        expect(res.headers['retry-after']).toBeDefined();
        expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
      } finally {
        await redis.del(generalKey);
      }
    });
  });

  // 5. Body handling: malformed JSON and oversized body
  describe('5. Body handling (malformed JSON and oversized body > 100kb)', () => {
    it('returns 400 VALIDATION_ERROR for malformed JSON payload', async () => {
      const res = await request(app)
        .post('/api/v1/auth/signup')
        .set('Content-Type', 'application/json')
        .send('{"email": "broken-json", "password":');

      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Malformed JSON payload',
        },
      });
    });

    it('returns 413 VALIDATION_ERROR for oversized JSON payload exceeding 100kb', async () => {
      // 105kb string payload
      const hugeString = 'x'.repeat(105 * 1024);
      const res = await request(app)
        .post('/api/v1/auth/signup')
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ email: 'valid@example.com', password: VALID_TEST_PASSWORD, data: hugeString }));

      expect(res.status).toBe(413);
      expect(res.body).toEqual({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request payload too large',
        },
      });
    });
  });

  // 6. Request ID validation in requestIdMiddleware
  describe('6. Request ID validation and sanitization', () => {
    it('accepts and reflects valid client-supplied X-Request-Id matching ^[A-Za-z0-9._-]{1,64}$', async () => {
      const validId = 'Req.123_abc-XYZ';
      const res = await request(app)
        .get('/api/v1/health')
        .set('X-Request-Id', validId);

      expect(res.headers['x-request-id']).toBe(validId);
    });

    it('rejects oversized X-Request-Id (> 64 characters) and generates a new id', async () => {
      const oversizedId = 'a'.repeat(65);
      const res = await request(app)
        .get('/api/v1/health')
        .set('X-Request-Id', oversizedId);

      expect(res.headers['x-request-id']).toBeDefined();
      expect(res.headers['x-request-id']).not.toBe(oversizedId);
      expect(res.headers['x-request-id'].length).toBeLessThanOrEqual(64);
    });

    it('rejects X-Request-Id with odd characters and generates a new id', async () => {
      const oddId = '<script>alert(1)</script>';
      const res = await request(app)
        .get('/api/v1/health')
        .set('X-Request-Id', oddId);

      expect(res.headers['x-request-id']).toBeDefined();
      expect(res.headers['x-request-id']).not.toBe(oddId);
      expect(res.headers['x-request-id']).not.toContain('<');
    });

    it('rejects X-Request-Id with whitespace and generates a new id', async () => {
      const whitespaceId = 'invalid request id with spaces';
      const res = await request(app)
        .get('/api/v1/health')
        .set('X-Request-Id', whitespaceId);

      expect(res.headers['x-request-id']).toBeDefined();
      expect(res.headers['x-request-id']).not.toBe(whitespaceId);
    });
  });
});
