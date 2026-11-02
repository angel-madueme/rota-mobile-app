/**
 * Unit tests for sensitive data redaction & logger.
 */

import { redact, logger } from '../src/lib/logger';

describe('Logger & Redaction Utility', () => {
  let logSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    logSpy.mockRestore();
    warnSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it('redacts Authorization headers and Bearer tokens in strings', () => {
    const raw = 'Request sent with Authorization: Bearer secret_jwt_token_12345';
    const clean = redact(raw);
    expect(clean).not.toContain('secret_jwt_token_12345');
    expect(clean).toContain('Bearer [REDACTED]');
  });

  it('redacts token query params in URL strings', () => {
    const url = 'https://rota.example.com/l/magic?token=one_time_secret_999&user=123';
    const clean = redact(url);
    expect(clean).not.toContain('one_time_secret_999');
    expect(clean).toContain('token=[REDACTED]');
    expect(clean).toContain('user=123');
  });

  it('redacts sensitive fields in nested JSON objects', () => {
    const payload = {
      email: 'user@example.com',
      password: 'MySecretPassword123!',
      nested: {
        refreshToken: 'rt_secret_abcdef',
        accessToken: 'at_secret_xyz',
        authorization: 'Bearer token_val',
      },
    };

    const clean = redact(payload);
    expect(clean.password).toBe('[REDACTED]');
    expect(clean.nested.refreshToken).toBe('[REDACTED]');
    expect(clean.nested.accessToken).toBe('[REDACTED]');
    expect(clean.nested.authorization).toBe('[REDACTED]');
    expect(clean.email).toBe('user@example.com');
  });

  it('proves logger never writes tokens, passwords, or Authorization headers to console', () => {
    logger.info('User login payload', {
      email: 'agent@rota.test',
      password: 'SuperSecretPassword!',
      token: 'jwt_secret_token_val',
    });

    logger.warn('Auth header warning', {
      headers: {
        Authorization: 'Bearer top_secret_jwt',
      },
    });

    logger.error('Token refresh failure', 'Failed with Bearer secret_raw_token');

    // Check all logged calls to console
    const allLoggedArgs = [
      ...logSpy.mock.calls.flat(),
      ...warnSpy.mock.calls.flat(),
      ...errorSpy.mock.calls.flat(),
    ];

    const stringified = JSON.stringify(allLoggedArgs);

    expect(stringified).not.toContain('SuperSecretPassword!');
    expect(stringified).not.toContain('jwt_secret_token_val');
    expect(stringified).not.toContain('top_secret_jwt');
    expect(stringified).not.toContain('secret_raw_token');
    expect(stringified).toContain('[REDACTED]');
  });
});

