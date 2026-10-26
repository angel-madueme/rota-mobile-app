import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { pinoHttp, stdSerializers } from 'pino-http';
import { nanoid } from 'nanoid';
import { getGlobal } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { createAuthRouter } from '../src/modules/auth/auth.routes.js';
import {
  AuthService,
  REVOKED_SESSION_KEY_PREFIX,
  REVOKED_SESSION_TTL_SECONDS,
} from '../src/modules/auth/auth.service.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { hashToken, newSecretToken, verifyAccessToken } from '../src/lib/tokens.js';
import { hashPassword } from '../src/lib/password.js';
import { createLogger, REDACTED_PATHS, sanitizeUrl } from '../src/lib/logger.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { requestIdMiddleware } from '../src/middleware/requestId.js';

describe('Auth Phase 5: Refresh Rotation and Reuse Detection Tests', () => {
  const db = getGlobal('write');
  const redis = getRedis();

  let authService: AuthService;
  let logChunks: string[] = [];
  const trackedSessionIds = new Set<string>();

  function createTestApp(customService?: AuthService) {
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

    app.use(express.json({ limit: '100kb' }));
    app.use('/api/v1/auth', createAuthRouter(customService ?? authService));
    app.use(errorHandler);
    return app;
  }

  beforeAll(async () => {
    if (redis.status === 'wait') {
      await redis.connect();
    }
  });

  afterAll(async () => {
    // Clean up only revocation keys created by this test suite
    if (trackedSessionIds.size > 0) {
      const keys = Array.from(trackedSessionIds).map((sid) => `${REVOKED_SESSION_KEY_PREFIX}${sid}`);
      await redis.del(...keys);
    }
  });

  beforeEach(async () => {
    logChunks = [];
    authService = new AuthService(new AuthRepository(db), undefined, undefined, redis);
  });

  // 1. A refresh returns a new pair and the old refresh token no longer works
  it('a refresh returns a new pair with Cache-Control: no-store and the old refresh token no longer works', async () => {
    const app = createTestApp();
    const email = `test-p5-rotate-${Date.now()}@example.com`;
    const password = 'Password123!';

    const user = await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: await hashPassword(password),
        emailVerifiedAt: new Date(),
      },
    });

    // Login to obtain initial tokens
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.121, 162.158.1.1, 10.0.1.2')
      .send({ email, password, deviceId: 'device-1' });

    expect(loginRes.status).toBe(200);
    const initialAccessToken = loginRes.body.data.accessToken;
    const initialRefreshToken = loginRes.body.data.refreshToken;

    const initialClaims = verifyAccessToken(initialAccessToken);
    expect(initialClaims.sub).toBe(user.id);
    const sessionId = initialClaims.sid;
    trackedSessionIds.add(sessionId);

    // Refresh with initial token R1
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: initialRefreshToken });

    expect(refreshRes.status).toBe(200);
    expect(refreshRes.headers['cache-control']).toBe('no-store');
    expect(refreshRes.body.data).toBeDefined();

    const newAccessToken = refreshRes.body.data.accessToken;
    const newRefreshToken = refreshRes.body.data.refreshToken;

    expect(newAccessToken).toBeDefined();
    expect(newRefreshToken).toBeDefined();
    expect(newRefreshToken).not.toBe(initialRefreshToken);

    // New access token carries same user id and same session id
    const newClaims = verifyAccessToken(newAccessToken);
    expect(newClaims.sub).toBe(user.id);
    expect(newClaims.sid).toBe(sessionId);

    // The old refresh token R1 no longer works (it was claimed and used)
    const oldTokenReuseRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: initialRefreshToken });

    expect(oldTokenReuseRes.status).toBe(401);
  });

  // 2. Presenting the old token again returns 401 TOKEN_REUSED and the whole family is revoked
  it('presenting the old token again returns 401 TOKEN_REUSED and the whole family is revoked (newest token fails too)', async () => {
    const app = createTestApp();
    const email = `test-p5-reuse-${Date.now()}@example.com`;
    const password = 'Password123!';

    await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: await hashPassword(password),
        emailVerifiedAt: new Date(),
      },
    });

    // 1. Initial login -> R1
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.122, 162.158.1.1, 10.0.1.2')
      .send({ email, password });
    const r1 = loginRes.body.data.refreshToken;
    const sessionId = verifyAccessToken(loginRes.body.data.accessToken).sid;
    trackedSessionIds.add(sessionId);

    // 2. Legitimate refresh R1 -> R2
    const refresh1Res = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: r1 });
    expect(refresh1Res.status).toBe(200);
    const r2 = refresh1Res.body.data.refreshToken;

    // 3. Reuse attempt: attacker presents already-used R1
    const reuseRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: r1 });

    expect(reuseRes.status).toBe(401);
    expect(reuseRes.body).toEqual({
      error: {
        code: 'TOKEN_REUSED',
        message: 'Token has already been used',
      },
    });

    // 4. Verify session is revoked in the database
    const sessionInDb = await db.authSession.findUnique({
      where: { id: sessionId },
    });
    expect(sessionInDb!.revokedAt).not.toBeNull();

    // 5. Verify the newest token R2 now fails too because the family was revoked
    const newestTokenRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: r2 });

    expect(newestTokenRes.status).toBe(401);
    expect(newestTokenRes.body).toEqual({
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Invalid or expired refresh token',
      },
    });
  });

  // 3. Two simultaneous refreshes with the same token: exactly one wins, one gets 401 TOKEN_REUSED
  it('two simultaneous refreshes with the same token let exactly one win and the other gets 401 TOKEN_REUSED (client must send one at a time)', async () => {
    const app = createTestApp();
    const email = `test-p5-concurrent-${Date.now()}@example.com`;
    const password = 'Password123!';

    await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: await hashPassword(password),
        emailVerifiedAt: new Date(),
      },
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.123, 162.158.1.1, 10.0.1.2')
      .send({ email, password });
    const r1 = loginRes.body.data.refreshToken;
    const sessionId = verifyAccessToken(loginRes.body.data.accessToken).sid;
    trackedSessionIds.add(sessionId);

    // Concurrently fire two refresh requests with the same refresh token R1
    const [resA, resB] = await Promise.all([
      request(app).post('/api/v1/auth/refresh').send({ refreshToken: r1 }),
      request(app).post('/api/v1/auth/refresh').send({ refreshToken: r1 }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([200, 401]);

    const successRes = resA.status === 200 ? resA : resB;
    const failedRes = resA.status === 401 ? resA : resB;

    expect(successRes.body.data.accessToken).toBeDefined();
    expect(successRes.body.data.refreshToken).toBeDefined();

    expect(failedRes.body).toEqual({
      error: {
        code: 'TOKEN_REUSED',
        message: 'Token has already been used',
      },
    });

    // Because the concurrent collision was detected as reuse, the token family was revoked.
    // Documented expected behaviour: the client must send one refresh at a time (single flight).
    const successorToken = successRes.body.data.refreshToken;
    const nextRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: successorToken });

    expect(nextRes.status).toBe(401);
    expect(nextRes.body.error.code).toBe('UNAUTHENTICATED');
  });

  // 4. Expired token fails generically
  it('an expired refresh token fails generically with 401 UNAUTHENTICATED', async () => {
    const app = createTestApp();
    const email = `test-p5-expired-${Date.now()}@example.com`;

    const user = await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: null,
        emailVerifiedAt: new Date(),
      },
    });

    const session = await db.authSession.create({
      data: {
        id: nanoid(),
        userId: user.id,
        familyId: nanoid(),
        revokedAt: null,
      },
    });
    trackedSessionIds.add(session.id);

    const rawToken = newSecretToken();
    const tokenHash = hashToken(rawToken);

    // Create expired refresh token (1 day ago)
    await db.refreshToken.create({
      data: {
        id: nanoid(),
        sessionId: session.id,
        tokenHash,
        expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        usedAt: null,
      },
    });

    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: rawToken });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Invalid or expired refresh token',
      },
    });
  });

  // 5. Unknown token fails generically with the same body as the expired case
  it('unknown token fails generically with the exact same 401 response body as the expired case', async () => {
    const app = createTestApp();
    const unknownToken = newSecretToken();

    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: unknownToken });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Invalid or expired refresh token',
      },
    });
  });

  // 6. A revoked session cannot refresh
  it('a token belonging to a revoked session cannot refresh and returns generic 401 UNAUTHENTICATED', async () => {
    const app = createTestApp();
    const email = `test-p5-revoked-session-${Date.now()}@example.com`;

    const user = await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: null,
        emailVerifiedAt: new Date(),
      },
    });

    // Create session already revoked
    const session = await db.authSession.create({
      data: {
        id: nanoid(),
        userId: user.id,
        familyId: nanoid(),
        revokedAt: new Date(),
      },
    });
    trackedSessionIds.add(session.id);

    const rawToken = newSecretToken();
    const tokenHash = hashToken(rawToken);

    await db.refreshToken.create({
      data: {
        id: nanoid(),
        sessionId: session.id,
        tokenHash,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        usedAt: null,
      },
    });

    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: rawToken });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Invalid or expired refresh token',
      },
    });
  });

  // 7. The Redis revocation key exists with a TTL after reuse detection
  it('the Redis revocation key exists with a TTL equal to access token lifetime + skew (960s) after reuse detection', async () => {
    const app = createTestApp();
    const email = `test-p5-redis-ttl-${Date.now()}@example.com`;
    const password = 'Password123!';

    await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: await hashPassword(password),
        emailVerifiedAt: new Date(),
      },
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.124, 162.158.1.1, 10.0.1.2')
      .send({ email, password });
    const r1 = loginRes.body.data.refreshToken;
    const sessionId = verifyAccessToken(loginRes.body.data.accessToken).sid;
    trackedSessionIds.add(sessionId);

    // Refresh once: R1 is used, R2 is issued
    await request(app).post('/api/v1/auth/refresh').send({ refreshToken: r1 });

    // Present R1 again -> Reuse detected!
    const reuseRes = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: r1 });
    expect(reuseRes.status).toBe(401);
    expect(reuseRes.body.error.code).toBe('TOKEN_REUSED');

    // Verify key in Redis
    const redisKey = `${REVOKED_SESSION_KEY_PREFIX}${sessionId}`;
    const value = await redis.get(redisKey);
    expect(value).toBe('1');

    const ttl = await redis.ttl(redisKey);
    expect(ttl).toBeGreaterThan(900);
    expect(ttl).toBeLessThanOrEqual(REVOKED_SESSION_TTL_SECONDS);
  });

  // 8. Only hashes are in the database and raw refresh tokens are never stored
  it('only hashes are stored in the database and the raw refresh token never appears in plaintext', async () => {
    const app = createTestApp();
    const email = `test-p5-hashes-only-${Date.now()}@example.com`;
    const password = 'Password123!';

    const user = await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: await hashPassword(password),
        emailVerifiedAt: new Date(),
      },
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.125, 162.158.1.1, 10.0.1.2')
      .send({ email, password });
    const r1 = loginRes.body.data.refreshToken;
    const sessionId = verifyAccessToken(loginRes.body.data.accessToken).sid;
    trackedSessionIds.add(sessionId);

    const refreshRes = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: r1 });
    const r2 = refreshRes.body.data.refreshToken;

    const dbTokens = await db.refreshToken.findMany({
      where: {
        session: { userId: user.id },
      },
    });

    expect(dbTokens).toHaveLength(2);

    for (const record of dbTokens) {
      // Must be a 64-char hex SHA-256 string
      expect(record.tokenHash).toMatch(/^[a-f0-9]{64}$/);
      // Must not match any raw token in plaintext
      expect(record.tokenHash).not.toBe(r1);
      expect(record.tokenHash).not.toBe(r2);
    }

    // Direct lookup of raw token in tokenHash column returns null
    const findR1 = await db.refreshToken.findUnique({ where: { tokenHash: r1 } });
    const findR2 = await db.refreshToken.findUnique({ where: { tokenHash: r2 } });
    expect(findR1).toBeNull();
    expect(findR2).toBeNull();
  });

  // 9. No token appears in logs
  it('no raw refresh token or access token appears in request or response logs', async () => {
    const app = createTestApp();
    const email = `test-p5-log-redaction-${Date.now()}@example.com`;
    const password = 'Password123!';

    await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: await hashPassword(password),
        emailVerifiedAt: new Date(),
      },
    });

    const sensitiveBearer = 'Bearer super-secret-pre-existing-token';

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.126, 162.158.1.1, 10.0.1.2')
      .set('Authorization', sensitiveBearer)
      .set('Cookie', 'session_id=secret-cookie-val')
      .send({ email, password });
    const r1 = loginRes.body.data.refreshToken;
    const sessionId = verifyAccessToken(loginRes.body.data.accessToken).sid;
    trackedSessionIds.add(sessionId);

    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Authorization', sensitiveBearer)
      .send({ refreshToken: r1 });
    expect(refreshRes.status).toBe(200);
    const r2 = refreshRes.body.data.refreshToken;

    const fullLog = logChunks.join('\n');

    // Raw tokens must NOT be present in log output
    expect(fullLog).not.toContain(r1);
    expect(fullLog).not.toContain(r2);
    expect(fullLog).not.toContain(sensitiveBearer);
    expect(fullLog).toContain('[REDACTED]');
  });

  // 10. Zod validation on POST /auth/refresh
  it('rejects invalid or missing refreshToken payloads with 400 VALIDATION_ERROR', async () => {
    const app = createTestApp();

    const emptyBodyRes = await request(app).post('/api/v1/auth/refresh').send({});
    expect(emptyBodyRes.status).toBe(400);
    expect(emptyBodyRes.body.error.code).toBe('VALIDATION_ERROR');

    const emptyTokenRes = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: '' });
    expect(emptyTokenRes.status).toBe(400);
    expect(emptyTokenRes.body.error.code).toBe('VALIDATION_ERROR');

    const nonStringRes = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: 12345 });
    expect(nonStringRes.status).toBe(400);
    expect(nonStringRes.body.error.code).toBe('VALIDATION_ERROR');

    const extraFieldRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: 'some-token', extra: 'malicious' });
    expect(extraFieldRes.status).toBe(400);
    expect(extraFieldRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  // 11. If Redis write fails on revocation, DB revocation is still saved and refresh path stays blocked
  it('if Redis write fails on revocation, DB revocation is preserved and refresh path stays blocked', async () => {
    const brokenRedis = {
      set: async () => {
        throw new Error('Redis connection lost');
      },
      status: 'ready',
    } as unknown as import('ioredis').Redis;

    const serviceWithBrokenRedis = new AuthService(
      new AuthRepository(db),
      undefined,
      undefined,
      brokenRedis,
    );
    const app = createTestApp(serviceWithBrokenRedis);

    const email = `test-p5-broken-redis-${Date.now()}@example.com`;
    const password = 'Password123!';

    await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: await hashPassword(password),
        emailVerifiedAt: new Date(),
      },
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.127, 162.158.1.1, 10.0.1.2')
      .send({ email, password });
    const r1 = loginRes.body.data.refreshToken;
    const sessionId = verifyAccessToken(loginRes.body.data.accessToken).sid;
    trackedSessionIds.add(sessionId);

    // Refresh once legitimately
    const legRes = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: r1 });
    expect(legRes.status).toBe(200);
    const r2 = legRes.body.data.refreshToken;

    // Present R1 again with broken Redis -> reuse should still be detected and return 401 TOKEN_REUSED
    const reuseRes = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: r1 });
    expect(reuseRes.status).toBe(401);
    expect(reuseRes.body.error.code).toBe('TOKEN_REUSED');

    // DB revocation must be preserved
    const sessionInDb = await db.authSession.findUnique({ where: { id: sessionId } });
    expect(sessionInDb!.revokedAt).not.toBeNull();

    // R2 must still fail
    const nextRes = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: r2 });
    expect(nextRes.status).toBe(401);
    expect(nextRes.body.error.code).toBe('UNAUTHENTICATED');
  });

  // 12. Atomic claim relation filter: revoking session between read and claim proves no new refresh token is issued
  it('atomic claim requires unrevoked session: revoking session between read and claim proves no new refresh token is issued', async () => {
    const email = `test-p5-interleaved-revocation-${Date.now()}@example.com`;
    const user = await db.user.create({
      data: {
        id: nanoid(),
        email,
        passwordHash: null,
        emailVerifiedAt: new Date(),
      },
    });

    const session = await db.authSession.create({
      data: {
        id: nanoid(),
        userId: user.id,
        familyId: nanoid(),
        revokedAt: null, // Active initially
      },
    });
    trackedSessionIds.add(session.id);

    const rawToken = newSecretToken();
    const tokenHash = hashToken(rawToken);

    await db.refreshToken.create({
      data: {
        id: nanoid(),
        sessionId: session.id,
        tokenHash,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        usedAt: null,
      },
    });

    // Simulate: A read occurred seeing the session active and token unused.
    // Right before the atomic claim executes, a concurrent event (e.g. logout) revokes the session.
    await db.authSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });

    // Now execute rotateRefreshToken
    const repo = new AuthRepository(db);
    const result = await repo.rotateRefreshToken({
      tokenHash,
      now: new Date(),
    });

    // Atomic claim failed because session.revokedAt was not null; outcome is generic INVALID
    expect(result.kind).toBe('INVALID');

    // CRITICAL: Prove NO new refresh token was issued
    const tokensInDb = await db.refreshToken.findMany({
      where: { sessionId: session.id },
    });
    expect(tokensInDb).toHaveLength(1);
    expect(tokensInDb[0].tokenHash).toBe(tokenHash);
    expect(tokensInDb[0].usedAt).toBeNull(); // Claim did not modify the token
  });
});
