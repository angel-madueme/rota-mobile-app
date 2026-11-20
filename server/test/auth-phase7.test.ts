import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import { pinoHttp, stdSerializers } from 'pino-http';
import { nanoid } from 'nanoid';
import type { Redis } from 'ioredis';
import { getGlobal } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { createAuthRouter } from '../src/modules/auth/auth.routes.js';
import {
  AuthService,
  REVOKED_SESSION_KEY_PREFIX,
  REVOKED_SESSION_TTL_SECONDS,
} from '../src/modules/auth/auth.service.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { EmailQueue, EmailJobData } from '../src/lib/email/queue.js';
import { requireAuthChain, authenticatedChain } from '../src/middleware/auth.js';
import { hashToken, newSecretToken } from '../src/lib/tokens.js';
import { hashPassword } from '../src/lib/password.js';
import { createLogger, REDACTED_PATHS, sanitizeUrl } from '../src/lib/logger.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { requestIdMiddleware } from '../src/middleware/requestId.js';
import { normalizeIdentifier } from '../src/lib/rateLimit.js';

class CapturingEmailQueue extends EmailQueue {
  public capturedJobs: EmailJobData[] = [];

  constructor() {
    const fakeTransporter = {
      sendMail: async () => ({ messageId: 'fake-smtp-id' }),
    } as unknown as import('nodemailer').Transporter;
    super({ transporter: fakeTransporter, from: 'no-reply@rota.test' });
  }

  override async add(name: string, data: EmailJobData): Promise<void> {
    this.capturedJobs.push(data);
    await super.add(name, data);
  }
}

describe('Auth Phase 7: Password Reset Integration Tests (FR-AUTH-05, FR-AUTH-06)', () => {
  const db = getGlobal('write');
  const redis = getRedis();

  let emailQueue: CapturingEmailQueue;
  let authRepository: AuthRepository;
  let authService: AuthService;
  let logChunks: string[] = [];

  const testUserIds: string[] = [];
  const testSessionIds: string[] = [];

  function createTestApp(options?: {
    customService?: AuthService;
    customRedis?: Redis;
  }) {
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
      }),
    );

    app.use(express.json());

    // Throwaway protected route using the shared authenticated chain to test it directly
    app.get('/api/v1/test-chain', authenticatedChain, (req, res) => {
      res.status(200).json({ data: { message: 'Chain access granted', auth: req.auth } });
    });

    const service = options?.customService ?? authService;
    app.use('/api/v1/auth', createAuthRouter(service));
    app.use(errorHandler);

    return app;
  }

  beforeAll(async () => {
    emailQueue = new CapturingEmailQueue();
    authRepository = new AuthRepository();
    authService = new AuthService(authRepository, emailQueue);
  });

  beforeEach(() => {
    emailQueue.capturedJobs = [];
    logChunks = [];
  });

  afterAll(async () => {
    if (testUserIds.length > 0) {
      await db.refreshToken.deleteMany({
        where: { session: { userId: { in: testUserIds } } },
      });
      await db.authSession.deleteMany({
        where: { userId: { in: testUserIds } },
      });
      await db.oneTimeToken.deleteMany({
        where: { userId: { in: testUserIds } },
      });
      await db.user.deleteMany({
        where: { id: { in: testUserIds } },
      });
    }

    for (const sid of testSessionIds) {
      await redis.del(`${REVOKED_SESSION_KEY_PREFIX}${sid}`);
    }
  });

  async function createTestUserWithSessions(params?: {
    email?: string;
    password?: string;
    sessionCount?: number;
    emailVerified?: boolean;
  }) {
    const userId = `usr_${nanoid(16)}`;
    testUserIds.push(userId);
    const email = (params?.email ?? `p7_${nanoid(8)}@example.com`).toLowerCase();
    const password = params?.password ?? 'InitialPassword123!';
    const passwordHash = await hashPassword(password);
    const now = new Date();

    const user = await db.user.create({
      data: {
        id: userId,
        email,
        passwordHash,
        emailVerifiedAt: params?.emailVerified !== false ? now : null,
      },
    });

    const sessions = [];
    const count = params?.sessionCount ?? 1;
    for (let i = 0; i < count; i++) {
      const sessionId = `ses_${nanoid(16)}`;
      testSessionIds.push(sessionId);

      const session = await db.authSession.create({
        data: {
          id: sessionId,
          userId,
          familyId: `fam_${nanoid(16)}`,
          createdAt: now,
        },
      });

      const rawRefreshToken = newSecretToken();
      const tokenHash = hashToken(rawRefreshToken);
      const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

      const refreshToken = await db.refreshToken.create({
        data: {
          id: nanoid(),
          sessionId,
          tokenHash,
          expiresAt,
          usedAt: null,
        },
      });

      sessions.push({ session, rawRefreshToken, refreshToken });
    }

    return { user, password, sessions };
  }

  // 1. Request for a known email stores only a hash and queues the email
  it('1. request for a known email stores only a hash and queues the email', async () => {
    const { user } = await createTestUserWithSessions();
    const app = createTestApp();

    const res = await request(app)
      .post('/api/v1/auth/password-reset/request')
      .set('X-Forwarded-For', '203.0.113.191, 162.158.0.1, 10.0.0.1')
      .send({ email: user.email });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: {
        message: 'Check your email',
      },
    });

    // Check queued email
    expect(emailQueue.capturedJobs.length).toBe(1);
    const queuedJob = emailQueue.capturedJobs[0];
    expect(queuedJob.to).toBe(user.email);
    expect(queuedJob.template).toBe('PASSWORD_RESET');
    expect(queuedJob.token).toBeDefined();

    // Verify database token record: hash only, 30m expiry, type RESET
    const tokens = await db.oneTimeToken.findMany({
      where: { userId: user.id, type: 'RESET' },
    });
    expect(tokens).toHaveLength(1);
    expect(tokens[0].tokenHash).toBe(hashToken(queuedJob.token));
    expect(tokens[0].usedAt).toBeNull();

    // 30-minute expiry (approx 1800s in the future)
    const diffSeconds = (tokens[0].expiresAt.getTime() - Date.now()) / 1000;
    expect(diffSeconds).toBeGreaterThan(1700);
    expect(diffSeconds).toBeLessThanOrEqual(1805);
  });

  // 2. Request for an unknown email gives identical response and sends nothing
  it('2. request for an unknown email gives identical response and sends nothing', async () => {
    const app = createTestApp();
    const unknownEmail = `unknown_${nanoid(8)}@example.com`;

    const res = await request(app)
      .post('/api/v1/auth/password-reset/request')
      .set('X-Forwarded-For', '203.0.113.192, 162.158.0.1, 10.0.0.1')
      .send({ email: unknownEmail });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: {
        message: 'Check your email',
      },
    });

    // Proves nothing sent and nothing stored
    expect(emailQueue.capturedJobs.length).toBe(0);
    const dbTokens = await db.oneTimeToken.findMany({
      where: { user: { email: unknownEmail } },
    });
    expect(dbTokens).toHaveLength(0);
  });

  // 3. Confirm succeeds and the new password logs in while the old one fails
  it('3. confirm succeeds and the new password logs in while the old one fails', async () => {
    const { user, password: oldPassword } = await createTestUserWithSessions();
    const app = createTestApp();
    const uniqueOctet = Math.floor(Math.random() * 200) + 10;
    const clientIp = `198.51.${uniqueOctet}.193`;
    const xff = `${clientIp}, 162.158.0.1, 10.0.0.1`;

    try {
      // Request reset
      await request(app)
        .post('/api/v1/auth/password-reset/request')
        .set('X-Forwarded-For', xff)
        .send({ email: user.email });

      const token = emailQueue.capturedJobs[0].token;
      const newPassword = 'BrandNewPassword999!';

      // Confirm reset
      const confirmRes = await request(app)
        .post('/api/v1/auth/password-reset/confirm')
        .set('X-Forwarded-For', xff)
        .send({ token, password: newPassword });

      expect(confirmRes.status).toBe(200);
      expect(confirmRes.body).toEqual({
        data: {
          message: 'Password has been reset',
        },
      });
      expect(confirmRes.headers['cache-control']).toBe('no-store');

      // Login with old password must fail with 401 UNAUTHENTICATED
      const oldLoginRes = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', xff)
        .send({ email: user.email, password: oldPassword });

      expect(oldLoginRes.status).toBe(401);
      expect(oldLoginRes.body.error.code).toBe('UNAUTHENTICATED');

      // Login with new password must succeed with 200 OK
      const newLoginRes = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', xff)
        .send({ email: user.email, password: newPassword });

      expect(newLoginRes.status).toBe(200);
      expect(newLoginRes.body.data.accessToken).toBeDefined();
      expect(newLoginRes.body.data.refreshToken).toBeDefined();
      expect(newLoginRes.body.data.user.id).toBe(user.id);
    } finally {
      await redis.del(`ratelimit:ip:login:${clientIp}`, `ratelimit:id:login:${user.email.toLowerCase()}`);
    }
  });

  // 4. All sessions of the user are revoked, Redis keys exist, and old refresh tokens fail
  it('4. all sessions of the user are revoked, Redis keys exist, and old refresh tokens fail', async () => {
    const { user, sessions } = await createTestUserWithSessions({ sessionCount: 2 });
    const app = createTestApp();

    // Request reset
    await request(app)
      .post('/api/v1/auth/password-reset/request')
      .set('X-Forwarded-For', '203.0.113.194, 162.158.0.1, 10.0.0.1')
      .send({ email: user.email });

    const token = emailQueue.capturedJobs[0].token;

    // Confirm reset
    const confirmRes = await request(app)
      .post('/api/v1/auth/password-reset/confirm')
      .set('X-Forwarded-For', '203.0.113.194, 162.158.0.1, 10.0.0.1')
      .send({ token, password: 'StrongNewPassword123!' });

    expect(confirmRes.status).toBe(200);

    // Verify all sessions marked revokedAt in DB
    const dbSessions = await db.authSession.findMany({ where: { userId: user.id } });
    expect(dbSessions).toHaveLength(2);
    expect(dbSessions.every((s) => s.revokedAt !== null)).toBe(true);

    // Verify all refresh tokens marked usedAt in DB
    const dbRefreshTokens = await db.refreshToken.findMany({
      where: { session: { userId: user.id } },
    });
    expect(dbRefreshTokens).toHaveLength(2);
    expect(dbRefreshTokens.every((t) => t.usedAt !== null)).toBe(true);

    // Verify Redis revocation keys exist with TTL
    for (const s of sessions) {
      const key = `${REVOKED_SESSION_KEY_PREFIX}${s.session.id}`;
      const val = await redis.get(key);
      expect(val).toBe('1');
      const ttl = await redis.ttl(key);
      expect(ttl).toBeGreaterThan(900);
      expect(ttl).toBeLessThanOrEqual(REVOKED_SESSION_TTL_SECONDS);
    }

    // Old refresh tokens fail rotation with 401 UNAUTHENTICATED
    for (const s of sessions) {
      const refreshRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('X-Forwarded-For', '203.0.113.194, 162.158.0.1, 10.0.0.1')
        .send({ refreshToken: s.rawRefreshToken });

      expect(refreshRes.status).toBe(401);
      expect(refreshRes.body.error.code).toBe('UNAUTHENTICATED');
    }
  });

  // 5. A second confirm with the same token returns 410 TOKEN_USED
  it('5. a second confirm with the same token returns 410 TOKEN_USED', async () => {
    const { user } = await createTestUserWithSessions();
    const app = createTestApp();

    await request(app)
      .post('/api/v1/auth/password-reset/request')
      .set('X-Forwarded-For', '203.0.113.195, 162.158.0.1, 10.0.0.1')
      .send({ email: user.email });

    const token = emailQueue.capturedJobs[0].token;

    // First confirm succeeds
    const firstRes = await request(app)
      .post('/api/v1/auth/password-reset/confirm')
      .set('X-Forwarded-For', '203.0.113.195, 162.158.0.1, 10.0.0.1')
      .send({ token, password: 'FirstNewPassword123!' });

    expect(firstRes.status).toBe(200);

    // Second confirm fails with 410 TOKEN_USED
    const secondRes = await request(app)
      .post('/api/v1/auth/password-reset/confirm')
      .set('X-Forwarded-For', '203.0.113.195, 162.158.0.1, 10.0.0.1')
      .send({ token, password: 'SecondNewPassword123!' });

    expect(secondRes.status).toBe(410);
    expect(secondRes.body).toEqual({
      error: {
        code: 'TOKEN_USED',
        message: 'This link is no longer valid',
      },
    });
  });

  // 6. An expired token returns 410 TOKEN_USED
  it('6. an expired token returns 410 TOKEN_USED', async () => {
    const { user } = await createTestUserWithSessions();
    const app = createTestApp();

    const rawToken = newSecretToken();
    const tokenHash = hashToken(rawToken);
    // Expired 10 seconds ago
    const expiresAt = new Date(Date.now() - 10000);

    await db.oneTimeToken.create({
      data: {
        id: nanoid(),
        userId: user.id,
        type: 'RESET',
        tokenHash,
        expiresAt,
        usedAt: null,
      },
    });

    const res = await request(app)
      .post('/api/v1/auth/password-reset/confirm')
      .set('X-Forwarded-For', '203.0.113.196, 162.158.0.1, 10.0.0.1')
      .send({ token: rawToken, password: 'ExpiredTokenPass123!' });

    expect(res.status).toBe(410);
    expect(res.body).toEqual({
      error: {
        code: 'TOKEN_USED',
        message: 'This link is no longer valid',
      },
    });
  });

  // 7. MAGIC and VERIFY_EMAIL tokens fail on confirm
  it('7. MAGIC and VERIFY_EMAIL tokens fail on confirm with 410 TOKEN_USED', async () => {
    const { user } = await createTestUserWithSessions();
    const app = createTestApp();

    // 1. MAGIC token
    const magicToken = newSecretToken();
    await db.oneTimeToken.create({
      data: {
        id: nanoid(),
        userId: user.id,
        type: 'MAGIC',
        tokenHash: hashToken(magicToken),
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        usedAt: null,
      },
    });

    const magicRes = await request(app)
      .post('/api/v1/auth/password-reset/confirm')
      .set('X-Forwarded-For', '203.0.113.197, 162.158.0.1, 10.0.0.1')
      .send({ token: magicToken, password: 'WrongTypePass123!' });

    expect(magicRes.status).toBe(410);
    expect(magicRes.body.error.code).toBe('TOKEN_USED');

    // 2. VERIFY_EMAIL token
    const verifyToken = newSecretToken();
    await db.oneTimeToken.create({
      data: {
        id: nanoid(),
        userId: user.id,
        type: 'VERIFY_EMAIL',
        tokenHash: hashToken(verifyToken),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        usedAt: null,
      },
    });

    const verifyRes = await request(app)
      .post('/api/v1/auth/password-reset/confirm')
      .set('X-Forwarded-For', '203.0.113.197, 162.158.0.1, 10.0.0.1')
      .send({ token: verifyToken, password: 'WrongTypePass123!' });

    expect(verifyRes.status).toBe(410);
    expect(verifyRes.body.error.code).toBe('TOKEN_USED');
  });

  // 8. A weak password returns 400 and the same token still works afterwards
  it('8. a weak password returns 400 and the same token still works afterwards', async () => {
    const { user } = await createTestUserWithSessions();
    const app = createTestApp();

    await request(app)
      .post('/api/v1/auth/password-reset/request')
      .set('X-Forwarded-For', '203.0.113.198, 162.158.0.1, 10.0.0.1')
      .send({ email: user.email });

    const token = emailQueue.capturedJobs[0].token;

    // Send weak password (<10 chars)
    const weakRes = await request(app)
      .post('/api/v1/auth/password-reset/confirm')
      .set('X-Forwarded-For', '203.0.113.198, 162.158.0.1, 10.0.0.1')
      .send({ token, password: 'short' });

    expect(weakRes.status).toBe(400);
    expect(weakRes.body.error.code).toBe('VALIDATION_ERROR');

    // Verify token was NOT burned (usedAt is still null)
    const dbToken = await db.oneTimeToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    expect(dbToken?.usedAt).toBeNull();

    // Now send valid strong password with the exact same token -> succeeds!
    const strongRes = await request(app)
      .post('/api/v1/auth/password-reset/confirm')
      .set('X-Forwarded-For', '203.0.113.198, 162.158.0.1, 10.0.0.1')
      .send({ token, password: 'ValidStrongPassword123!' });

    expect(strongRes.status).toBe(200);
    expect(strongRes.body.data.message).toBe('Password has been reset');
  });

  // 9. Two simultaneous confirms let exactly one succeed
  it('9. two simultaneous confirms let exactly one succeed', async () => {
    const { user } = await createTestUserWithSessions();
    const app = createTestApp();

    await request(app)
      .post('/api/v1/auth/password-reset/request')
      .set('X-Forwarded-For', '203.0.113.199, 162.158.0.1, 10.0.0.1')
      .send({ email: user.email });

    const token = emailQueue.capturedJobs[0].token;

    const [resA, resB] = await Promise.all([
      request(app)
        .post('/api/v1/auth/password-reset/confirm')
        .set('X-Forwarded-For', '203.0.113.199, 162.158.0.1, 10.0.0.1')
        .send({ token, password: 'ParallelPasswordOne123!' }),
      request(app)
        .post('/api/v1/auth/password-reset/confirm')
        .set('X-Forwarded-For', '203.0.113.199, 162.158.0.1, 10.0.0.1')
        .send({ token, password: 'ParallelPasswordTwo123!' }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([200, 410]);
  });

  // 10. The reset rate limit returns 429
  it('10. the reset rate limit returns 429 RATE_LIMITED', async () => {
    const { user } = await createTestUserWithSessions();
    const app = createTestApp();
    const uniqueOctet = Math.floor(Math.random() * 200) + 10;
    const clientIp = `198.51.${uniqueOctet}.200`;
    const xff = `${clientIp}, 162.158.0.1, 10.0.0.1`;

    // Password reset rate limit is 5 per hour per email
    const key = `ratelimit:id:password_reset:${normalizeIdentifier(user.email)}`;
    // Pre-seed Redis key to 4
    await redis.set(key, '4', 'EX', 3600);

    try {
      // 5th request succeeds
      const fifthRes = await request(app)
        .post('/api/v1/auth/password-reset/request')
        .set('X-Forwarded-For', xff)
        .send({ email: user.email });

      expect(fifthRes.status).toBe(200);

      // 6th request is blocked by rate limit
      const sixthRes = await request(app)
        .post('/api/v1/auth/password-reset/request')
        .set('X-Forwarded-For', xff)
        .send({ email: user.email });

      expect(sixthRes.status).toBe(429);
      expect(sixthRes.body.error.code).toBe('RATE_LIMITED');
      expect(sixthRes.headers['retry-after']).toBeDefined();
    } finally {
      // Clean up only this test's exact keys
      await redis.del(key, `ratelimit:ip:password_reset:${clientIp}`);
    }
  });

  // 11. Failing Redis write after commit still returns success and keeps database revoked
  it('11. a failing Redis write after commit still returns success and keeps database revoked', async () => {
    const { user, sessions } = await createTestUserWithSessions();

    const failingRedis = {
      set: async () => {
        throw new Error('Connection refused by Redis server');
      },
    } as unknown as Redis;

    const customService = new AuthService(authRepository, emailQueue, undefined, failingRedis);
    const app = createTestApp({ customService });

    await request(app)
      .post('/api/v1/auth/password-reset/request')
      .set('X-Forwarded-For', '203.0.113.201, 162.158.0.1, 10.0.0.1')
      .send({ email: user.email });

    const token = emailQueue.capturedJobs[0].token;

    const confirmRes = await request(app)
      .post('/api/v1/auth/password-reset/confirm')
      .set('X-Forwarded-For', '203.0.113.201, 162.158.0.1, 10.0.0.1')
      .send({ token, password: 'NewPasswordRedisFail123!' });

    // Success response returned to user even though Redis failed
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.data.message).toBe('Password has been reset');

    // Database state is strictly preserved
    const dbSession = await db.authSession.findUnique({
      where: { id: sessions[0].session.id },
    });
    expect(dbSession?.revokedAt).not.toBeNull();
  });

  // 12. No password, token or refresh token appears in logs
  it('12. no password, token or refresh token appears in request or response logs', async () => {
    const { user, password: initialPassword } = await createTestUserWithSessions();
    const app = createTestApp();

    const sensitiveNewPass = 'SuperSecretNewPassword123!';

    await request(app)
      .post('/api/v1/auth/password-reset/request')
      .set('X-Forwarded-For', '203.0.113.202, 162.158.0.1, 10.0.0.1')
      .send({ email: user.email });

    const rawToken = emailQueue.capturedJobs[0].token;

    await request(app)
      .post('/api/v1/auth/password-reset/confirm')
      .set('X-Forwarded-For', '203.0.113.202, 162.158.0.1, 10.0.0.1')
      .send({ token: rawToken, password: sensitiveNewPass });

    const fullLogs = logChunks.join('\n');

    expect(fullLogs).not.toContain(initialPassword);
    expect(fullLogs).not.toContain(sensitiveNewPass);
    expect(fullLogs).not.toContain(rawToken);
  });

  // 13. Shared authenticated chain proves both requireAuth and perUserRateLimit are applied
  it('13. shared authenticated chain enforces both requireAuth and perUserRateLimit', async () => {
    const { user } = await createTestUserWithSessions();
    const app = createTestApp();

    // 1. Unauthenticated request without JWT returns 401 UNAUTHENTICATED
    const unauthRes = await request(app)
      .get('/api/v1/test-chain')
      .set('X-Forwarded-For', '203.0.113.203, 162.158.0.1, 10.0.0.1');

    expect(unauthRes.status).toBe(401);
    expect(unauthRes.body.error.code).toBe('UNAUTHENTICATED');

    // 2. Request with valid access token succeeds through the chain
    const validJwt = (await authService.issueSession(user)).accessToken;
    const authRes = await request(app)
      .get('/api/v1/test-chain')
      .set('Authorization', `Bearer ${validJwt}`)
      .set('X-Forwarded-For', '203.0.113.203, 162.158.0.1, 10.0.0.1');

    expect(authRes.status).toBe(200);
    expect(authRes.body.data.message).toBe('Chain access granted');
    expect(authRes.body.data.auth.userId).toBe(user.id);

    // Also verify requireAuthChain() helper returns matching middleware array
    const customChain = requireAuthChain();
    expect(customChain).toHaveLength(2);

    // 3. Exceeding per-user rate limit (600/min) returns 429 RATE_LIMITED
    const userRateKey = `ratelimit:id:user:${normalizeIdentifier(user.id)}`;
    await redis.set(userRateKey, '600', 'EX', 60);

    const rateLimitedRes = await request(app)
      .get('/api/v1/test-chain')
      .set('Authorization', `Bearer ${validJwt}`)
      .set('X-Forwarded-For', '203.0.113.203, 162.158.0.1, 10.0.0.1');

    expect(rateLimitedRes.status).toBe(429);
    expect(rateLimitedRes.body.error.code).toBe('RATE_LIMITED');

    await redis.del(userRateKey);
  });

  describe('14. POST /api/v1/auth/password-reset/check (Decision 0026)', () => {
    it('14.1 valid token returns 200 and the token still works afterwards on confirm', async () => {
      const { user } = await createTestUserWithSessions();
      const app = createTestApp();
      const clientIp = '203.0.113.210';
      const xff = `${clientIp}, 162.158.0.1, 10.0.0.1`;

      logChunks = [];

      await request(app)
        .post('/api/v1/auth/password-reset/request')
        .set('X-Forwarded-For', xff)
        .send({ email: user.email });

      const rawToken = emailQueue.capturedJobs[0].token;

      // 1. Check validity: 200 { data: { valid: true } }
      const checkRes = await request(app)
        .post('/api/v1/auth/password-reset/check')
        .set('X-Forwarded-For', xff)
        .send({ token: rawToken });

      expect(checkRes.status).toBe(200);
      expect(checkRes.body).toEqual({
        data: {
          valid: true,
        },
      });
      expect(checkRes.headers['cache-control']).toBe('no-store');
      expect((checkRes.body.data as Record<string, unknown>).user).toBeUndefined();
      expect((checkRes.body.data as Record<string, unknown>).email).toBeUndefined();

      // Check does not log the secret token
      const fullLogs = logChunks.join('\n');
      expect(fullLogs).not.toContain(rawToken);

      // 2. Token must still be valid and consumable on confirm
      const confirmRes = await request(app)
        .post('/api/v1/auth/password-reset/confirm')
        .set('X-Forwarded-For', xff)
        .send({ token: rawToken, password: 'ValidNewPassword123!' });

      expect(confirmRes.status).toBe(200);
      expect(confirmRes.body.data.message).toBe('Password has been reset');
    });

    it('14.2 used token returns 410', async () => {
      const { user } = await createTestUserWithSessions();
      const app = createTestApp();
      const clientIp = '203.0.113.211';
      const xff = `${clientIp}, 162.158.0.1, 10.0.0.1`;

      await request(app)
        .post('/api/v1/auth/password-reset/request')
        .set('X-Forwarded-For', xff)
        .send({ email: user.email });

      const rawToken = emailQueue.capturedJobs[0].token;

      // Consume the token via confirm
      await request(app)
        .post('/api/v1/auth/password-reset/confirm')
        .set('X-Forwarded-For', xff)
        .send({ token: rawToken, password: 'FirstChangePassword123!' });

      // Checking the used token returns 410
      const checkRes = await request(app)
        .post('/api/v1/auth/password-reset/check')
        .set('X-Forwarded-For', xff)
        .send({ token: rawToken });

      expect(checkRes.status).toBe(410);
      expect(checkRes.body).toEqual({
        error: {
          code: 'TOKEN_USED',
          message: 'This link is no longer valid',
        },
      });
    });

    it('14.3 expired token returns 410', async () => {
      const { user } = await createTestUserWithSessions();
      const app = createTestApp();
      const clientIp = '203.0.113.212';
      const xff = `${clientIp}, 162.158.0.1, 10.0.0.1`;

      const rawToken = newSecretToken();
      const tokenHash = hashToken(rawToken);

      await db.oneTimeToken.create({
        data: {
          id: nanoid(),
          userId: user.id,
          type: 'RESET',
          tokenHash,
          expiresAt: new Date(Date.now() - 5000), // expired 5 seconds ago
          usedAt: null,
        },
      });

      const checkRes = await request(app)
        .post('/api/v1/auth/password-reset/check')
        .set('X-Forwarded-For', xff)
        .send({ token: rawToken });

      expect(checkRes.status).toBe(410);
      expect(checkRes.body).toEqual({
        error: {
          code: 'TOKEN_USED',
          message: 'This link is no longer valid',
        },
      });
    });

    it('14.4 unknown token returns 410', async () => {
      const app = createTestApp();
      const clientIp = '203.0.113.213';
      const xff = `${clientIp}, 162.158.0.1, 10.0.0.1`;

      const unknownToken = newSecretToken();

      const checkRes = await request(app)
        .post('/api/v1/auth/password-reset/check')
        .set('X-Forwarded-For', xff)
        .send({ token: unknownToken });

      expect(checkRes.status).toBe(410);
      expect(checkRes.body).toEqual({
        error: {
          code: 'TOKEN_USED',
          message: 'This link is no longer valid',
        },
      });
    });

    it('14.5 a magic-type or verify-type token returns 410', async () => {
      const { user } = await createTestUserWithSessions();
      const app = createTestApp();
      const clientIp = '203.0.113.214';
      const xff = `${clientIp}, 162.158.0.1, 10.0.0.1`;

      // 1. MAGIC token
      const magicToken = newSecretToken();
      await db.oneTimeToken.create({
        data: {
          id: nanoid(),
          userId: user.id,
          type: 'MAGIC',
          tokenHash: hashToken(magicToken),
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
          usedAt: null,
        },
      });

      const magicCheckRes = await request(app)
        .post('/api/v1/auth/password-reset/check')
        .set('X-Forwarded-For', xff)
        .send({ token: magicToken });

      expect(magicCheckRes.status).toBe(410);
      expect(magicCheckRes.body.error.code).toBe('TOKEN_USED');

      // 2. VERIFY_EMAIL token
      const verifyToken = newSecretToken();
      await db.oneTimeToken.create({
        data: {
          id: nanoid(),
          userId: user.id,
          type: 'VERIFY_EMAIL',
          tokenHash: hashToken(verifyToken),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          usedAt: null,
        },
      });

      const verifyCheckRes = await request(app)
        .post('/api/v1/auth/password-reset/check')
        .set('X-Forwarded-For', xff)
        .send({ token: verifyToken });

      expect(verifyCheckRes.status).toBe(410);
      expect(verifyCheckRes.body.error.code).toBe('TOKEN_USED');
    });

    it('14.6 bad shape returns 400', async () => {
      const app = createTestApp();
      const uniqueOctet = Math.floor(Math.random() * 200) + 10;
      const clientIp = `203.0.113.${uniqueOctet}`;
      const xff = `${clientIp}, 162.158.0.1, 10.0.0.1`;

      const badPayloads = [
        { desc: 'token with spaces', body: { token: 'token with spaces' } },
        { desc: 'token with invalid characters', body: { token: 'token!@#$%^&*' } },
        { desc: 'token > 128 characters', body: { token: 'a'.repeat(129) } },
        { desc: 'empty token', body: { token: '' } },
        { desc: 'numeric token', body: { token: 12345 } },
        { desc: 'array token', body: { token: ['token123'] } },
        { desc: 'missing token', body: {} },
        { desc: 'extra field', body: { token: 'validtoken123', extraField: 'evil' } },
      ];

      try {
        for (const p of badPayloads) {
          const res = await request(app)
            .post('/api/v1/auth/password-reset/check')
            .set('X-Forwarded-For', xff)
            .send(p.body);

          expect(res.status).toBe(400);
          expect(res.body.error.code).toBe('VALIDATION_ERROR');
        }
      } finally {
        await redis.del(`ratelimit:ip:password_reset_check:${clientIp}`);
      }
    });

    it('14.7 calling check twice does not consume the token', async () => {
      const { user } = await createTestUserWithSessions();
      const app = createTestApp();
      const clientIp = '203.0.113.216';
      const xff = `${clientIp}, 162.158.0.1, 10.0.0.1`;

      await request(app)
        .post('/api/v1/auth/password-reset/request')
        .set('X-Forwarded-For', xff)
        .send({ email: user.email });

      const rawToken = emailQueue.capturedJobs[0].token;

      // Call 1: 200
      const firstRes = await request(app)
        .post('/api/v1/auth/password-reset/check')
        .set('X-Forwarded-For', xff)
        .send({ token: rawToken });
      expect(firstRes.status).toBe(200);

      // Call 2: 200
      const secondRes = await request(app)
        .post('/api/v1/auth/password-reset/check')
        .set('X-Forwarded-For', xff)
        .send({ token: rawToken });
      expect(secondRes.status).toBe(200);

      // Verify token in DB is still untouched (usedAt is null)
      const tokenRecord = await db.oneTimeToken.findUnique({
        where: { tokenHash: hashToken(rawToken) },
      });
      expect(tokenRecord).not.toBeNull();
      expect(tokenRecord!.usedAt).toBeNull();
    });

    it('14.8 rate limit returns 429', async () => {
      const app = createTestApp();
      const clientIp = '203.0.113.217';
      const xff = `${clientIp}, 162.158.0.1, 10.0.0.1`;
      const rateLimitKey = `ratelimit:ip:password_reset_check:${clientIp}`;

      try {
        // Preset rate limit counter to threshold (20)
        await redis.set(rateLimitKey, '20', 'EX', 3600);

        const res = await request(app)
          .post('/api/v1/auth/password-reset/check')
          .set('X-Forwarded-For', xff)
          .send({ token: 'validtoken123' });

        expect(res.status).toBe(429);
        expect(res.body.error.code).toBe('RATE_LIMITED');
        expect(res.headers['retry-after']).toBeDefined();
      } finally {
        await redis.del(rateLimitKey);
      }
    });

    it('14.9 limiter failure returns 503', async () => {
      const app = createTestApp();
      const clientIp = '203.0.113.218';
      const xff = `${clientIp}, 162.158.0.1, 10.0.0.1`;

      const originalEval = redis.eval.bind(redis);
      try {
        vi.spyOn(redis, 'eval').mockRejectedValue(new Error('Simulated Redis outage'));

        const res = await request(app)
          .post('/api/v1/auth/password-reset/check')
          .set('X-Forwarded-For', xff)
          .send({ token: 'validtoken123' });

        expect(res.status).toBe(503);
        expect(res.body.error.code).toBe('INTERNAL');
        expect(res.body.error.message).toBe('Service temporarily unavailable');
      } finally {
        vi.restoreAllMocks();
        redis.eval = originalEval;
      }
    });
  });
});
