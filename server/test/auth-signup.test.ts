import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { pinoHttp, stdSerializers } from 'pino-http';
import { getGlobal } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { createAuthRouter } from '../src/modules/auth/auth.routes.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { EmailQueue } from '../src/lib/email/queue.js';
import { hashToken } from '../src/lib/tokens.js';
import { createLogger, REDACTED_PATHS, sanitizeUrl } from '../src/lib/logger.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { requestIdMiddleware } from '../src/middleware/requestId.js';
import { generalIpRateLimit } from '../src/middleware/rateLimit.js';
import { nanoid } from 'nanoid';

describe('Auth Sign-up Integration Tests (FR-AUTH-01, FR-AUTH-06, FR-AUTH-07)', () => {
  const db = getGlobal('write');
  const redis = getRedis();

  let sentEmails: Array<{ to: string; type: string; token: string }> = [];
  let failEmailSend = false;

  const fakeTransporter = {
    sendMail: async (_mailOptions: unknown) => {
      if (failEmailSend) {
        throw new Error('Simulated SMTP connection failure');
      }
      return { messageId: 'fake-smtp-id' };
    },
  } as unknown as import('nodemailer').Transporter;

  let testEmailQueue: EmailQueue;
  let authService: AuthService;
  let logChunks: string[] = [];

  function createTestApp() {
    const app = express();
    app.set('trust proxy', 3);
    app.use(requestIdMiddleware);

    const testLogger = createLogger(
      {
        level: 'info',
        redact: {
          paths: REDACTED_PATHS,
          censor: '[REDACTED]',
        },
      },
      {
        write: (chunk: string) => {
          logChunks.push(chunk);
          return true;
        },
      } as unknown as import('pino').DestinationStream,
    );

    app.use(
      pinoHttp({
        logger: testLogger,
        customProps: (req) => ({
          clientIp: (req as express.Request).ip,
        }),
        serializers: {
          req: (req: import('node:http').IncomingMessage) => {
            const serialized = stdSerializers.req(req);
            if (typeof serialized.url === 'string') {
              serialized.url = sanitizeUrl(serialized.url) as string;
            }
            return serialized;
          },
        },
        redact: {
          paths: REDACTED_PATHS,
          censor: '[REDACTED]',
        },
      }),
    );

    app.use(generalIpRateLimit);
    app.use(express.json({ limit: '100kb' }));

    const router = createAuthRouter(authService);
    app.use('/api/v1/auth', router);

    app.use(errorHandler);
    return app;
  }

  beforeAll(async () => {
    if (redis.status === 'wait') {
      await redis.connect();
    }
  });

  afterAll(async () => {
    // Tests clean up their own specific Redis keys; no shared wildcard flush
  });

  beforeEach(async () => {
    sentEmails = [];
    failEmailSend = false;
    logChunks = [];

    // Clean test database users and tokens
    await db.oneTimeToken.deleteMany({
      where: {
        user: {
          email: {
            contains: 'test-signup',
          },
        },
      },
    });

    await db.user.deleteMany({
      where: {
        email: {
          contains: 'test-signup',
        },
      },
    });

    testEmailQueue = new EmailQueue({
      transporter: fakeTransporter,
    });

    // Intercept queue jobs to capture queued parameters
    const originalAdd = testEmailQueue.add.bind(testEmailQueue);
    testEmailQueue.add = async (name, data) => {
      sentEmails.push({ to: data.to, template: data.template, token: data.token });
      return originalAdd(name, data);
    };

    authService = new AuthService(new AuthRepository(db), testEmailQueue);
  });

  it('creates an unverified user (emailVerifiedAt null) and stores token hash while raw token is only in queued email', async () => {
    const app = createTestApp();
    const email = `test-signup-new-${Date.now()}@example.com`;
    const password = 'SuperSecretPassword123!';

    const ip = `198.51.${Math.floor(Math.random() * 200) + 10}.${Math.floor(Math.random() * 200) + 10}`;
    const res = await request(app)
      .post('/api/v1/auth/signup')
      .set('X-Forwarded-For', `${ip}, 162.158.1.1, 10.0.1.2`)
      .send({ email, password });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: {
        message: 'Check your email',
      },
    });

    // Wait for in-process queue to drain
    await testEmailQueue.drain();

    // 1. Verify user created in real global database
    const user = await db.user.findUnique({
      where: { email },
    });
    expect(user).toBeDefined();
    expect(user!.email).toBe(email);
    expect(user!.emailVerifiedAt).toBeNull(); // Must be unverified
    expect(user!.passwordHash).toMatch(/^\$2b\$12\$/); // Cost 12 bcrypt hash

    // 2. Verify one-time token created in real global database
    const tokens = await db.oneTimeToken.findMany({
      where: { userId: user!.id },
    });
    expect(tokens).toHaveLength(1);
    const dbToken = tokens[0];
    expect(dbToken.type).toBe('VERIFY_EMAIL');
    expect(dbToken.usedAt).toBeNull();
    // 24-hour expiration check
    const diffHours = (dbToken.expiresAt.getTime() - Date.now()) / (1000 * 60 * 60);
    expect(diffHours).toBeGreaterThan(23);
    expect(diffHours).toBeLessThanOrEqual(24.1);

    // 3. Verify raw token is only in the queued email and matches stored SHA-256 hash
    expect(sentEmails).toHaveLength(1);
    const queuedMail = sentEmails[0];
    expect(queuedMail.to).toBe(email);
    expect(queuedMail.template).toBe('VERIFY_EMAIL');
    expect(queuedMail.token).toBeDefined();
    expect(queuedMail.token.length).toBeGreaterThan(30);

    // Assert token hash in DB is SHA-256 of the raw token, but not raw token itself
    expect(hashToken(queuedMail.token)).toBe(dbToken.tokenHash);
    expect(dbToken.tokenHash).not.toBe(queuedMail.token);
  });

  it('returns identical response for an existing email without revealing account exists or creating new tokens', async () => {
    const app = createTestApp();
    const email = `test-signup-existing-${Date.now()}@example.com`;
    const password = 'FirstPassword123!';
    const octet = Math.floor(Math.random() * 200) + 10;
    const ip1 = `198.51.${octet}.1`;
    const ip2 = `198.51.${octet}.2`;

    // First sign-up creates user
    const firstRes = await request(app)
      .post('/api/v1/auth/signup')
      .set('X-Forwarded-For', `${ip1}, 162.158.1.1, 10.0.1.2`)
      .send({ email, password });
    expect(firstRes.status).toBe(200);

    await testEmailQueue.drain();
    sentEmails = []; // Reset email collector

    await db.user.update({
      where: { email },
      data: { emailVerifiedAt: new Date() },
    });

    // Second sign-up with identical email but different password
    const secondRes = await request(app)
      .post('/api/v1/auth/signup')
      .set('X-Forwarded-For', `${ip2}, 162.158.1.1, 10.0.1.2`)
      .send({ email, password: 'AnotherPassword456!' });

    // Acceptance criteria: API response is identical
    expect(secondRes.status).toBe(200);
    expect(secondRes.body).toEqual(firstRes.body);
    expect(secondRes.body).toEqual({
      data: {
        message: 'Check your email',
      },
    });

    await testEmailQueue.drain();

    // Verify no new user or token was created
    const users = await db.user.findMany({ where: { email } });
    expect(users).toHaveLength(1);

    const tokens = await db.oneTimeToken.findMany({ where: { userId: users[0].id } });
    expect(tokens).toHaveLength(1); // Still only the initial token

    // Verify "someone tried to sign up" notice was queued without token
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toBe(email);
    expect(sentEmails[0].template).toBe('SIGNUP_EXISTING_ACCOUNT');
    expect(sentEmails[0].token).toBe('');
  });

  it('normalizes email (trim and lowercase) so Foo@Example.com after foo@example.com returns identical response, creates no second user, and sends notice', async () => {
    const app = createTestApp();
    const timestamp = Date.now();
    const lowerEmail = `test-signup-norm-${timestamp}@example.com`;
    const mixedCaseEmail = `   Test-Signup-Norm-${timestamp}@Example.COM   `;
    const password = 'FirstSecurePassword123!';
    const octet = Math.floor(Math.random() * 200) + 10;
    const ip1 = `198.51.${octet}.1`;
    const ip2 = `198.51.${octet}.2`;

    // First sign-up with lowercased email
    const firstRes = await request(app)
      .post('/api/v1/auth/signup')
      .set('X-Forwarded-For', `${ip1}, 162.158.1.1, 10.0.1.2`)
      .send({ email: lowerEmail, password });
    expect(firstRes.status).toBe(200);

    await testEmailQueue.drain();
    sentEmails = []; // Reset email collector

    await db.user.update({
      where: { email: lowerEmail },
      data: { emailVerifiedAt: new Date() },
    });

    // Second sign-up with untrimmed mixed-case email
    const secondRes = await request(app)
      .post('/api/v1/auth/signup')
      .set('X-Forwarded-For', `${ip2}, 162.158.1.1, 10.0.1.2`)
      .send({ email: mixedCaseEmail, password: 'SecondSecurePassword456!' });

    // Returns identical response
    expect(secondRes.status).toBe(200);
    expect(secondRes.body).toEqual(firstRes.body);
    expect(secondRes.body).toEqual({
      data: {
        message: 'Check your email',
      },
    });

    await testEmailQueue.drain();

    // Verifies no second user was created in the database
    const users = await db.user.findMany({
      where: {
        email: lowerEmail,
      },
    });
    expect(users).toHaveLength(1);
    expect(users[0].email).toBe(lowerEmail);

    // Verifies existing-account notice was sent to the normalized email
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0].to).toBe(lowerEmail);
    expect(sentEmails[0].template).toBe('SIGNUP_EXISTING_ACCOUNT');
    expect(sentEmails[0].token).toBe('');
  });

  it('rejects short passwords under 10 characters with 400 VALIDATION_ERROR and creates no user', async () => {
    const app = createTestApp();
    const email = `test-signup-short-${Date.now()}@example.com`;
    const shortPassword = 'short9!';
    const ip = `198.51.${Math.floor(Math.random() * 200) + 10}.${Math.floor(Math.random() * 200) + 10}`;

    const res = await request(app)
      .post('/api/v1/auth/signup')
      .set('X-Forwarded-For', `${ip}, 162.158.1.1, 10.0.1.2`)
      .send({ email, password: shortPassword });

    expect(res.status).toBe(400);
    expect(res.body.error).toBeDefined();
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.message).toContain('at least 10 characters');

    // Verify no user was created
    const user = await db.user.findUnique({ where: { email } });
    expect(user).toBeNull();
  });

  it('returns 429 RATE_LIMITED after exceeding the sign-up email rate limit in Redis', async () => {
    const app = createTestApp();
    const email = `test-signup-limit-${Date.now()}-${nanoid(6)}@example.com`;
    const password = 'ValidPassword123!';
    const uniqueOctet = Math.floor(Math.random() * 200) + 10;
    const clientIp = (n: number) => `198.51.${uniqueOctet}.${n}`;
    const xff = (ip: string) => `${ip}, 162.158.1.1, 10.0.1.2`;

    const accountKey = `ratelimit:id:signup:${email.toLowerCase()}`;
    await redis.del(accountKey);
    const keysToCleanup = [accountKey];

    try {
      // Sign-up limit is 5 per hour per email.
      // Send 5 requests from different IPs so IP limit (20/hr) is not hit
      for (let i = 1; i <= 5; i++) {
        const ip = clientIp(i);
        keysToCleanup.push(`ratelimit:ip:signup:${ip}`);
        const res = await request(app)
          .post('/api/v1/auth/signup')
          .set('X-Forwarded-For', xff(ip))
          .send({ email, password });
        expect(res.status).toBe(200);
      }

      // 6th request with same email hits the account rate limit
      const blockedIp = clientIp(99);
      keysToCleanup.push(`ratelimit:ip:signup:${blockedIp}`);
      const blockedRes = await request(app)
        .post('/api/v1/auth/signup')
        .set('X-Forwarded-For', xff(blockedIp))
        .send({ email, password });

      expect(blockedRes.status).toBe(429);
      expect(blockedRes.body.error.code).toBe('RATE_LIMITED');
      expect(blockedRes.body.error.message).toContain('account');
      expect(blockedRes.header['retry-after']).toBeDefined();
    } finally {
      await redis.del(...keysToCleanup);
    }
  });

  it('redacts password and tokens from logs so no secrets appear in request logs', async () => {
    const app = createTestApp();
    const email = `test-signup-logging-${Date.now()}@example.com`;
    const password = 'SuperSecretPlainPassword_999!';
    const sensitiveBearer = 'Bearer super-secret-pre-existing-token';
    const clientIp = `198.51.${Math.floor(Math.random() * 200) + 10}.${Math.floor(Math.random() * 200) + 10}`;

    const res = await request(app)
      .post('/api/v1/auth/signup')
      .set('X-Forwarded-For', `${clientIp}, 162.158.1.1, 10.0.1.2`)
      .set('Authorization', sensitiveBearer)
      .set('Cookie', 'session_id=secret-cookie-val')
      .send({ email, password });

    expect(res.status).toBe(200);
    await testEmailQueue.drain();

    const fullLog = logChunks.join('\n');

    // Raw password must NEVER appear in logs
    expect(fullLog).not.toContain(password);

    // Queued token must NEVER appear in logs
    expect(sentEmails).toHaveLength(1);
    const rawToken = sentEmails[0].token;
    expect(rawToken).toBeDefined();
    expect(fullLog).not.toContain(rawToken);

    // Sensitive bearer and cookie must never appear in plaintext
    expect(fullLog).not.toContain(sensitiveBearer);
    expect(fullLog).not.toContain('secret-cookie-val');

    // Log line should include [REDACTED] and clientIp
    expect(fullLog).toContain('[REDACTED]');
    expect(fullLog).toContain(`"clientIp":"${clientIp}"`);
  });

  it('does not fail the sign-up response if email sending fails', async () => {
    const app = createTestApp();
    const email = `test-signup-failmail-${Date.now()}@example.com`;
    const password = 'ValidPassword123!';
    const ip = `198.51.${Math.floor(Math.random() * 200) + 10}.${Math.floor(Math.random() * 200) + 10}`;

    // Force email transport to fail
    failEmailSend = true;

    const res = await request(app)
      .post('/api/v1/auth/signup')
      .set('X-Forwarded-For', `${ip}, 162.158.1.1, 10.0.1.2`)
      .send({ email, password });

    // The HTTP response must still succeed
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: {
        message: 'Check your email',
      },
    });

    // Wait for in-process queue error handling
    await testEmailQueue.drain();

    // User is still created in the database
    const user = await db.user.findUnique({ where: { email } });
    expect(user).toBeDefined();
    expect(user!.emailVerifiedAt).toBeNull();

    // Token was still created
    const tokens = await db.oneTimeToken.findMany({ where: { userId: user!.id } });
    expect(tokens).toHaveLength(1);
  });
});
