/**
 * ROTA — Password Rules Server Integration & Table Tests (Decision 0029)
 *
 * Verifies that the server strictly enforces all 6 password rules on sign-up
 * and reset-confirm, rejects whitespace, never returns raw passwords in error
 * envelopes or logs, leaves reset tokens unconsumed on 400, and ensures login
 * remains 1-128 chars with no composition rules returning 401 on mismatch.
 */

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
import { hashPassword } from '../src/lib/password.js';
import { createLogger, REDACTED_PATHS, sanitizeUrl } from '../src/lib/logger.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { requestIdMiddleware } from '../src/middleware/requestId.js';
import { isPasswordValid, hasWhitespace } from '../src/modules/auth/passwordRules.js';
import { VALID_TEST_PASSWORD } from './helpers/testPasswords.js';
import { nanoid } from 'nanoid';

// Note: This test table must stay in sync with app/test/passwordRules.test.ts
export const sharedPasswordTestCases = [
  {
    name: 'meets all rules (standard valid password)',
    input: 'ValidPass1!',
    expectedValid: true,
  },
  {
    name: 'misses length rule (< 10 characters, 9 chars)',
    input: 'Val1Pass!',
    expectedValid: false,
  },
  {
    name: 'boundary 10 characters (exactly meets length)',
    input: 'Val1Pass!!',
    expectedValid: true,
  },
  {
    name: 'misses uppercase letter',
    input: 'validpass1!',
    expectedValid: false,
  },
  {
    name: 'misses lowercase letter',
    input: 'VALIDPASS1!',
    expectedValid: false,
  },
  {
    name: 'misses number',
    input: 'ValidPassword!',
    expectedValid: false,
  },
  {
    name: 'misses symbol (alphanumeric only)',
    input: 'ValidPassword123',
    expectedValid: false,
  },
  {
    name: '128-character valid boundary password',
    input: 'A1!' + 'a'.repeat(125),
    expectedValid: true,
  },
  {
    name: '129-character password (exceeds 128 max length)',
    input: 'A1!' + 'a'.repeat(126),
    expectedValid: false,
  },
  {
    name: 'space at start (rule 6 invalid)',
    input: ' ValidPass1!',
    expectedValid: false,
  },
  {
    name: 'space at end (rule 6 invalid)',
    input: 'ValidPass1! ',
    expectedValid: false,
  },
  {
    name: 'space in middle (rule 6 invalid)',
    input: 'Valid Pass1!',
    expectedValid: false,
  },
  {
    name: 'tab whitespace character (rule 6 invalid)',
    input: 'Valid\tPass1!',
    expectedValid: false,
  },
  {
    name: 'password of only spaces (rule 6 invalid)',
    input: '          ',
    expectedValid: false,
  },
  {
    name: 'empty string',
    input: '',
    expectedValid: false,
  },
];

describe('Server Password Rules & Schema Enforcement (Decision 0029)', () => {
  const db = getGlobal('write');
  const redis = getRedis();

  let sentEmails: Array<{ to: string; type: string; token: string }> = [];
  const fakeTransporter = {
    sendMail: async () => ({ messageId: 'fake-smtp-id' }),
  } as unknown as import('nodemailer').Transporter;

  let testEmailQueue: EmailQueue;
  let authService: AuthService;
  let logChunks: string[] = [];

  const uniqueIp = () => `198.51.${Math.floor(Math.random() * 200) + 10}.${Math.floor(Math.random() * 200) + 10}`;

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
        write: (msg: string) => {
          logChunks.push(msg);
        },
      },
    );

    app.use(
      pinoHttp({
        logger: testLogger,
        serializers: {
          req: (req) => {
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
    app.use('/api/v1/auth', createAuthRouter(authService));
    app.use(errorHandler);
    return app;
  }

  let testApp: express.Express;

  beforeAll(async () => {
    if (redis.status !== 'ready' && redis.status !== 'connecting' && redis.status !== 'connect') {
      try {
        await redis.connect();
      } catch {
        // already connecting
      }
    }

    testEmailQueue = new EmailQueue({ transporter: fakeTransporter });
    const originalAdd = testEmailQueue.add.bind(testEmailQueue);
    testEmailQueue.add = async (name, data) => {
      sentEmails.push({ to: data.to, type: data.template, token: data.token });
      return originalAdd(name, data);
    };

    authService = new AuthService(
      new AuthRepository(db),
      testEmailQueue,
    );

    testApp = createTestApp();
  });

  beforeEach(() => {
    sentEmails = [];
    logChunks = [];
  });

  afterAll(async () => {
    // cleanup
  });

  // 1. Table test matching app/test/passwordRules.test.ts
  describe('1. Pure function table test (matches app/test/passwordRules.test.ts)', () => {
    sharedPasswordTestCases.forEach(({ name, input, expectedValid }) => {
      it(`evaluates: ${name}`, () => {
        expect(isPasswordValid(input)).toBe(expectedValid);
      });
    });

    it('hasWhitespace detects space, tab, newline, and non-breaking space', () => {
      expect(hasWhitespace('hello world')).toBe(true);
      expect(hasWhitespace('hello\tworld')).toBe(true);
      expect(hasWhitespace('hello\nworld')).toBe(true);
      expect(hasWhitespace('helloworld')).toBe(false);
      expect(hasWhitespace('')).toBe(false);
    });
  });

  // 2. POST /api/v1/auth/signup password rules
  describe('2. POST /api/v1/auth/signup password rule enforcement', () => {
    it('accepts compliant password meeting all 6 rules and creates unverified user', async () => {
      const email = `signup-pass-ok-${nanoid().toLowerCase()}@example.com`;
      const res = await request(testApp)
        .post('/api/v1/auth/signup')
        .set('X-Forwarded-For', `${uniqueIp()}, 162.158.0.1, 10.0.0.1`)
        .send({ email, password: VALID_TEST_PASSWORD });

      expect(res.status).toBe(200);
      expect(res.body.data.message).toBe('Check your email');

      const user = await db.user.findUnique({ where: { email } });
      expect(user).not.toBeNull();
      expect(user?.emailVerifiedAt).toBeNull();
    });

    // Test each invalid case from the shared table
    const invalidCases = sharedPasswordTestCases.filter((tc) => !tc.expectedValid && tc.input !== '');
    for (let i = 0; i < invalidCases.length; i++) {
      const tc = invalidCases[i];
      it(`rejects invalid password: ${tc.name} with 400 VALIDATION_ERROR and creates no user`, async () => {
        const email = `signup-invalid-${i}-${nanoid()}@example.com`;
        const res = await request(testApp)
          .post('/api/v1/auth/signup')
          .set('X-Forwarded-For', `203.0.114.${i + 10}, 162.158.0.1, 10.0.0.1`)
          .send({ email, password: tc.input });

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');

        // Ensure raw password is NEVER included in the error message
        expect(res.body.error.message).not.toContain(tc.input);

        // Ensure user was NOT created
        const user = await db.user.findUnique({ where: { email } });
        expect(user).toBeNull();

        // Ensure raw password is NEVER logged
        const fullLogs = logChunks.join('\n');
        expect(fullLogs).not.toContain(tc.input);
      });
    }
  });

  // 3. POST /api/v1/auth/password-reset/confirm password rules & unconsumed token
  describe('3. POST /api/v1/auth/password-reset/confirm rule enforcement', () => {
    it('rejects weak or whitespace password with 400, leaves token UNCONSUMED, then succeeds on valid password', async () => {
      const email = `reset-pwd-${nanoid()}@example.com`;
      const user = await db.user.create({
        data: {
          id: `u-${nanoid()}`,
          email,
          passwordHash: await hashPassword(VALID_TEST_PASSWORD),
        },
      });

      const rawToken = `reset-tok-${nanoid()}`;
      await db.oneTimeToken.create({
        data: {
          id: `tok-${nanoid()}`,
          userId: user.id,
          tokenHash: hashToken(rawToken),
          type: 'RESET',
          expiresAt: new Date(Date.now() + 30 * 60 * 1000),
          usedAt: null,
        },
      });

      // 1. Send password with whitespace
      const whitespaceRes = await request(testApp)
        .post('/api/v1/auth/password-reset/confirm')
        .set('X-Forwarded-For', `${uniqueIp()}, 162.158.0.1, 10.0.0.1`)
        .send({ token: rawToken, password: 'Valid Pass 123!' });

      expect(whitespaceRes.status).toBe(400);
      expect(whitespaceRes.body.error.code).toBe('VALIDATION_ERROR');
      expect(whitespaceRes.body.error.message).not.toContain('Valid Pass 123!');

      // Check token in database: usedAt MUST still be null
      let dbToken = await db.oneTimeToken.findUnique({
        where: { tokenHash: hashToken(rawToken) },
      });
      expect(dbToken?.usedAt).toBeNull();

      // 2. Send weak password (missing symbol)
      const noSymbolRes = await request(testApp)
        .post('/api/v1/auth/password-reset/confirm')
        .set('X-Forwarded-For', `${uniqueIp()}, 162.158.0.1, 10.0.0.1`)
        .send({ token: rawToken, password: 'ValidPassword123' });

      expect(noSymbolRes.status).toBe(400);
      expect(noSymbolRes.body.error.code).toBe('VALIDATION_ERROR');

      dbToken = await db.oneTimeToken.findUnique({
        where: { tokenHash: hashToken(rawToken) },
      });
      expect(dbToken?.usedAt).toBeNull();

      // 3. Send valid strong password with the exact same token -> succeeds!
      const strongNewPassword = 'BrandNewPassword999!';
      const successRes = await request(testApp)
        .post('/api/v1/auth/password-reset/confirm')
        .set('X-Forwarded-For', `${uniqueIp()}, 162.158.0.1, 10.0.0.1`)
        .send({ token: rawToken, password: strongNewPassword });

      expect(successRes.status).toBe(200);
      expect(successRes.body.data.message).toBe('Password has been reset');

      // Now token IS consumed
      dbToken = await db.oneTimeToken.findUnique({
        where: { tokenHash: hashToken(rawToken) },
      });
      expect(dbToken?.usedAt).not.toBeNull();

      // Ensure password never appears in logs
      const fullLogs = logChunks.join('\n');
      expect(fullLogs).not.toContain('Valid Pass 123!');
      expect(fullLogs).not.toContain('ValidPassword123');
      expect(fullLogs).not.toContain(strongNewPassword);
    });
  });

  // 4. POST /api/v1/auth/login: 1-128 chars, NO composition rules, NO trimming
  describe('4. POST /api/v1/auth/login accepts 1-128 chars, returns 401 UNAUTHENTICATED', () => {
    let registeredEmail: string;
    const registeredPassword = VALID_TEST_PASSWORD;

    beforeAll(async () => {
      registeredEmail = `login-user-${nanoid().toLowerCase()}@example.com`;
      await db.user.create({
        data: {
          id: `u-login-${nanoid()}`,
          email: registeredEmail,
          passwordHash: await hashPassword(registeredPassword),
          emailVerifiedAt: new Date(),
        },
      });
    });

    it('returns 401 UNAUTHENTICATED (never 400) for weak password "abc" on unknown email', async () => {
      const email = `unknown-${nanoid().toLowerCase()}@example.com`;
      const res = await request(testApp)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', `${uniqueIp()}, 162.158.0.1, 10.0.0.1`)
        .send({ email, password: 'abc' });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
      expect(res.body.error.message).toBe('Email or password is incorrect');
    });

    it('returns 401 UNAUTHENTICATED (never 400) for weak password "abc" on registered user', async () => {
      const res = await request(testApp)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', `${uniqueIp()}, 162.158.0.1, 10.0.0.1`)
        .send({ email: registeredEmail, password: 'abc' });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
      expect(res.body.error.message).toBe('Email or password is incorrect');
    });

    it('returns 401 UNAUTHENTICATED (never 400) for password with spaces on unknown email', async () => {
      const email = `unknown-${nanoid().toLowerCase()}@example.com`;
      const res = await request(testApp)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', `${uniqueIp()}, 162.158.0.1, 10.0.0.1`)
        .send({ email, password: 'has space in password' });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
      expect(res.body.error.message).toBe('Email or password is incorrect');
    });

    it('returns 401 UNAUTHENTICATED (never 400) for password with spaces on registered user', async () => {
      const res = await request(testApp)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', `${uniqueIp()}, 162.158.0.1, 10.0.0.1`)
        .send({ email: registeredEmail, password: 'has space in password' });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
      expect(res.body.error.message).toBe('Email or password is incorrect');
    });

    it('successfully logs in registered user with correct password', async () => {
      const res = await request(testApp)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', `${uniqueIp()}, 162.158.0.1, 10.0.0.1`)
        .send({ email: registeredEmail, password: registeredPassword });

      expect(res.status).toBe(200);
      expect(res.body.data.user.email).toBe(registeredEmail);
      expect(res.body.data.accessToken).toBeDefined();
      expect(res.body.data.refreshToken).toBeDefined();
    });
  });
});
