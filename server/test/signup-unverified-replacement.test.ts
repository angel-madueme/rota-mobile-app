import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import { nanoid } from 'nanoid';
import { getGlobal } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { createAuthRouter } from '../src/modules/auth/auth.routes.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { EmailQueue } from '../src/lib/email/queue.js';
import { renderEmailTemplate } from '../src/lib/email/templates.js';
import { hashPassword, verifyPassword } from '../src/lib/password.js';
import { hashToken, newSecretToken, signAccessToken } from '../src/lib/tokens.js';
import { requestIdMiddleware } from '../src/middleware/requestId.js';
import { generalIpRateLimit } from '../src/middleware/rateLimit.js';
import { errorHandler } from '../src/middleware/errorHandler.js';

describe('Phase 16c: Unverified Sign-Up Replacement & Hijack Prevention', () => {
  // Multi-request security scenarios perform real cost-12 bcrypt work. Their
  // explicit 30-second budgets allow CPU contention without mocking password
  // verification or changing the server's transaction deadlines.
  const db = getGlobal('write');
  const redis = getRedis();

  let sentEmails: Array<{ to: string; template: string; token: string }> = [];
  let sentMailPayloads: Array<{ subject: string; text: string; html: string }> = [];
  let authRepo: AuthRepository;
  let testEmailQueue: EmailQueue;
  let authService: AuthService;

  const fakeTransporter = {
    sendMail: async (mailOptions: { subject: string; text: string; html: string }) => {
      sentMailPayloads.push({
        subject: mailOptions.subject,
        text: mailOptions.text,
        html: mailOptions.html,
      });
      return { messageId: 'fake-smtp-id' };
    },
  } as unknown as import('nodemailer').Transporter;

  function createTestApp(service: AuthService = authService) {
    const app = express();
    app.set('trust proxy', 3);
    app.use(requestIdMiddleware);
    app.use(generalIpRateLimit);
    app.use(express.json({ limit: '100kb' }));
    app.use('/api/v1/auth', createAuthRouter(service));
    app.use(errorHandler);
    return app;
  }

  function nextClientIp(): string {
    const octet3 = Math.floor(Math.random() * 200) + 10;
    const octet4 = Math.floor(Math.random() * 200) + 10;
    return `198.51.${octet3}.${octet4}`;
  }

  function xff(ip: string): string {
    return `${ip}, 162.158.1.1, 10.0.1.2`;
  }

  beforeAll(async () => {
    if (redis.status === 'wait') {
      await redis.connect();
    }
  });

  beforeEach(async () => {
    sentEmails = [];
    sentMailPayloads = [];

    await db.refreshToken.deleteMany({
      where: {
        session: {
          user: {
            email: {
              contains: 'test-p16c',
            },
          },
        },
      },
    });
    await db.authSession.deleteMany({
      where: {
        user: {
          email: {
            contains: 'test-p16c',
          },
        },
      },
    });
    await db.oneTimeToken.deleteMany({
      where: {
        user: {
          email: {
            contains: 'test-p16c',
          },
        },
      },
    });
    await db.user.deleteMany({
      where: {
        email: {
          contains: 'test-p16c',
        },
      },
    });

    authRepo = new AuthRepository(db);
    testEmailQueue = new EmailQueue({ transporter: fakeTransporter });
    const originalAdd = testEmailQueue.add.bind(testEmailQueue);
    testEmailQueue.add = async (name, data) => {
      sentEmails.push({ to: data.to, template: data.template, token: data.token });
      return originalAdd(name, data);
    };
    authService = new AuthService(authRepo, testEmailQueue);
  });

  it('prevents pre-verification hijack: newest unverified signup wins, old link fails with 410, victim password works', async () => {
    const app = createTestApp();
    const email = `test-p16c-hijack-${Date.now()}-${nanoid(6)}@example.com`.toLowerCase();
    const attackerPass = 'AttackerPass123!';
    const victimPass = 'VictimPass456!';
    const ip1 = nextClientIp();
    const ip2 = nextClientIp();
    const ip3 = nextClientIp();
    const ip4 = nextClientIp();
    const keysToCleanup = [
      `ratelimit:ip:signup:${ip1}`,
      `ratelimit:ip:signup:${ip2}`,
      `ratelimit:id:signup:${email}`,
      `ratelimit:ip:login:${ip3}`,
      `ratelimit:ip:login:${ip4}`,
      `ratelimit:id:login:${email}`,
      `ratelimit:ip:general:${ip1}`,
      `ratelimit:ip:general:${ip2}`,
      `ratelimit:ip:general:${ip3}`,
      `ratelimit:ip:general:${ip4}`,
    ];

    try {
      // 1. Attacker signs up with password A
      const attackerSignup = await request(app)
        .post('/api/v1/auth/signup')
        .set('X-Forwarded-For', xff(ip1))
        .send({ email, password: attackerPass });
      expect(attackerSignup.status).toBe(200);
      await testEmailQueue.drain();

      expect(sentEmails).toHaveLength(1);
      expect(sentEmails[0].template).toBe('VERIFY_EMAIL');
      const attackerToken = sentEmails[0].token;
      expect(attackerToken.length).toBeGreaterThan(20);

      // 2. Real owner signs up with same email and password V
      sentEmails = [];
      const victimSignup = await request(app)
        .post('/api/v1/auth/signup')
        .set('X-Forwarded-For', xff(ip2))
        .send({ email, password: victimPass });
      expect(victimSignup.status).toBe(200);
      expect(victimSignup.body).toEqual({ data: { message: 'Check your email' } });
      await testEmailQueue.drain();

      // Existing unverified account receives a fresh VERIFY_EMAIL email, not SIGNUP_EXISTING_ACCOUNT
      expect(sentEmails).toHaveLength(1);
      expect(sentEmails[0].template).toBe('VERIFY_EMAIL');
      const victimToken = sentEmails[0].token;
      expect(victimToken).not.toBe(attackerToken);

      // Single user row remains unverified until victim clicks their link; 2 tokens total
      const users = await db.user.findMany({ where: { email } });
      expect(users).toHaveLength(1);
      expect(users[0].emailVerifiedAt).toBeNull();

      const allTokens = await db.oneTimeToken.findMany({
        where: { userId: users[0].id },
      });
      expect(allTokens).toHaveLength(2);
      const attackerDbToken = allTokens.find((t) => t.tokenHash === hashToken(attackerToken));
      const victimDbToken = allTokens.find((t) => t.tokenHash === hashToken(victimToken));
      expect(attackerDbToken?.usedAt).not.toBeNull();
      expect(victimDbToken?.usedAt).toBeNull();

      // 3. Attacker's verification link now returns 410 TOKEN_USED
      const staleVerify = await request(app)
        .post('/api/v1/auth/magic-link/verify')
        .set('X-Forwarded-For', xff(ip3))
        .send({ token: attackerToken });
      expect(staleVerify.status).toBe(410);
      expect(staleVerify.body).toEqual({
        error: {
          code: 'TOKEN_USED',
          message: 'This link is no longer valid',
        },
      });

      // 4. Victim's verification link verifies the account
      const victimVerify = await request(app)
        .post('/api/v1/auth/magic-link/verify')
        .set('X-Forwarded-For', xff(ip3))
        .send({ token: victimToken });
      expect(victimVerify.status).toBe(200);
      expect(victimVerify.body.data.accessToken).toBeDefined();
      expect(victimVerify.body.data.user.email).toBe(email);

      // 5. Verified account accepts password V and rejects password A
      const victimLogin = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', xff(ip3))
        .send({ email, password: victimPass });
      expect(victimLogin.status).toBe(200);
      expect(victimLogin.body.data.accessToken).toBeDefined();

      const attackerLogin = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', xff(ip4))
        .send({ email, password: attackerPass });
      expect(attackerLogin.status).toBe(401);
      expect(attackerLogin.body).toEqual({
        error: {
          code: 'UNAUTHENTICATED',
          message: 'Email or password is incorrect',
        },
      });
    } finally {
      await redis.del(...keysToCleanup);
    }
  }, 30_000);

  it('never changes password or revokes sessions for an existing verified user', async () => {
    const app = createTestApp();
    const email = `test-p16c-verified-${Date.now()}-${nanoid(6)}@example.com`.toLowerCase();
    const originalPass = 'VerifiedOriginal123!';
    const attackerPass = 'HijackAttempt999!';
    const originalHash = await hashPassword(originalPass);

    const user = await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: originalHash,
        emailVerifiedAt: new Date(),
      },
    });

    const sessionId = nanoid();
    await db.authSession.create({
      data: {
        id: sessionId,
        userId: user.id,
        familyId: nanoid(),
        createdAt: new Date(),
        revokedAt: null,
      },
    });
    const rawRefresh = newSecretToken();
    await db.refreshToken.create({
      data: {
        id: nanoid(),
        sessionId,
        tokenHash: hashToken(rawRefresh),
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        usedAt: null,
      },
    });
    const activeAccessToken = signAccessToken({ sub: user.id, sid: sessionId });

    const ip1 = nextClientIp();
    const ip2 = nextClientIp();
    const keysToCleanup = [
      `ratelimit:ip:signup:${ip1}`,
      `ratelimit:id:signup:${email}`,
      `ratelimit:ip:login:${ip1}`,
      `ratelimit:ip:login:${ip2}`,
      `ratelimit:id:login:${email}`,
      `ratelimit:ip:general:${ip1}`,
      `ratelimit:ip:general:${ip2}`,
      `revoked:session:${sessionId}`,
    ];

    try {
      const signupRes = await request(app)
        .post('/api/v1/auth/signup')
        .set('X-Forwarded-For', xff(ip1))
        .send({ email, password: attackerPass });

      expect(signupRes.status).toBe(200);
      expect(signupRes.headers['cache-control']).toBe('no-store');
      expect(signupRes.body).toEqual({ data: { message: 'Check your email' } });
      await testEmailQueue.drain();

      expect(sentEmails).toHaveLength(1);
      expect(sentEmails[0].template).toBe('SIGNUP_EXISTING_ACCOUNT');
      expect(sentEmails[0].token).toBe('');

      const dbUser = await db.user.findUnique({ where: { id: user.id } });
      expect(dbUser!.passwordHash).toBe(originalHash);

      const tokens = await db.oneTimeToken.findMany({ where: { userId: user.id } });
      expect(tokens).toHaveLength(0);

      const session = await db.authSession.findUnique({ where: { id: sessionId } });
      expect(session!.revokedAt).toBeNull();
      expect(await redis.get(`revoked:session:${sessionId}`)).toBeNull();

      // Original password works; attacker password is rejected
      const okLogin = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', xff(ip1))
        .send({ email, password: originalPass });
      expect(okLogin.status).toBe(200);

      const badLogin = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', xff(ip2))
        .send({ email, password: attackerPass });
      expect(badLogin.status).toBe(401);

      // Existing access token remains unrevoked
      const refreshRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('X-Forwarded-For', xff(ip1))
        .send({ refreshToken: rawRefresh });
      expect(refreshRes.status).toBe(200);
      expect(activeAccessToken).toBeDefined();
    } finally {
      await redis.del(...keysToCleanup);
    }
  }, 30_000);

  it('invalidates every outstanding VERIFY_EMAIL and MAGIC token for the unverified account on replacement', async () => {
    const app = createTestApp();
    const email = `test-p16c-tokens-${Date.now()}-${nanoid(6)}@example.com`.toLowerCase();
    const otherEmail = `test-p16c-other-${Date.now()}-${nanoid(6)}@example.com`.toLowerCase();
    const oldPass = 'OldPassword123!';
    const newPass = 'NewPassword456!';

    const user = await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: await hashPassword(oldPass),
        emailVerifiedAt: null,
      },
    });
    const otherUser = await db.user.create({
      data: {
        id: nanoid(),
        email: otherEmail,
        passwordHash: await hashPassword(oldPass),
        emailVerifiedAt: null,
      },
    });

    const verifyRaw1 = newSecretToken();
    const verifyRaw2 = newSecretToken();
    const magicRaw1 = newSecretToken();
    const magicRaw2 = newSecretToken();
    const otherUserToken = newSecretToken();
    const futureVerify = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const futureMagic = new Date(Date.now() + 15 * 60 * 1000);

    await db.oneTimeToken.createMany({
      data: [
        {
          id: nanoid(),
          userId: user.id,
          type: 'VERIFY_EMAIL',
          tokenHash: hashToken(verifyRaw1),
          expiresAt: futureVerify,
          usedAt: null,
        },
        {
          id: nanoid(),
          userId: user.id,
          type: 'VERIFY_EMAIL',
          tokenHash: hashToken(verifyRaw2),
          expiresAt: futureVerify,
          usedAt: null,
        },
        {
          id: nanoid(),
          userId: user.id,
          type: 'MAGIC',
          tokenHash: hashToken(magicRaw1),
          expiresAt: futureMagic,
          usedAt: null,
        },
        {
          id: nanoid(),
          userId: user.id,
          type: 'MAGIC',
          tokenHash: hashToken(magicRaw2),
          expiresAt: futureMagic,
          usedAt: null,
        },
        {
          id: nanoid(),
          userId: otherUser.id,
          type: 'VERIFY_EMAIL',
          tokenHash: hashToken(otherUserToken),
          expiresAt: futureVerify,
          usedAt: null,
        },
      ],
    });

    const ip = nextClientIp();
    const keysToCleanup = [
      `ratelimit:ip:signup:${ip}`,
      `ratelimit:id:signup:${email}`,
      `ratelimit:ip:general:${ip}`,
    ];

    try {
      const res = await request(app)
        .post('/api/v1/auth/signup')
        .set('X-Forwarded-For', xff(ip))
        .send({ email, password: newPass });
      expect(res.status).toBe(200);
      await testEmailQueue.drain();

      expect(sentEmails).toHaveLength(1);
      expect(sentEmails[0].template).toBe('VERIFY_EMAIL');
      const freshToken = sentEmails[0].token;

      // All 4 older tokens are invalidated; only the fresh token is unused
      const userTokens = await db.oneTimeToken.findMany({ where: { userId: user.id } });
      expect(userTokens).toHaveLength(5);
      const unusedTokens = userTokens.filter((t) => t.usedAt === null);
      expect(unusedTokens).toHaveLength(1);
      expect(unusedTokens[0].tokenHash).toBe(hashToken(freshToken));

      // Unrelated user's token was untouched
      const otherDbToken = await db.oneTimeToken.findUnique({
        where: { tokenHash: hashToken(otherUserToken) },
      });
      expect(otherDbToken!.usedAt).toBeNull();

      // Every old VERIFY_EMAIL and MAGIC link returns 410 TOKEN_USED
      for (const oldRaw of [verifyRaw1, verifyRaw2, magicRaw1, magicRaw2]) {
        const oldVerify = await request(app)
          .post('/api/v1/auth/magic-link/verify')
          .set('X-Forwarded-For', xff(ip))
          .send({ token: oldRaw });
        expect(oldVerify.status).toBe(410);
        expect(oldVerify.body).toEqual({
          error: {
            code: 'TOKEN_USED',
            message: 'This link is no longer valid',
          },
        });
      }

      // Fresh token succeeds
      const freshVerify = await request(app)
        .post('/api/v1/auth/magic-link/verify')
        .set('X-Forwarded-For', xff(ip))
        .send({ token: freshToken });
      expect(freshVerify.status).toBe(200);
      expect(freshVerify.body.data.accessToken).toBeDefined();
    } finally {
      await redis.del(...keysToCleanup);
    }
  }, 30_000);

  it('revokes all sessions and refresh tokens of an unverified account on replacement', async () => {
    const app = createTestApp();
    const email = `test-p16c-sessions-${Date.now()}-${nanoid(6)}@example.com`.toLowerCase();

    const user = await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: await hashPassword('InitialPass123!'),
        emailVerifiedAt: null,
      },
    });

    const sessionId1 = nanoid();
    const sessionId2 = nanoid();
    const refreshRaw1 = newSecretToken();
    const refreshRaw2 = newSecretToken();
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    await db.authSession.createMany({
      data: [
        { id: sessionId1, userId: user.id, familyId: nanoid(), createdAt: new Date(), revokedAt: null },
        { id: sessionId2, userId: user.id, familyId: nanoid(), createdAt: new Date(), revokedAt: null },
      ],
    });
    await db.refreshToken.createMany({
      data: [
        { id: nanoid(), sessionId: sessionId1, tokenHash: hashToken(refreshRaw1), expiresAt, usedAt: null },
        { id: nanoid(), sessionId: sessionId2, tokenHash: hashToken(refreshRaw2), expiresAt, usedAt: null },
      ],
    });

    const accessToken1 = signAccessToken({ sub: user.id, sid: sessionId1 });
    const accessToken2 = signAccessToken({ sub: user.id, sid: sessionId2 });

    const ip = nextClientIp();
    const keysToCleanup = [
      `ratelimit:ip:signup:${ip}`,
      `ratelimit:id:signup:${email}`,
      `ratelimit:ip:general:${ip}`,
      `ratelimit:id:user:${user.id}`,
      `revoked:session:${sessionId1}`,
      `revoked:session:${sessionId2}`,
    ];

    try {
      const res = await request(app)
        .post('/api/v1/auth/signup')
        .set('X-Forwarded-For', xff(ip))
        .send({ email, password: 'ReplacedPass456!' });
      expect(res.status).toBe(200);
      await testEmailQueue.drain();

      // DB sessions and refresh tokens are revoked/used
      const sessions = await db.authSession.findMany({ where: { userId: user.id } });
      expect(sessions).toHaveLength(2);
      expect(sessions.every((s) => s.revokedAt !== null)).toBe(true);

      const refreshTokens = await db.refreshToken.findMany({
        where: { session: { userId: user.id } },
      });
      expect(refreshTokens).toHaveLength(2);
      expect(refreshTokens.every((t) => t.usedAt !== null)).toBe(true);

      // Redis revocation entries exist for both sessions
      expect(await redis.get(`revoked:session:${sessionId1}`)).toBe('1');
      expect(await redis.get(`revoked:session:${sessionId2}`)).toBe('1');

      // Existing access tokens are rejected immediately
      for (const accessToken of [accessToken1, accessToken2]) {
        const logoutRes = await request(app)
          .post('/api/v1/auth/logout')
          .set('X-Forwarded-For', xff(ip))
          .set('Authorization', `Bearer ${accessToken}`);
        expect(logoutRes.status).toBe(401);
        expect(logoutRes.body.error.code).toBe('UNAUTHENTICATED');
      }

      // Existing refresh tokens fail
      for (const refreshToken of [refreshRaw1, refreshRaw2]) {
        const refreshRes = await request(app)
          .post('/api/v1/auth/refresh')
          .set('X-Forwarded-For', xff(ip))
          .send({ refreshToken });
        expect(refreshRes.status).toBe(401);
        expect(refreshRes.body.error.code).toBe('UNAUTHENTICATED');
      }
    } finally {
      await redis.del(...keysToCleanup);
    }
  }, 30_000);

  it('returns identical status and body shape for (a) brand-new email, (b) existing unverified email, and (c) existing verified email', async () => {
    const app = createTestApp();
    const newEmail = `test-p16c-shape-a-${Date.now()}-${nanoid(6)}@example.com`.toLowerCase();
    const unverifiedEmail = `test-p16c-shape-b-${Date.now()}-${nanoid(6)}@example.com`.toLowerCase();
    const verifiedEmail = `test-p16c-shape-c-${Date.now()}-${nanoid(6)}@example.com`.toLowerCase();

    await db.user.create({
      data: {
        id: nanoid(),
        email: unverifiedEmail,
        passwordHash: await hashPassword('InitialPass123!'),
        emailVerifiedAt: null,
      },
    });
    await db.user.create({
      data: {
        id: nanoid(),
        email: verifiedEmail,
        passwordHash: await hashPassword('InitialPass123!'),
        emailVerifiedAt: new Date(),
      },
    });

    const ipA = nextClientIp();
    const ipB = nextClientIp();
    const ipC = nextClientIp();
    const keysToCleanup = [
      `ratelimit:ip:signup:${ipA}`,
      `ratelimit:ip:signup:${ipB}`,
      `ratelimit:ip:signup:${ipC}`,
      `ratelimit:id:signup:${newEmail}`,
      `ratelimit:id:signup:${unverifiedEmail}`,
      `ratelimit:id:signup:${verifiedEmail}`,
      `ratelimit:ip:general:${ipA}`,
      `ratelimit:ip:general:${ipB}`,
      `ratelimit:ip:general:${ipC}`,
    ];

    try {
      const resA = await request(app)
        .post('/api/v1/auth/signup')
        .set('X-Forwarded-For', xff(ipA))
        .send({ email: newEmail, password: 'ValidPassword123!' });
      const resB = await request(app)
        .post('/api/v1/auth/signup')
        .set('X-Forwarded-For', xff(ipB))
        .send({ email: unverifiedEmail, password: 'ValidPassword456!' });
      const resC = await request(app)
        .post('/api/v1/auth/signup')
        .set('X-Forwarded-For', xff(ipC))
        .send({ email: verifiedEmail, password: 'ValidPassword789!' });

      await testEmailQueue.drain();

      for (const res of [resA, resB, resC]) {
        expect(res.status).toBe(200);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.headers['x-request-id']).toBeDefined();
        expect(res.body).toEqual({
          data: {
            message: 'Check your email',
          },
        });
      }
      expect(resB.body).toEqual(resA.body);
      expect(resC.body).toEqual(resA.body);
    } finally {
      await redis.del(...keysToCleanup);
    }
  }, 30_000);

  it('rolls back atomically if creating the new verification token fails during replacement', async () => {
    const email = `test-p16c-atomicity-${Date.now()}-${nanoid(6)}@example.com`.toLowerCase();
    const oldPass = 'AtomicOldPass123!';
    const newPass = 'AtomicNewPass456!';
    const oldHash = await hashPassword(oldPass);

    const user = await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: oldHash,
        emailVerifiedAt: null,
      },
    });

    const oldVerifyRaw = newSecretToken();
    const oldMagicRaw = newSecretToken();
    const sessionId = nanoid();
    const refreshRaw = newSecretToken();

    await db.oneTimeToken.createMany({
      data: [
        {
          id: nanoid(),
          userId: user.id,
          type: 'VERIFY_EMAIL',
          tokenHash: hashToken(oldVerifyRaw),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          usedAt: null,
        },
        {
          id: nanoid(),
          userId: user.id,
          type: 'MAGIC',
          tokenHash: hashToken(oldMagicRaw),
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
          usedAt: null,
        },
      ],
    });

    await db.authSession.create({
      data: {
        id: sessionId,
        userId: user.id,
        familyId: nanoid(),
        createdAt: new Date(),
        revokedAt: null,
      },
    });
    await db.refreshToken.create({
      data: {
        id: nanoid(),
        sessionId,
        tokenHash: hashToken(refreshRaw),
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        usedAt: null,
      },
    });

    const failingRepo = new AuthRepository(db);
    vi.spyOn(failingRepo, 'createVerificationToken').mockRejectedValueOnce(
      new Error('Simulated token creation failure'),
    );
    const serviceWithFailure = new AuthService(failingRepo, testEmailQueue);
    const customApp = createTestApp(serviceWithFailure);

    const ip = nextClientIp();
    const keysToCleanup = [
      `ratelimit:ip:signup:${ip}`,
      `ratelimit:id:signup:${email}`,
      `ratelimit:ip:general:${ip}`,
      `revoked:session:${sessionId}`,
    ];

    try {
      const failedRes = await request(customApp)
        .post('/api/v1/auth/signup')
        .set('X-Forwarded-For', xff(ip))
        .send({ email, password: newPass });

      expect(failedRes.status).toBe(500);
      await testEmailQueue.drain();

      // No replacement email queued and no Redis session revocation written
      expect(sentEmails).toHaveLength(0);
      expect(await redis.get(`revoked:session:${sessionId}`)).toBeNull();

      // Password hash and emailVerifiedAt rolled back completely
      const dbUser = await db.user.findUnique({ where: { id: user.id } });
      expect(dbUser!.passwordHash).toBe(oldHash);
      expect(await verifyPassword(oldPass, dbUser!.passwordHash!)).toBe(true);
      expect(await verifyPassword(newPass, dbUser!.passwordHash!)).toBe(false);
      expect(dbUser!.emailVerifiedAt).toBeNull();

      // Both old tokens remain unused (rollback preserved them)
      const tokensAfterFailure = await db.oneTimeToken.findMany({ where: { userId: user.id } });
      expect(tokensAfterFailure).toHaveLength(2);
      expect(tokensAfterFailure.every((t) => t.usedAt === null)).toBe(true);

      // Session and refresh token remain active
      const sessionAfterFailure = await db.authSession.findUnique({ where: { id: sessionId } });
      expect(sessionAfterFailure!.revokedAt).toBeNull();
      const refreshAfterFailure = await db.refreshToken.findUnique({
        where: { tokenHash: hashToken(refreshRaw) },
      });
      expect(refreshAfterFailure!.usedAt).toBeNull();
    } finally {
      vi.restoreAllMocks();
      await redis.del(...keysToCleanup);
    }
  }, 30_000);

  it('includes the expected ignore notice in both HTML and plain-text VERIFY_EMAIL emails', async () => {
    const expectedLine = 'If you did not sign up for Rota, you can safely ignore this email.';
    const rendered = renderEmailTemplate('VERIFY_EMAIL', 'sample-verify-token', 'https://api.rota.test');

    expect(rendered.text).toContain(expectedLine);
    expect(rendered.html).toContain(expectedLine);

    const dispatched = await testEmailQueue.processJob('VERIFY_EMAIL', {
      to: 'test-p16c-mail@example.com',
      template: 'VERIFY_EMAIL',
      token: 'sample-verify-token',
    });

    expect(dispatched).toBe(true);
    expect(sentMailPayloads).toHaveLength(1);
    expect(sentMailPayloads[0].text).toContain(expectedLine);
    expect(sentMailPayloads[0].html).toContain(expectedLine);
  });

  it(
    'serializes concurrent sign-ups for the same unverified email so only one token and matching password survive',
    async () => {
      const app = createTestApp();
      const email = `test-p16c-concurrent-${Date.now()}-${nanoid(6)}@example.com`.toLowerCase();
      const initialPass = 'InitialOldPass0!';
      const passA = 'ConcurrentPassA1!';
      const passB = 'ConcurrentPassB2!';
      const initialHash = await hashPassword(initialPass);

      const user = await db.user.create({
        data: {
          id: nanoid(),
          email,
          passwordHash: initialHash,
          emailVerifiedAt: null,
        },
      });

      const initialRawToken = newSecretToken();
      await db.oneTimeToken.create({
        data: {
          id: nanoid(),
          userId: user.id,
          type: 'VERIFY_EMAIL',
          tokenHash: hashToken(initialRawToken),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          usedAt: null,
        },
      });

      const ipSet = new Set<string>();
      const pickDistinctIp = (): string => {
        let candidate = nextClientIp();
        while (ipSet.has(candidate)) {
          candidate = nextClientIp();
        }
        ipSet.add(candidate);
        return candidate;
      };
      const ip1 = pickDistinctIp();
      const ip2 = pickDistinctIp();
      const ip3 = pickDistinctIp();
      const ip4 = pickDistinctIp();
      const ip5 = pickDistinctIp();

      const keysToCleanup = [
        `ratelimit:ip:signup:${ip1}`,
        `ratelimit:ip:signup:${ip2}`,
        `ratelimit:id:signup:${email}`,
        `ratelimit:ip:login:${ip4}`,
        `ratelimit:ip:login:${ip5}`,
        `ratelimit:id:login:${email}`,
        `ratelimit:ip:general:${ip1}`,
        `ratelimit:ip:general:${ip2}`,
        `ratelimit:ip:general:${ip3}`,
        `ratelimit:ip:general:${ip4}`,
        `ratelimit:ip:general:${ip5}`,
      ];

      // Capture each request's (tokenHash, passwordHash) pair cleanly without altering DB locking
      const origSignupPersist = authRepo.signupWithVerificationToken.bind(authRepo);
      const persistAttempts: Array<{ tokenHash: string; passwordHash: string }> = [];
      vi.spyOn(authRepo, 'signupWithVerificationToken').mockImplementation(async (params) => {
        persistAttempts.push({
          tokenHash: params.tokenHash,
          passwordHash: params.passwordHash,
        });
        return origSignupPersist(params);
      });

      try {
        const [resA, resB] = await Promise.all([
          request(app)
            .post('/api/v1/auth/signup')
            .set('X-Forwarded-For', xff(ip1))
            .send({ email, password: passA }),
          request(app)
            .post('/api/v1/auth/signup')
            .set('X-Forwarded-For', xff(ip2))
            .send({ email, password: passB }),
        ]);

        expect(resA.status).toBe(200);
        expect(resA.body).toEqual({ data: { message: 'Check your email' } });
        expect(resB.status).toBe(200);
        expect(resB.body).toEqual({ data: { message: 'Check your email' } });
        await testEmailQueue.drain();

        expect(persistAttempts).toHaveLength(2);
        expect(sentEmails).toHaveLength(2);
        expect(sentEmails.every((mail) => mail.template === 'VERIFY_EMAIL')).toBe(true);

        const attemptA = (await verifyPassword(passA, persistAttempts[0].passwordHash))
          ? persistAttempts[0]
          : persistAttempts[1];
        const attemptB = attemptA === persistAttempts[0] ? persistAttempts[1] : persistAttempts[0];
        expect(await verifyPassword(passA, attemptA.passwordHash)).toBe(true);
        expect(await verifyPassword(passB, attemptB.passwordHash)).toBe(true);

        const emailForA = sentEmails.find((mail) => hashToken(mail.token) === attemptA.tokenHash);
        const emailForB = sentEmails.find((mail) => hashToken(mail.token) === attemptB.tokenHash);
        expect(emailForA).toBeDefined();
        expect(emailForB).toBeDefined();

        const usersAfter = await db.user.findMany({ where: { email } });
        expect(usersAfter).toHaveLength(1);
        expect(usersAfter[0].emailVerifiedAt).toBeNull();

        const tokensAfter = await db.oneTimeToken.findMany({
          where: { userId: usersAfter[0].id, type: 'VERIFY_EMAIL' },
        });
        expect(tokensAfter).toHaveLength(3);

        const unusedTokens = tokensAfter.filter((t) => t.usedAt === null);
        const usedTokens = tokensAfter.filter((t) => t.usedAt !== null);
        expect(unusedTokens).toHaveLength(1);
        expect(usedTokens).toHaveLength(2);

        const survivingHash = unusedTokens[0].tokenHash;
        expect([attemptA.tokenHash, attemptB.tokenHash]).toContain(survivingHash);

        const aWon = survivingHash === attemptA.tokenHash;
        const winningPass = aWon ? passA : passB;
        const losingPass = aWon ? passB : passA;
        const winningToken = (aWon ? emailForA : emailForB)!.token;
        const losingToken = (aWon ? emailForB : emailForA)!.token;

        // Stored passwordHash must belong to the same concurrent request whose token survived
        expect(await verifyPassword(winningPass, usersAfter[0].passwordHash!)).toBe(true);
        expect(await verifyPassword(losingPass, usersAfter[0].passwordHash!)).toBe(false);
        expect(await verifyPassword(initialPass, usersAfter[0].passwordHash!)).toBe(false);

        // Prior token and losing concurrent token both fail with 410 TOKEN_USED
        const initialVerify = await request(app)
          .post('/api/v1/auth/magic-link/verify')
          .set('X-Forwarded-For', xff(ip3))
          .send({ token: initialRawToken });
        expect(initialVerify.status).toBe(410);
        expect(initialVerify.body).toEqual({
          error: {
            code: 'TOKEN_USED',
            message: 'This link is no longer valid',
          },
        });

        const losingVerify = await request(app)
          .post('/api/v1/auth/magic-link/verify')
          .set('X-Forwarded-For', xff(ip3))
          .send({ token: losingToken });
        expect(losingVerify.status).toBe(410);
        expect(losingVerify.body).toEqual({
          error: {
            code: 'TOKEN_USED',
            message: 'This link is no longer valid',
          },
        });

        // Winning concurrent token verifies the account cleanly
        const winningVerify = await request(app)
          .post('/api/v1/auth/magic-link/verify')
          .set('X-Forwarded-For', xff(ip3))
          .send({ token: winningToken });
        expect(winningVerify.status).toBe(200);
        expect(winningVerify.body.data.accessToken).toBeDefined();

        // Only the winning concurrent password can log in
        const winningLogin = await request(app)
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', xff(ip4))
          .send({ email, password: winningPass });
        expect(winningLogin.status).toBe(200);
        expect(winningLogin.body.data.accessToken).toBeDefined();

        const losingLogin = await request(app)
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', xff(ip5))
          .send({ email, password: losingPass });
        expect(losingLogin.status).toBe(401);
        expect(losingLogin.body).toEqual({
          error: {
            code: 'UNAUTHENTICATED',
            message: 'Email or password is incorrect',
          },
        });
      } finally {
        vi.restoreAllMocks();
        await redis.del(...keysToCleanup);
      }
    },
    30_000,
  );

  it('keeps verified password and session intact if account verifies right before sign-up acquires row lock', async () => {
    const app = createTestApp();
    const email = `test-p16c-verified-race-${Date.now()}-${nanoid(6)}@example.com`.toLowerCase();
    const ownerPass = 'VerifiedRacePass1!';
    const attackerPass = 'AttackerRacePass2!';
    const ownerHash = await hashPassword(ownerPass);

    const user = await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: ownerHash,
        emailVerifiedAt: null,
      },
    });

    const verifyRaw = newSecretToken();
    await db.oneTimeToken.create({
      data: {
        id: nanoid(),
        userId: user.id,
        type: 'VERIFY_EMAIL',
        tokenHash: hashToken(verifyRaw),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        usedAt: null,
      },
    });

    const ipSignup = nextClientIp();
    const ipVerify = nextClientIp();
    const ipLoginOwner = nextClientIp();
    const ipLoginAttacker = nextClientIp();
    const keysToCleanup = [
      `ratelimit:ip:signup:${ipSignup}`,
      `ratelimit:id:signup:${email}`,
      `ratelimit:ip:login:${ipLoginOwner}`,
      `ratelimit:ip:login:${ipLoginAttacker}`,
      `ratelimit:id:login:${email}`,
      `ratelimit:ip:general:${ipSignup}`,
      `ratelimit:ip:general:${ipVerify}`,
      `ratelimit:ip:general:${ipLoginOwner}`,
      `ratelimit:ip:general:${ipLoginAttacker}`,
    ];

    // Simulate owner completing verification right after signup hashed attackerPass
    // and right before signupWithVerificationToken enters PostgreSQL SELECT ... FOR UPDATE.
    const origSignupPersist = authRepo.signupWithVerificationToken.bind(authRepo);
    let createdSessionId = '';
    vi.spyOn(authRepo, 'signupWithVerificationToken').mockImplementationOnce(async (params) => {
      const verifyRes = await request(app)
        .post('/api/v1/auth/magic-link/verify')
        .set('X-Forwarded-For', xff(ipVerify))
        .send({ token: verifyRaw });
      expect(verifyRes.status).toBe(200);

      const sessions = await db.authSession.findMany({ where: { userId: user.id } });
      expect(sessions).toHaveLength(1);
      createdSessionId = sessions[0].id;
      keysToCleanup.push(`revoked:session:${createdSessionId}`);

      return origSignupPersist(params);
    });

    try {
      const attackerSignup = await request(app)
        .post('/api/v1/auth/signup')
        .set('X-Forwarded-For', xff(ipSignup))
        .send({ email, password: attackerPass });

      expect(attackerSignup.status).toBe(200);
      expect(attackerSignup.body).toEqual({ data: { message: 'Check your email' } });
      await testEmailQueue.drain();

      // Treated as EXISTING_VERIFIED: existing-account notice sent, no verification token added
      expect(sentEmails).toHaveLength(1);
      expect(sentEmails[0].template).toBe('SIGNUP_EXISTING_ACCOUNT');
      expect(sentEmails[0].token).toBe('');

      const dbUser = await db.user.findUnique({ where: { id: user.id } });
      expect(dbUser!.emailVerifiedAt).not.toBeNull();
      expect(dbUser!.passwordHash).toBe(ownerHash);
      expect(await verifyPassword(ownerPass, dbUser!.passwordHash!)).toBe(true);
      expect(await verifyPassword(attackerPass, dbUser!.passwordHash!)).toBe(false);

      const allTokens = await db.oneTimeToken.findMany({ where: { userId: user.id } });
      expect(allTokens).toHaveLength(1);
      expect(allTokens[0].tokenHash).toBe(hashToken(verifyRaw));
      expect(allTokens[0].usedAt).not.toBeNull();

      // Verification session was not revoked
      expect(createdSessionId).not.toBe('');
      const sessionAfter = await db.authSession.findUnique({ where: { id: createdSessionId } });
      expect(sessionAfter!.revokedAt).toBeNull();
      expect(await redis.get(`revoked:session:${createdSessionId}`)).toBeNull();

      // Owner logs in, attacker does not
      const ownerLogin = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', xff(ipLoginOwner))
        .send({ email, password: ownerPass });
      expect(ownerLogin.status).toBe(200);
      expect(ownerLogin.body.data.accessToken).toBeDefined();

      const attackerLogin = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', xff(ipLoginAttacker))
        .send({ email, password: attackerPass });
      expect(attackerLogin.status).toBe(401);
      expect(attackerLogin.body).toEqual({
        error: {
          code: 'UNAUTHENTICATED',
          message: 'Email or password is incorrect',
        },
      });
    } finally {
      vi.restoreAllMocks();
      await redis.del(...keysToCleanup);
    }
  }, 30_000);
});
