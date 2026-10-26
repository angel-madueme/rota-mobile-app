import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import jwt from 'jsonwebtoken';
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
import { requireAuth } from '../src/middleware/auth.js';
import { perUserRateLimit } from '../src/middleware/rateLimit.js';
import { normalizeIdentifier } from '../src/lib/rateLimit.js';
import {
  signAccessToken,
  newSecretToken,
  hashToken,
} from '../src/lib/tokens.js';
import { hashPassword } from '../src/lib/password.js';
import { createLogger, REDACTED_PATHS, sanitizeUrl } from '../src/lib/logger.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { requestIdMiddleware } from '../src/middleware/requestId.js';
import { config, DEV_JWT_ACCESS_SECRET_PLACEHOLDER } from '../src/config/env.js';

describe('Auth Phase 6: Auth Middleware, Logout, Logout-all, and Per-user Rate Limit Tests', () => {
  const db = getGlobal('write');
  const redis = getRedis();

  let authService: AuthService;
  let logChunks: string[] = [];
  const testUserIds: string[] = [];
  const testSessionIds: string[] = [];

  const secret = config.JWT_ACCESS_SECRET || DEV_JWT_ACCESS_SECRET_PLACEHOLDER;

  function createTestApp(options?: {
    customAuthService?: AuthService;
    customRedis?: Redis;
    customSecret?: string;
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

    // Throwaway protected route for testing requireAuth and perUserRateLimit
    // (PRD does not define GET /users/me or GET /auth/me yet; scope discipline)
    const authMw = requireAuth({
      redisClient: options?.customRedis,
      secret: options?.customSecret,
    });

    app.get(
      '/api/v1/test-protected',
      authMw,
      perUserRateLimit,
      (req, res) => {
        res.status(200).json({
          data: {
            auth: req.auth,
            message: 'Access granted',
          },
        });
      },
    );

    const service = options?.customAuthService ?? authService;
    app.use('/api/v1/auth', createAuthRouter(service, authMw));
    app.use(errorHandler);

    return app;
  }

  beforeAll(async () => {
    authService = new AuthService();
  });

  beforeEach(() => {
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

  // Helper to create test user and active session in real PostgreSQL
  async function createFixtureUserWithSessions(sessionCount = 1) {
    const userId = `usr_${nanoid(16)}`;
    testUserIds.push(userId);
    const email = `phase6_${nanoid(8)}@example.com`;
    const passwordHash = await hashPassword('Phase6Password123!');
    const now = new Date();

    const user = await db.user.create({
      data: {
        id: userId,
        email,
        passwordHash,
        emailVerifiedAt: now,
      },
    });

    const sessions = [];
    for (let i = 0; i < sessionCount; i++) {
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

      const accessToken = signAccessToken({
        sub: userId,
        sid: sessionId,
      });

      sessions.push({
        session,
        rawRefreshToken,
        refreshToken,
        accessToken,
      });
    }

    return { user, sessions };
  }

  // 1. Valid access token passes through requireAuth and sets req.auth
  it('1. valid access token passes through requireAuth and populates req.auth', async () => {
    const { sessions } = await createFixtureUserWithSessions(1);
    const token = sessions[0].accessToken;
    const app = createTestApp();

    const res = await request(app)
      .get('/api/v1/test-protected')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Forwarded-For', '203.0.113.161, 162.158.0.1, 10.0.0.1');

    expect(res.status).toBe(200);
    expect(res.body.data).toBeDefined();
    expect(res.body.data.message).toBe('Access granted');
    expect(res.body.data.auth).toEqual({
      userId: sessions[0].session.userId,
      sessionId: sessions[0].session.id,
    });
  });

  // 2. Missing, malformed, expired, wrong secret, and alg: none tokens all return generic 401 UNAUTHENTICATED
  it('2. missing Authorization header returns generic 401 UNAUTHENTICATED', async () => {
    const app = createTestApp();

    const res = await request(app)
      .get('/api/v1/test-protected')
      .set('X-Forwarded-For', '203.0.113.162, 162.158.0.1, 10.0.0.1');

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Authentication required',
      },
    });
  });

  it('3. malformed Authorization headers return generic 401 UNAUTHENTICATED', async () => {
    const app = createTestApp();

    // Not Bearer scheme
    const basicRes = await request(app)
      .get('/api/v1/test-protected')
      .set('Authorization', 'Basic dXNlcjpwYXNz')
      .set('X-Forwarded-For', '203.0.113.163, 162.158.0.1, 10.0.0.1');

    expect(basicRes.status).toBe(401);
    expect(basicRes.body.error.code).toBe('UNAUTHENTICATED');

    // Empty Bearer token
    const emptyRes = await request(app)
      .get('/api/v1/test-protected')
      .set('Authorization', 'Bearer    ')
      .set('X-Forwarded-For', '203.0.113.163, 162.158.0.1, 10.0.0.1');

    expect(emptyRes.status).toBe(401);
    expect(emptyRes.body.error.code).toBe('UNAUTHENTICATED');

    // Invalid JWT structure
    const junkRes = await request(app)
      .get('/api/v1/test-protected')
      .set('Authorization', 'Bearer not-a-valid-jwt-token')
      .set('X-Forwarded-For', '203.0.113.163, 162.158.0.1, 10.0.0.1');

    expect(junkRes.status).toBe(401);
    expect(junkRes.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('4. expired access token returns generic 401 UNAUTHENTICATED', async () => {
    const { sessions } = await createFixtureUserWithSessions(1);
    const app = createTestApp();

    // Expired JWT (expiresIn: '-1s')
    const expiredToken = jwt.sign(
      { sub: sessions[0].session.userId, sid: sessions[0].session.id },
      secret,
      { algorithm: 'HS256', expiresIn: '-1s' },
    );

    const res = await request(app)
      .get('/api/v1/test-protected')
      .set('Authorization', `Bearer ${expiredToken}`)
      .set('X-Forwarded-For', '203.0.113.164, 162.158.0.1, 10.0.0.1');

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Invalid or expired access token',
      },
    });
  });

  it('5. token signed with wrong secret returns generic 401 UNAUTHENTICATED', async () => {
    const { sessions } = await createFixtureUserWithSessions(1);
    const app = createTestApp();

    const wrongSecret = 'this_is_a_completely_wrong_secret_32_chars_long!';
    const wronglySignedToken = jwt.sign(
      { sub: sessions[0].session.userId, sid: sessions[0].session.id },
      wrongSecret,
      { algorithm: 'HS256', expiresIn: '15m' },
    );

    const res = await request(app)
      .get('/api/v1/test-protected')
      .set('Authorization', `Bearer ${wronglySignedToken}`)
      .set('X-Forwarded-For', '203.0.113.165, 162.158.0.1, 10.0.0.1');

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Invalid or expired access token',
      },
    });
  });

  it('6. alg: none token is strictly rejected with generic 401 UNAUTHENTICATED', async () => {
    const { sessions } = await createFixtureUserWithSessions(1);
    const app = createTestApp();

    // Construct an unsigned alg: none token
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ sub: sessions[0].session.userId, sid: sessions[0].session.id }),
    ).toString('base64url');
    const algNoneToken = `${header}.${payload}.`;

    const res = await request(app)
      .get('/api/v1/test-protected')
      .set('Authorization', `Bearer ${algNoneToken}`)
      .set('X-Forwarded-For', '203.0.113.166, 162.158.0.1, 10.0.0.1');

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Invalid or expired access token',
      },
    });
  });

  // 3. Token whose session id is in the Redis revocation set is rejected with 401 UNAUTHENTICATED
  it('7. token whose session id is in Redis revocation set is rejected with 401 UNAUTHENTICATED', async () => {
    const { sessions } = await createFixtureUserWithSessions(1);
    const session = sessions[0].session;
    const token = sessions[0].accessToken;
    const app = createTestApp();

    // Mark session revoked in Redis
    const revocationKey = `${REVOKED_SESSION_KEY_PREFIX}${session.id}`;
    await redis.set(revocationKey, '1', 'EX', REVOKED_SESSION_TTL_SECONDS);

    const res = await request(app)
      .get('/api/v1/test-protected')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Forwarded-For', '203.0.113.167, 162.158.0.1, 10.0.0.1');

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Session has been revoked',
      },
    });
  });

  // 4. POST /auth/logout revokes session in DB and writes to Redis; idempotent
  it('8. POST /auth/logout revokes session in database, writes to Redis, leaves other sessions intact, and is idempotent', async () => {
    const { sessions } = await createFixtureUserWithSessions(2);
    const session1 = sessions[0].session;
    const session2 = sessions[1].session;
    const token1 = sessions[0].accessToken;
    const app = createTestApp();

    // 1. First logout call for session1
    const res1 = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Forwarded-For', '203.0.113.168, 162.158.0.1, 10.0.0.1');

    expect(res1.status).toBe(200);
    expect(res1.body).toEqual({
      data: {
        message: 'Logged out',
      },
    });
    expect(res1.headers['cache-control']).toBe('no-store');

    // 2. Verify database state: session1 is revoked, session2 is active
    const dbSession1 = await db.authSession.findUnique({ where: { id: session1.id } });
    expect(dbSession1?.revokedAt).not.toBeNull();

    const dbSession2 = await db.authSession.findUnique({ where: { id: session2.id } });
    expect(dbSession2?.revokedAt).toBeNull();

    // Verify session1 unused refresh tokens marked usedAt
    const dbTokens1 = await db.refreshToken.findMany({ where: { sessionId: session1.id } });
    expect(dbTokens1.every((t) => t.usedAt !== null)).toBe(true);

    // Verify session2 refresh tokens still unused
    const dbTokens2 = await db.refreshToken.findMany({ where: { sessionId: session2.id } });
    expect(dbTokens2.some((t) => t.usedAt === null)).toBe(true);

    // 3. Verify Redis revocation key written with correct TTL
    const redisVal = await redis.get(`${REVOKED_SESSION_KEY_PREFIX}${session1.id}`);
    expect(redisVal).toBe('1');
    const ttl = await redis.ttl(`${REVOKED_SESSION_KEY_PREFIX}${session1.id}`);
    expect(ttl).toBeGreaterThan(900);
    expect(ttl).toBeLessThanOrEqual(REVOKED_SESSION_TTL_SECONDS);

    // 4. Subsequent call directly on revokeSession helper is idempotent (does not error)
    await expect(authService.revokeSession(session1.id)).resolves.not.toThrow();

    // 5. Subsequent request with the now-revoked session token is rejected with 401
    const resAfter = await request(app)
      .get('/api/v1/test-protected')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Forwarded-For', '203.0.113.168, 162.158.0.1, 10.0.0.1');

    expect(resAfter.status).toBe(401);
    expect(resAfter.body.error.code).toBe('UNAUTHENTICATED');

    // 6. Session2 still works normally
    const resSession2 = await request(app)
      .get('/api/v1/test-protected')
      .set('Authorization', `Bearer ${sessions[1].accessToken}`)
      .set('X-Forwarded-For', '203.0.113.168, 162.158.0.1, 10.0.0.1');

    expect(resSession2.status).toBe(200);
  });

  // 5. POST /auth/logout-all revokes all user sessions in DB, writes to Redis with proper TTL, and rejects all tokens
  it('9. POST /auth/logout-all revokes all user sessions in database, writes each to Redis with proper TTL, and rejects all old access tokens', async () => {
    const { sessions, user } = await createFixtureUserWithSessions(3);
    const token1 = sessions[0].accessToken;
    const token2 = sessions[1].accessToken;
    const token3 = sessions[2].accessToken;
    const app = createTestApp();

    const res = await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Forwarded-For', '203.0.113.169, 162.158.0.1, 10.0.0.1');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: {
        message: 'Logged out of all devices',
      },
    });
    expect(res.headers['cache-control']).toBe('no-store');

    // Verify all sessions revoked in DB
    const userSessions = await db.authSession.findMany({ where: { userId: user.id } });
    expect(userSessions.length).toBe(3);
    expect(userSessions.every((s) => s.revokedAt !== null)).toBe(true);

    // Verify all refresh tokens marked used
    const userTokens = await db.refreshToken.findMany({
      where: { session: { userId: user.id } },
    });
    expect(userTokens.every((t) => t.usedAt !== null)).toBe(true);

    // Verify each session ID has a Redis revocation key with TTL between 900 and 960s
    for (const s of sessions) {
      const key = `${REVOKED_SESSION_KEY_PREFIX}${s.session.id}`;
      const val = await redis.get(key);
      expect(val).toBe('1');
      const ttl = await redis.ttl(key);
      expect(ttl).toBeGreaterThan(900);
      expect(ttl).toBeLessThanOrEqual(REVOKED_SESSION_TTL_SECONDS);
    }

    // Verify all 3 access tokens are immediately rejected on next request
    for (const t of [token1, token2, token3]) {
      const checkRes = await request(app)
        .get('/api/v1/test-protected')
        .set('Authorization', `Bearer ${t}`)
        .set('X-Forwarded-For', '203.0.113.169, 162.158.0.1, 10.0.0.1');

      expect(checkRes.status).toBe(401);
      expect(checkRes.body).toEqual({
        error: {
          code: 'UNAUTHENTICATED',
          message: 'Session has been revoked',
        },
      });
    }
  });

  // 6. When Redis is down or unreachable, middleware accepts valid token and logs DEGRADED_AUTH (no token in log)
  it('10. when Redis is unreachable, requireAuth fails open for valid JWT, logs DEGRADED_AUTH warning, and never logs tokens', async () => {
    const { sessions } = await createFixtureUserWithSessions(1);
    const token = sessions[0].accessToken;

    // Custom failing Redis client
    const failingRedis = {
      get: async () => {
        throw new Error('Connection refused by Redis server');
      },
    } as unknown as Redis;

    const app = createTestApp({ customRedis: failingRedis });

    const res = await request(app)
      .get('/api/v1/test-protected')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Forwarded-For', '203.0.113.170, 162.158.0.1, 10.0.0.1');

    // Request succeeds because middleware fails open
    expect(res.status).toBe(200);
    expect(res.body.data.message).toBe('Access granted');
    expect(res.body.data.auth.userId).toBe(sessions[0].session.userId);

    // Inspect logs for DEGRADED_AUTH warning
    const degradedLog = logChunks.find((chunk) => chunk.includes('degraded_auth') || chunk.includes('DEGRADED_AUTH'));
    expect(degradedLog).toBeDefined();

    const parsedLog = JSON.parse(degradedLog!);
    expect(parsedLog.event).toBe('degraded_auth');
    expect(parsedLog.sessionId).toBe(sessions[0].session.id);
    expect(parsedLog.error).toBe('Connection refused by Redis server');

    // CRITICAL: Prove the raw token does NOT appear in the log chunk or full log
    for (const chunk of logChunks) {
      expect(chunk.includes(token)).toBe(false);
      expect(chunk.includes(secret)).toBe(false);
    }
  });

  // 7. Per-user rate limit rejects the 601st request in a minute with 429 RATE_LIMITED
  it('11. per-user rate limit permits up to 600 req/min and rejects 601st request with 429 RATE_LIMITED', async () => {
    const { sessions, user } = await createFixtureUserWithSessions(1);
    const token = sessions[0].accessToken;
    const app = createTestApp();

    const rateLimitKey = `ratelimit:id:user:${normalizeIdentifier(user.id)}`;
    // Pre-seed Redis key to 599 with 60s TTL
    await redis.set(rateLimitKey, '599', 'EX', 60);

    // 600th request should be permitted
    const res600 = await request(app)
      .get('/api/v1/test-protected')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Forwarded-For', '203.0.113.171, 162.158.0.1, 10.0.0.1');

    expect(res600.status).toBe(200);
    expect(res600.body.data.message).toBe('Access granted');

    // 601st request should be rejected with 429 RATE_LIMITED
    const res601 = await request(app)
      .get('/api/v1/test-protected')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Forwarded-For', '203.0.113.171, 162.158.0.1, 10.0.0.1');

    expect(res601.status).toBe(429);
    expect(res601.body).toEqual({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests for this account. Please try again later.',
      },
    });
    expect(res601.headers['retry-after']).toBeDefined();
    expect(Number(res601.headers['retry-after'])).toBeGreaterThan(0);

    // Clean up key
    await redis.del(rateLimitKey);
  });
});
