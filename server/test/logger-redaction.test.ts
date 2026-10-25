import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import { pinoHttp } from 'pino-http';
import { createLogger, REDACTED_PATHS } from '../src/lib/logger.js';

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
});
