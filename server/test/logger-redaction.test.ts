import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import { pinoHttp, stdSerializers } from 'pino-http';
import { createLogger, REDACTED_PATHS, sanitizeUrl } from '../src/lib/logger.js';

describe('Logging Redaction Tests (FR-SEC-05 / FR-SYS-08)', () => {
  it('redacts sensitive headers and body fields so secrets never appear in log output', async () => {
    const logChunks: string[] = [];
    const destinationStream = {
      write: (chunk: string) => {
        logChunks.push(chunk);
        return true;
      },
    };

    const testLogger = createLogger(
      {
        level: 'info',
        redact: {
          paths: REDACTED_PATHS,
          censor: '[REDACTED]',
        },
      },
      destinationStream as unknown as import('pino').DestinationStream,
    );

    const app = express();
    app.use(
      pinoHttp({
        logger: testLogger,
        redact: {
          paths: REDACTED_PATHS,
          censor: '[REDACTED]',
        },
      }),
    );
    app.use(express.json());

    // Route that accepts and responds with sensitive fields
    app.post('/test-redaction', (req, res) => {
      // Manually log the payload to test direct logger redaction as well
      req.log.info({ body: req.body }, 'Processing authentication request');
      res.setHeader('Set-Cookie', 'secret-session-cookie-val=12345; Path=/; HttpOnly');
      res.json({
        success: true,
        accessToken: req.body.accessToken,
        refreshToken: req.body.refreshToken,
      });
    });

    const sensitiveSecrets = {
      authHeader: 'Bearer secret-jwt-bearer-token-abc123',
      cookieHeader: 'session_id=secret-cookie-val-xyz890',
      password: 'MyTopSecretPassword_2026!',
      token: 'one-time-secret-token-555',
      refreshToken: 'refresh-token-secret-777',
      accessToken: 'access-token-secret-888',
      newPassword: 'BrandNewSecretPassword_999!',
    };

    const res = await request(app)
      .post('/test-redaction')
      .set('Authorization', sensitiveSecrets.authHeader)
      .set('Cookie', sensitiveSecrets.cookieHeader)
      .send({
        password: sensitiveSecrets.password,
        token: sensitiveSecrets.token,
        refreshToken: sensitiveSecrets.refreshToken,
        accessToken: sensitiveSecrets.accessToken,
        newPassword: sensitiveSecrets.newPassword,
      });

    expect(res.status).toBe(200);

    const fullLogOutput = logChunks.join('\n');

    // 1. Assert that none of the plain-text secret values ever appear in the log output
    expect(fullLogOutput).not.toContain(sensitiveSecrets.authHeader);
    expect(fullLogOutput).not.toContain(sensitiveSecrets.cookieHeader);
    expect(fullLogOutput).not.toContain(sensitiveSecrets.password);
    expect(fullLogOutput).not.toContain(sensitiveSecrets.token);
    expect(fullLogOutput).not.toContain(sensitiveSecrets.refreshToken);
    expect(fullLogOutput).not.toContain(sensitiveSecrets.accessToken);
    expect(fullLogOutput).not.toContain(sensitiveSecrets.newPassword);
    expect(fullLogOutput).not.toContain('secret-session-cookie-val=12345');

    // 2. Assert that [REDACTED] was recorded where sensitive fields existed
    expect(fullLogOutput).toContain('[REDACTED]');

    // 3. Parse JSON lines and verify specific redacted paths
    const logLines = logChunks
      .filter((chunk) => chunk.trim().length > 0)
      .map((line) => JSON.parse(line));

    // Check request log line
    const reqLine = logLines.find((l) => l.req?.headers);
    expect(reqLine).toBeDefined();
    expect(reqLine.req.headers.authorization).toBe('[REDACTED]');
    expect(reqLine.req.headers.cookie).toBe('[REDACTED]');

    // Check custom body log line
    const bodyLine = logLines.find((l) => l.body?.password);
    expect(bodyLine).toBeDefined();
    expect(bodyLine.body.password).toBe('[REDACTED]');
    expect(bodyLine.body.token).toBe('[REDACTED]');
    expect(bodyLine.body.refreshToken).toBe('[REDACTED]');
    expect(bodyLine.body.accessToken).toBe('[REDACTED]');
    expect(bodyLine.body.newPassword).toBe('[REDACTED]');
  });

  it('strips token values from logged URLs and query parameters (GET /l/magic?token=SECRETVALUE)', async () => {
    const logChunks: string[] = [];
    const destinationStream = {
      write: (chunk: string) => {
        logChunks.push(chunk);
        return true;
      },
    };

    const testLogger = createLogger(
      {
        level: 'info',
        redact: {
          paths: REDACTED_PATHS,
          censor: '[REDACTED]',
        },
      },
      destinationStream as unknown as import('pino').DestinationStream,
    );

    const app = express();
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
            const rawReq = req as { originalUrl?: string };
            if (typeof rawReq.originalUrl === 'string') {
              (serialized as { originalUrl?: string }).originalUrl = sanitizeUrl(rawReq.originalUrl);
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

    app.get('/l/magic', (req, res) => {
      res.json({ ok: true, receivedToken: req.query.token });
    });

    const secretValue = 'SECRETVALUE_MAGIC_TOKEN_98765';
    const res = await request(app).get(`/l/magic?token=${secretValue}`);
    expect(res.status).toBe(200);

    const fullLogOutput = logChunks.join('\n');

    // 1. Assert that SECRETVALUE never appears anywhere in captured log output
    expect(fullLogOutput).not.toContain(secretValue);

    // 2. Parse request log line
    const logLines = logChunks
      .filter((chunk) => chunk.trim().length > 0)
      .map((line) => JSON.parse(line));

    const reqLine = logLines.find((l) => l.req?.url);
    expect(reqLine).toBeDefined();

    // 3. Verify the url field has the token redacted
    expect(reqLine.req.url).toBe('/l/magic?token=[REDACTED]');
    expect(reqLine.req.url).not.toContain(secretValue);

    // 4. Verify req.query.token is redacted if present in serialized log
    if (reqLine.req.query?.token) {
      expect(reqLine.req.query.token).toBe('[REDACTED]');
    }
  });
});
