import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import { pinoHttp, stdSerializers } from 'pino-http';
import { nanoid } from 'nanoid';
import { getGlobal } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { createAuthRouter } from '../src/modules/auth/auth.routes.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { EmailQueue } from '../src/lib/email/queue.js';
import { hashToken, newSecretToken, verifyAccessToken } from '../src/lib/tokens.js';
import { hashPassword } from '../src/lib/password.js';
import { createLogger, REDACTED_PATHS, sanitizeUrl } from '../src/lib/logger.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { requestIdMiddleware } from '../src/middleware/requestId.js';
import { generalIpRateLimit, LOGIN_RATE_LIMIT_WINDOW_SECONDS } from '../src/middleware/rateLimit.js';

describe('Auth Phase 4: Login, Magic Links & Session Issuance Tests', () => {
  const db = getGlobal('write');
  const redis = getRedis();

  let sentEmails: Array<{ to: string; template: string; token: string }> = [];
  const fakeTransporter = {
    sendMail: async (_mailOptions: unknown) => {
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
    logChunks = [];

    // Clean test database records
    await db.refreshToken.deleteMany({
      where: {
        session: {
          user: {
            email: {
              contains: 'test-p4',
            },
          },
        },
      },
    });

    await db.authSession.deleteMany({
      where: {
        user: {
          email: {
            contains: 'test-p4',
          },
        },
      },
    });

    await db.oneTimeToken.deleteMany({
      where: {
        user: {
          email: {
            contains: 'test-p4',
          },
        },
      },
    });

    await db.user.deleteMany({
      where: {
        email: {
          contains: 'test-p4',
        },
      },
    });

    testEmailQueue = new EmailQueue({
      transporter: fakeTransporter,
    });

    const originalAdd = testEmailQueue.add.bind(testEmailQueue);
    testEmailQueue.add = async (name, data) => {
      sentEmails.push({ to: data.to, template: data.template, token: data.token });
      return originalAdd(name, data);
    };

    authService = new AuthService(new AuthRepository(db), testEmailQueue);
  });

  // 1. Login success
  it('login success: returns session tokens in response shape, valid JWT with sub and sid, and creates DB session and refresh token', async () => {
    const app = createTestApp();
    const email = `test-p4-login-success-${Date.now()}@example.com`;
    const password = 'SuperSecurePassword123!';
    const passwordHash = await hashPassword(password);

    const user = await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash,
        emailVerifiedAt: new Date(),
      },
    });

    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.10, 162.158.1.1, 10.0.1.2')
      .send({ email, password, deviceId: 'test-device-1' });

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data).toBeDefined();
    expect(res.body.data.accessToken).toBeDefined();
    expect(res.body.data.refreshToken).toBeDefined();
    expect(res.body.data.user).toEqual({
      id: user.id,
      email: user.email,
    });

    // Verify JWT payload carries sub and sid
    const claims = verifyAccessToken(res.body.data.accessToken);
    expect(claims.sub).toBe(user.id);
    expect(typeof claims.sid).toBe('string');

    // Verify AuthSession in DB
    const session = await db.authSession.findUnique({
      where: { id: claims.sid },
    });
    expect(session).toBeDefined();
    expect(session!.userId).toBe(user.id);
    expect(session!.deviceId).toBe('test-device-1');
    expect(session!.revokedAt).toBeNull();

    // Verify RefreshToken in DB
    const refreshTokens = await db.refreshToken.findMany({
      where: { sessionId: session!.id },
    });
    expect(refreshTokens).toHaveLength(1);
    expect(refreshTokens[0].usedAt).toBeNull();
  });

  // 2. Wrong password and unknown email return the same response
  it('wrong password and unknown email return identical 401 UNAUTHENTICATED response', async () => {
    const app = createTestApp();
    const email = `test-p4-login-wrongpass-${Date.now()}@example.com`;
    const password = 'CorrectPassword123!';
    const passwordHash = await hashPassword(password);

    await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash,
        emailVerifiedAt: new Date(),
      },
    });

    // 1. Known email, wrong password
    const wrongPassRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.11, 162.158.1.1, 10.0.1.2')
      .send({ email, password: 'WrongPassword999!' });

    // 2. Unknown email
    const unknownEmailRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.12, 162.158.1.1, 10.0.1.2')
      .send({ email: `test-p4-nonexistent-${Date.now()}@example.com`, password: 'AnyPassword123!' });

    expect(wrongPassRes.status).toBe(401);
    expect(unknownEmailRes.status).toBe(401);

    expect(wrongPassRes.body).toEqual({
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Email or password is incorrect',
      },
    });
    expect(unknownEmailRes.body).toEqual(wrongPassRes.body);
  });

  // 3. Unverified login is 403 EMAIL_NOT_VERIFIED (only after password check)
  it('unverified login returns 403 EMAIL_NOT_VERIFIED only after correct password, wrong password returns 401', async () => {
    const app = createTestApp();
    const email = `test-p4-login-unverified-${Date.now()}@example.com`;
    const password = 'CorrectPassword123!';
    const passwordHash = await hashPassword(password);

    await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash,
        emailVerifiedAt: null, // Unverified
      },
    });

    // Wrong password on unverified user must return 401 (never leak unverified status)
    const wrongPassRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.13, 162.158.1.1, 10.0.1.2')
      .send({ email, password: 'WrongPassword999!' });

    expect(wrongPassRes.status).toBe(401);
    expect(wrongPassRes.body.error.code).toBe('UNAUTHENTICATED');

    // Correct password on unverified user returns 403 EMAIL_NOT_VERIFIED
    const correctPassRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.14, 162.158.1.1, 10.0.1.2')
      .send({ email, password });

    expect(correctPassRes.status).toBe(403);
    expect(correctPassRes.body).toEqual({
      error: {
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Please verify your email before logging in',
      },
    });
  });

  // 4. Tokens are hashed in database and raw refresh token is never stored
  it('tokens are hashed in the database and the raw refresh token is never stored in plaintext', async () => {
    const app = createTestApp();
    const email = `test-p4-token-hash-${Date.now()}@example.com`;
    const password = 'SecurePassword123!';
    const passwordHash = await hashPassword(password);

    const user = await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash,
        emailVerifiedAt: new Date(),
      },
    });

    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.15, 162.158.1.1, 10.0.1.2')
      .send({ email, password });

    expect(res.status).toBe(200);
    const rawRefreshToken = res.body.data.refreshToken;
    expect(rawRefreshToken).toBeDefined();

    // Query DB for refresh tokens for this user
    const tokens = await db.refreshToken.findMany({
      where: {
        session: { userId: user.id },
      },
    });

    expect(tokens).toHaveLength(1);
    const storedHash = tokens[0].tokenHash;

    // Stored hash must match SHA-256 of raw refresh token
    expect(storedHash).toBe(hashToken(rawRefreshToken));
    // Stored hash must NOT equal the raw token
    expect(storedHash).not.toBe(rawRefreshToken);

    // Searching for raw refresh token as tokenHash returns null
    const rawMatch = await db.refreshToken.findUnique({
      where: { tokenHash: rawRefreshToken },
    });
    expect(rawMatch).toBeNull();
  });

  // 5. Magic link request for unknown email sends nothing
  it('magic link request for unknown email sends nothing and returns same message', async () => {
    const app = createTestApp();
    const unknownEmail = `test-p4-magic-unknown-${Date.now()}@example.com`;

    const res = await request(app)
      .post('/api/v1/auth/magic-link')
      .set('X-Forwarded-For', '203.0.113.16, 162.158.1.1, 10.0.1.2')
      .send({ email: unknownEmail });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: {
        message: 'Check your email',
      },
    });

    await testEmailQueue.drain();
    expect(sentEmails).toHaveLength(0);

    // No one_time_token record created for this email
    const tokens = await db.oneTimeToken.findMany({
      where: {
        user: {
          email: unknownEmail,
        },
      },
    });
    expect(tokens).toHaveLength(0);
  });

  // 6 & 7. Redemption succeeds once, second redemption fails (410 TOKEN_USED)
  it('redemption succeeds once and a second redemption fails with 410 TOKEN_USED', async () => {
    const app = createTestApp();
    const email = `test-p4-magic-redeem-${Date.now()}@example.com`;

    const user = await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: null,
        emailVerifiedAt: new Date(),
      },
    });

    // Request magic link
    const reqRes = await request(app)
      .post('/api/v1/auth/magic-link')
      .set('X-Forwarded-For', '203.0.113.17, 162.158.1.1, 10.0.1.2')
      .send({ email });
    expect(reqRes.status).toBe(200);

    await testEmailQueue.drain();
    expect(sentEmails).toHaveLength(1);
    const rawToken = sentEmails[0].token;
    expect(sentEmails[0].template).toBe('MAGIC_LINK');

    // 1. First redemption succeeds
    const redeemRes = await request(app)
      .post('/api/v1/auth/magic-link/verify')
      .send({ token: rawToken });

    expect(redeemRes.status).toBe(200);
    expect(redeemRes.headers['cache-control']).toBe('no-store');
    expect(redeemRes.body.data.accessToken).toBeDefined();
    expect(redeemRes.body.data.refreshToken).toBeDefined();
    expect(redeemRes.body.data.user.id).toBe(user.id);

    // Verify token is marked used in DB
    const dbToken = await db.oneTimeToken.findUnique({
      where: { tokenHash: hashToken(rawToken) },
    });
    expect(dbToken!.usedAt).not.toBeNull();

    // 2. Second redemption fails with 410 TOKEN_USED
    const secondRedeemRes = await request(app)
      .post('/api/v1/auth/magic-link/verify')
      .send({ token: rawToken });

    expect(secondRedeemRes.status).toBe(410);
    expect(secondRedeemRes.body).toEqual({
      error: {
        code: 'TOKEN_USED',
        message: 'This link is no longer valid',
      },
    });
  });

  // 8. Concurrency: two simultaneous redemptions of same token let exactly one succeed
  it('two simultaneous redemptions of the same token let exactly one succeed', async () => {
    const app = createTestApp();
    const email = `test-p4-concurrency-${Date.now()}@example.com`;

    const user = await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: null,
        emailVerifiedAt: new Date(),
      },
    });

    const rawToken = newSecretToken();
    const tokenHash = hashToken(rawToken);

    await db.oneTimeToken.create({
      data: {
        id: nanoid(),
        userId: user.id,
        type: 'MAGIC',
        tokenHash,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        usedAt: null,
      },
    });

    // Fire two requests concurrently
    const [res1, res2] = await Promise.all([
      request(app).post('/api/v1/auth/magic-link/verify').send({ token: rawToken }),
      request(app).post('/api/v1/auth/magic-link/verify').send({ token: rawToken }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 410]);

    const successRes = res1.status === 200 ? res1 : res2;
    const failedRes = res1.status === 410 ? res1 : res2;

    expect(successRes.body.data.accessToken).toBeDefined();
    expect(failedRes.body).toEqual({
      error: {
        code: 'TOKEN_USED',
        message: 'This link is no longer valid',
      },
    });

    // Only one session created
    const sessions = await db.authSession.findMany({
      where: { userId: user.id },
    });
    expect(sessions).toHaveLength(1);
  });

  // 9. Expired token fails with 410 TOKEN_USED
  it('an expired token fails on redemption with 410 TOKEN_USED', async () => {
    const app = createTestApp();
    const email = `test-p4-expired-${Date.now()}@example.com`;

    const user = await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: null,
        emailVerifiedAt: new Date(),
      },
    });

    const rawToken = newSecretToken();
    const tokenHash = hashToken(rawToken);

    // 10 minutes in the past
    await db.oneTimeToken.create({
      data: {
        id: nanoid(),
        userId: user.id,
        type: 'MAGIC',
        tokenHash,
        expiresAt: new Date(Date.now() - 10 * 60 * 1000),
        usedAt: null,
      },
    });

    const res = await request(app)
      .post('/api/v1/auth/magic-link/verify')
      .send({ token: rawToken });

    expect(res.status).toBe(410);
    expect(res.body).toEqual({
      error: {
        code: 'TOKEN_USED',
        message: 'This link is no longer valid',
      },
    });
  });

  // 10. RESET token fails on magic verify route with 410 TOKEN_USED
  it('a RESET token fails on the magic-link verify route with 410 TOKEN_USED', async () => {
    const app = createTestApp();
    const email = `test-p4-reset-wrongtype-${Date.now()}@example.com`;

    const user = await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: null,
        emailVerifiedAt: new Date(),
      },
    });

    const rawToken = newSecretToken();
    const tokenHash = hashToken(rawToken);

    await db.oneTimeToken.create({
      data: {
        id: nanoid(),
        userId: user.id,
        type: 'RESET', // Wrong type for /magic-link/verify
        tokenHash,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        usedAt: null,
      },
    });

    const res = await request(app)
      .post('/api/v1/auth/magic-link/verify')
      .send({ token: rawToken });

    expect(res.status).toBe(410);
    expect(res.body).toEqual({
      error: {
        code: 'TOKEN_USED',
        message: 'This link is no longer valid',
      },
    });
  });

  // 11. VERIFY_EMAIL redemption sets emailVerifiedAt and logs in
  it('VERIFY_EMAIL redemption sets emailVerifiedAt and returns session tokens', async () => {
    const app = createTestApp();
    const email = `test-p4-verify-email-${Date.now()}@example.com`;

    const user = await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: await hashPassword('ValidPassword123!'),
        emailVerifiedAt: null, // Unverified initially
      },
    });

    const rawToken = newSecretToken();
    const tokenHash = hashToken(rawToken);

    await db.oneTimeToken.create({
      data: {
        id: nanoid(),
        userId: user.id,
        type: 'VERIFY_EMAIL',
        tokenHash,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        usedAt: null,
      },
    });

    const res = await request(app)
      .post('/api/v1/auth/magic-link/verify')
      .send({ token: rawToken });

    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeDefined();
    expect(res.body.data.refreshToken).toBeDefined();
    expect(res.body.data.user.id).toBe(user.id);

    // Verify user in DB has emailVerifiedAt now set
    const updatedUser = await db.user.findUnique({
      where: { id: user.id },
    });
    expect(updatedUser!.emailVerifiedAt).not.toBeNull();
  });

  // Invalidate earlier unused magic tokens on new magic link request (choice)
  it('requesting a new magic link invalidates earlier unused magic tokens for the user', async () => {
    const app = createTestApp();
    const email = `test-p4-magic-invalidation-${Date.now()}@example.com`;

    await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: null,
        emailVerifiedAt: new Date(),
      },
    });

    // 1. First magic link request
    await request(app)
      .post('/api/v1/auth/magic-link')
      .set('X-Forwarded-For', '203.0.113.18, 162.158.1.1, 10.0.1.2')
      .send({ email });

    await testEmailQueue.drain();
    const firstToken = sentEmails[0].token;

    // 2. Second magic link request
    await request(app)
      .post('/api/v1/auth/magic-link')
      .set('X-Forwarded-For', '203.0.113.19, 162.158.1.1, 10.0.1.2')
      .send({ email });

    await testEmailQueue.drain();
    const secondToken = sentEmails[1].token;

    // 3. Attempting to redeem first token fails with 410 TOKEN_USED (invalidated)
    const firstRedeemRes = await request(app)
      .post('/api/v1/auth/magic-link/verify')
      .send({ token: firstToken });

    expect(firstRedeemRes.status).toBe(410);
    expect(firstRedeemRes.body.error.code).toBe('TOKEN_USED');

    // 4. Redeeming second token succeeds
    const secondRedeemRes = await request(app)
      .post('/api/v1/auth/magic-link/verify')
      .send({ token: secondToken });

    expect(secondRedeemRes.status).toBe(200);
    expect(secondRedeemRes.body.data.accessToken).toBeDefined();
  });

  // 12. Rate limits return 429
  it('login and magic link rate limits return 429 RATE_LIMITED after exceeding account limit', async () => {
    const app = createTestApp();
    const email = `test-p4-login-limit-${Date.now()}-${nanoid(6)}@example.com`;
    const magicEmail = `test-p4-magic-limit-${Date.now()}-${nanoid(6)}@example.com`;
    const uniqueOctet = Math.floor(Math.random() * 200) + 10;
    const clientIp = (n: number) => `198.51.${uniqueOctet}.${n}`;
    const xff = (ip: string) => `${ip}, 162.158.1.1, 10.0.1.2`;

    // Ensure clean counters for this test's unique keys before starting
    const loginAccountKey = `ratelimit:id:login:${email.toLowerCase()}`;
    const magicAccountKey = `ratelimit:id:magic_link:${magicEmail.toLowerCase()}`;
    await redis.del(loginAccountKey, magicAccountKey);

    const keysToCleanup = [loginAccountKey, magicAccountKey];

    try {
      // Login limit is 5 per 10 min per email
      for (let i = 1; i <= 5; i++) {
        const ip = clientIp(i);
        keysToCleanup.push(`ratelimit:ip:login:${ip}`);
        const res = await request(app)
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', xff(ip))
          .send({ email, password: 'Password123!' });
        expect(res.status).toBe(401); // 401 UNAUTHENTICATED
      }

      // 6th login request with same email hits rate limit
      const blockedLoginIp = clientIp(99);
      keysToCleanup.push(`ratelimit:ip:login:${blockedLoginIp}`);
      const blockedLogin = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', xff(blockedLoginIp))
        .send({ email, password: 'Password123!' });

      expect(blockedLogin.status).toBe(429);
      expect(blockedLogin.body.error.code).toBe('RATE_LIMITED');
      expect(blockedLogin.body.error.message).toContain('account');
      expect(blockedLogin.header['retry-after']).toBeDefined();

      // Magic link limit is 5 per hour per email
      for (let i = 1; i <= 5; i++) {
        const ip = clientIp(i + 20);
        keysToCleanup.push(`ratelimit:ip:magic_link:${ip}`);
        const res = await request(app)
          .post('/api/v1/auth/magic-link')
          .set('X-Forwarded-For', xff(ip))
          .send({ email: magicEmail });
        expect(res.status).toBe(200);
      }

      // 6th magic link request with same email hits rate limit
      const blockedMagicIp = clientIp(98);
      keysToCleanup.push(`ratelimit:ip:magic_link:${blockedMagicIp}`);
      const blockedMagic = await request(app)
        .post('/api/v1/auth/magic-link')
        .set('X-Forwarded-For', xff(blockedMagicIp))
        .send({ email: magicEmail });

      expect(blockedMagic.status).toBe(429);
      expect(blockedMagic.body.error.code).toBe('RATE_LIMITED');
      expect(blockedMagic.body.error.message).toContain('account');
      expect(blockedMagic.header['retry-after']).toBeDefined();
    } finally {
      // Clean up only the exact keys created by this test
      await redis.del(...keysToCleanup);
    }
  });

  // 12b. Login Rate Limit Reset on Successful Login (Decision 0032)
  it('4 wrong passwords, then 1 correct login, then 4 more wrong passwords: the last request is NOT blocked (counter reset)', async () => {
    const app = createTestApp();
    const email = `test-p4-reset-succ-${Date.now()}-${nanoid(6)}@example.com`.toLowerCase();
    const password = 'ValidPassword123!';
    const passwordHash = await hashPassword(password);
    const uniqueOctet = Math.floor(Math.random() * 200) + 10;
    const clientIp = (n: number) => `198.51.${uniqueOctet}.${n}`;
    const xff = (ip: string) => `${ip}, 162.158.1.1, 10.0.1.2`;

    await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash,
        emailVerifiedAt: new Date(),
      },
    });

    const loginAccountKey = `ratelimit:id:login:${email}`;
    const keysToCleanup = [loginAccountKey];

    try {
      // 1-4: 4 wrong password attempts (different IPs so IP limit 10 is not hit)
      for (let i = 1; i <= 4; i++) {
        const ip = clientIp(i);
        keysToCleanup.push(`ratelimit:ip:login:${ip}`);
        const res = await request(app)
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', xff(ip))
          .send({ email, password: 'WrongPassword999!' });
        expect(res.status).toBe(401);
      }

      // 5: 1 correct login succeeds and resets the email rate limit counter
      const ip5 = clientIp(5);
      keysToCleanup.push(`ratelimit:ip:login:${ip5}`);
      const successRes = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', xff(ip5))
        .send({ email, password });
      expect(successRes.status).toBe(200);
      expect(successRes.body.data.accessToken).toBeDefined();

      // 6-9: 4 more wrong password attempts
      for (let i = 6; i <= 9; i++) {
        const ip = clientIp(i);
        keysToCleanup.push(`ratelimit:ip:login:${ip}`);
        const res = await request(app)
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', xff(ip))
          .send({ email, password: 'WrongPassword999!' });
        expect(res.status).toBe(401); // NOT 429
      }
    } finally {
      await redis.del(...keysToCleanup);
    }
  });

  it('5 wrong passwords, then the correct password on the 6th: still 429', async () => {
    const app = createTestApp();
    const email = `test-p4-block-first-${Date.now()}-${nanoid(6)}@example.com`.toLowerCase();
    const password = 'ValidPassword123!';
    const passwordHash = await hashPassword(password);
    const uniqueOctet = Math.floor(Math.random() * 200) + 10;
    const clientIp = (n: number) => `198.51.${uniqueOctet}.${n}`;
    const xff = (ip: string) => `${ip}, 162.158.1.1, 10.0.1.2`;

    await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash,
        emailVerifiedAt: new Date(),
      },
    });

    const loginAccountKey = `ratelimit:id:login:${email}`;
    const keysToCleanup = [loginAccountKey];

    try {
      // 1-5: 5 wrong passwords exhaust the per-email limit
      for (let i = 1; i <= 5; i++) {
        const ip = clientIp(i);
        keysToCleanup.push(`ratelimit:ip:login:${ip}`);
        const res = await request(app)
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', xff(ip))
          .send({ email, password: 'WrongPassword999!' });
        expect(res.status).toBe(401);
      }

      // 6th attempt with correct password is still blocked (cannot reset counter when already blocked)
      const ip6 = clientIp(6);
      keysToCleanup.push(`ratelimit:ip:login:${ip6}`);
      const blockedRes = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', xff(ip6))
        .send({ email, password });
      expect(blockedRes.status).toBe(429);
      expect(blockedRes.body.error.code).toBe('RATE_LIMITED');
      expect(blockedRes.body.error.message).toContain('account');
    } finally {
      await redis.del(...keysToCleanup);
    }
  });

  it('an unverified-email login (403) does not reset the counter', async () => {
    const app = createTestApp();
    const email = `test-p4-unverified-no-reset-${Date.now()}-${nanoid(6)}@example.com`.toLowerCase();
    const password = 'ValidPassword123!';
    const passwordHash = await hashPassword(password);
    const uniqueOctet = Math.floor(Math.random() * 200) + 10;
    const clientIp = (n: number) => `198.51.${uniqueOctet}.${n}`;
    const xff = (ip: string) => `${ip}, 162.158.1.1, 10.0.1.2`;

    await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash,
        emailVerifiedAt: null, // unverified
      },
    });

    const loginAccountKey = `ratelimit:id:login:${email}`;
    const keysToCleanup = [loginAccountKey];

    try {
      // 1-4: 4 wrong passwords
      for (let i = 1; i <= 4; i++) {
        const ip = clientIp(i);
        keysToCleanup.push(`ratelimit:ip:login:${ip}`);
        const res = await request(app)
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', xff(ip))
          .send({ email, password: 'WrongPassword999!' });
        expect(res.status).toBe(401);
      }

      // 5th attempt: correct password on unverified email -> 403 EMAIL_NOT_VERIFIED (must NOT reset counter)
      const ip5 = clientIp(5);
      keysToCleanup.push(`ratelimit:ip:login:${ip5}`);
      const res403 = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', xff(ip5))
        .send({ email, password });
      expect(res403.status).toBe(403);
      expect(res403.body.error.code).toBe('EMAIL_NOT_VERIFIED');

      // 6th attempt: hits rate limit (429) because the 403 did not reset the counter
      const ip6 = clientIp(6);
      keysToCleanup.push(`ratelimit:ip:login:${ip6}`);
      const blockedRes = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', xff(ip6))
        .send({ email, password: 'WrongPassword999!' });
      expect(blockedRes.status).toBe(429);
      expect(blockedRes.body.error.code).toBe('RATE_LIMITED');
    } finally {
      await redis.del(...keysToCleanup);
    }
  });

  it('the per-IP limit still counts successful logins: 10 successful logins from one IP with different emails, then the 11th returns 429', async () => {
    const app = createTestApp();
    const password = 'ValidPassword123!';
    const passwordHash = await hashPassword(password);
    const octet3 = Math.floor(Math.random() * 240) + 10;
    const octet4 = Math.floor(Math.random() * 240) + 10;
    const sharedIp = `198.51.${octet3}.${octet4}`;
    const xff = `${sharedIp}, 162.158.1.1, 10.0.1.2`;

    const users: Array<{ id: string; email: string }> = [];
    const keysToCleanup = [`ratelimit:ip:login:${sharedIp}`];

    for (let i = 1; i <= 11; i++) {
      const email = `test-p4-ip-limit-${Date.now()}-${i}-${nanoid(6)}@example.com`.toLowerCase();
      keysToCleanup.push(`ratelimit:id:login:${email}`);
      users.push({ id: nanoid(), email });
      await db.user.create({
        data: {
          id: users[i - 1].id,
          email,
          passwordHash,
          emailVerifiedAt: new Date(),
        },
      });
    }

    // Clean up every Redis rate limit key this test relies on before starting
    await redis.del(...keysToCleanup);

    try {
      // 1-10: 10 successful logins from the same IP using different accounts
      for (let i = 0; i < 10; i++) {
        const res = await request(app)
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', xff)
          .send({ email: users[i].email, password });
        expect(res.status).toBe(200);
      }

      // 11th login from the same IP is blocked by the IP limit (even with valid credentials for user 11)
      const res11 = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', xff)
        .send({ email: users[10].email, password });
      expect(res11.status).toBe(429);
      expect(res11.body.error.code).toBe('RATE_LIMITED');
      expect(res11.body.error.message).toContain('IP');
    } finally {
      await redis.del(...keysToCleanup);
    }
  });

  it('Redis delete failure after a successful login: the login still succeeds', async () => {
    const app = createTestApp();
    const email = `test-p4-del-fail-${Date.now()}-${nanoid(6)}@example.com`.toLowerCase();
    const password = 'ValidPassword123!';
    const passwordHash = await hashPassword(password);
    const uniqueOctet = Math.floor(Math.random() * 200) + 10;
    const clientIp = `198.51.${uniqueOctet}.1`;
    const xff = `${clientIp}, 162.158.1.1, 10.0.1.2`;

    await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash,
        emailVerifiedAt: new Date(),
      },
    });

    const loginAccountKey = `ratelimit:id:login:${email}`;
    const keysToCleanup = [loginAccountKey, `ratelimit:ip:login:${clientIp}`];

    // Spy on redis.del to simulate failure when attempting to reset the rate limit key
    const realDel = redis.del.bind(redis);
    const delSpy = vi.spyOn(redis, 'del').mockImplementation(async (...args: Parameters<typeof redis.del>) => {
      const keys = args as (string | Buffer)[];
      if (keys.some((k) => typeof k === 'string' && k.includes('ratelimit:id:login:'))) {
        throw new Error('Redis connection drop during key deletion');
      }
      return realDel(...args);
    });

    try {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', xff)
        .send({ email, password });

      // Login must still succeed with 200 OK and tokens returned
      expect(res.status).toBe(200);
      expect(res.body.data.accessToken).toBeDefined();
      expect(res.body.data.user.email).toBe(email);
    } finally {
      delSpy.mockRestore();
      await redis.del(...keysToCleanup);
    }
  });

  // 12c. Login rate limit window is 600 seconds (10 minutes) (Decision 0033)
  it('proves login rate limit window is 600 seconds (10 minutes): verifies Redis TTLs for email and IP keys and Retry-After header', async () => {
    const app = createTestApp();
    const email = `test-p4-window-${Date.now()}-${nanoid(6)}@example.com`.toLowerCase();
    const uniqueOctet = Math.floor(Math.random() * 200) + 10;
    const clientIp = `198.51.${uniqueOctet}.${Math.floor(Math.random() * 200) + 10}`;
    const xff = `${clientIp}, 162.158.1.1, 10.0.1.2`;

    const emailKey = `ratelimit:id:login:${email}`;
    const ipKey = `ratelimit:ip:login:${clientIp}`;
    const keysToCleanup = [emailKey, ipKey];

    // Ensure clean state before starting
    await redis.del(...keysToCleanup);

    try {
      // 1. One failed login for test email
      const res1 = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', xff)
        .send({ email, password: 'WrongPassword123!' });
      expect(res1.status).toBe(401);

      // 2. Read TTL of key ratelimit:id:login:<normalizedEmail> and assert it is between 590 and 600
      const emailTtl = await redis.ttl(emailKey);
      expect(emailTtl).toBeGreaterThanOrEqual(590);
      expect(emailTtl).toBeLessThanOrEqual(600);

      // 3. Read TTL of key ratelimit:ip:login:<ip> and assert it is between 590 and 600
      const ipTtl = await redis.ttl(ipKey);
      expect(ipTtl).toBeGreaterThanOrEqual(590);
      expect(ipTtl).toBeLessThanOrEqual(600);

      // 4. Send attempts 2 to 5 with wrong password (email limit is 5 failed attempts)
      for (let i = 2; i <= 5; i++) {
        const res = await request(app)
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', xff)
          .send({ email, password: 'WrongPassword123!' });
        expect(res.status).toBe(401);
      }

      // 5. 6th attempt hits 429 RATE_LIMITED
      const res6 = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', xff)
        .send({ email, password: 'WrongPassword123!' });

      expect(res6.status).toBe(429);
      expect(res6.body.error.code).toBe('RATE_LIMITED');

      // 6. Assert Retry-After header is 600 or less
      const retryAfter = Number(res6.header['retry-after']);
      expect(retryAfter).toBeGreaterThan(0);
      expect(retryAfter).toBeLessThanOrEqual(LOGIN_RATE_LIMIT_WINDOW_SECONDS);
      expect(LOGIN_RATE_LIMIT_WINDOW_SECONDS).toBe(600);
    } finally {
      await redis.del(...keysToCleanup);
    }
  });

  // 13. No password, token or refresh token appears in logs
  it('no password, one-time token, or refresh token appears in request/response logs', async () => {
    const app = createTestApp();
    const email = `test-p4-logging-${Date.now()}@example.com`;
    const password = 'SuperSecretPlainPassword_999!';
    const passwordHash = await hashPassword(password);
    const sensitiveBearer = 'Bearer super-secret-pre-existing-token';

    await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash,
        emailVerifiedAt: new Date(),
      },
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.88, 162.158.1.1, 10.0.1.2')
      .set('Authorization', sensitiveBearer)
      .set('Cookie', 'session_id=secret-cookie-val')
      .send({ email, password });

    expect(loginRes.status).toBe(200);
    const rawRefreshToken = loginRes.body.data.refreshToken;

    const rawOneTimeToken = newSecretToken();
    await request(app)
      .post('/api/v1/auth/magic-link/verify')
      .set('X-Forwarded-For', '203.0.113.88, 162.158.1.1, 10.0.1.2')
      .set('Authorization', sensitiveBearer)
      .send({ token: rawOneTimeToken });

    const fullLog = logChunks.join('\n');

    // 1. Plain password must not appear anywhere in logs
    expect(fullLog).not.toContain(password);

    // 2. Refresh token must not appear in logs
    expect(fullLog).not.toContain(rawRefreshToken);

    // 3. Raw one-time token must not appear in logs
    expect(fullLog).not.toContain(rawOneTimeToken);

    // 4. Sensitive auth headers must not appear in plaintext
    expect(fullLog).not.toContain(sensitiveBearer);
    expect(fullLog).not.toContain('secret-cookie-val');

    // 5. Redaction censor is active
    expect(fullLog).toContain('[REDACTED]');
  });

  // 14. Redemption atomicity: session failure rolls back token claim & email verification
  it('redemption atomicity: session creation failure inside the transaction rolls back token claim and email verification', async () => {
    const email = `test-p4-atomicity-fail-${Date.now()}@example.com`;
    const user = await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: null,
        emailVerifiedAt: null, // Unverified initially
      },
    });

    const rawToken = newSecretToken();
    const tokenHash = hashToken(rawToken);

    await db.oneTimeToken.create({
      data: {
        id: nanoid(),
        userId: user.id,
        type: 'VERIFY_EMAIL',
        tokenHash,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        usedAt: null,
      },
    });

    const repo = new AuthRepository(db);
    // Spy and make createSessionAndRefreshToken throw inside the transaction on first try
    let throwSessionError = true;
    const originalCreateSession = repo.createSessionAndRefreshToken.bind(repo);
    repo.createSessionAndRefreshToken = async (...args) => {
      if (throwSessionError) {
        throw new Error('Database disk full / simulated session failure');
      }
      return originalCreateSession(...args);
    };

    const serviceWithFailingSession = new AuthService(repo, testEmailQueue);
    const customApp = express();
    customApp.set('trust proxy', 3);
    customApp.use(express.json());
    customApp.use('/api/v1/auth', createAuthRouter(serviceWithFailingSession));
    customApp.use(errorHandler);

    // 1. First attempt fails with 500 INTERNAL due to session failure
    const failedRes = await request(customApp)
      .post('/api/v1/auth/magic-link/verify')
      .send({ token: rawToken });

    expect(failedRes.status).toBe(500);

    // 2. Because session creation was inside the single atomic transaction, token claim AND email verification were rolled back!
    const tokenInDb = await db.oneTimeToken.findUnique({
      where: { tokenHash },
    });
    expect(tokenInDb!.usedAt).toBeNull(); // NOT burnt!

    const userInDb = await db.user.findUnique({
      where: { id: user.id },
    });
    expect(userInDb!.emailVerifiedAt).toBeNull(); // NOT marked verified prematurely

    const sessions = await db.authSession.findMany({
      where: { userId: user.id },
    });
    expect(sessions).toHaveLength(0); // No orphaned session

    // 3. Resolve the error and retry with the EXACT SAME token
    throwSessionError = false;
    const retryRes = await request(customApp)
      .post('/api/v1/auth/magic-link/verify')
      .send({ token: rawToken });

    expect(retryRes.status).toBe(200);
    expect(retryRes.headers['cache-control']).toBe('no-store');
    expect(retryRes.body.data.accessToken).toBeDefined();

    // Now token is claimed and user email is verified
    const tokenAfterRetry = await db.oneTimeToken.findUnique({
      where: { tokenHash },
    });
    expect(tokenAfterRetry!.usedAt).not.toBeNull();

    const userAfterRetry = await db.user.findUnique({
      where: { id: user.id },
    });
    expect(userAfterRetry!.emailVerifiedAt).not.toBeNull();
  });
});
