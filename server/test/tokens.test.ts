import { describe, it, expect } from 'vitest';
import jwt from 'jsonwebtoken';
import {
  newSecretToken,
  hashToken,
  signAccessToken,
  verifyAccessToken,
} from '../src/lib/tokens.js';

describe('Token Helpers', () => {
  const secret = 'test-secret-at-least-32-chars-long-for-jwt-signing';

  it('generates random 32-byte base64url secret tokens', () => {
    const t1 = newSecretToken();
    const t2 = newSecretToken();
    expect(t1).not.toBe(t2);
    expect(t1.length).toBe(43); // 32 bytes in base64url = 43 characters
    expect(/^[A-Za-z0-9_-]{43}$/.test(t1)).toBe(true);
  });

  it('hashes tokens deterministically with SHA-256', () => {
    const token = 'sample-random-token-value-12345';
    const hash1 = hashToken(token);
    const hash2 = hashToken(token);
    expect(hash1).toBe(hash2);
    expect(hash1.length).toBe(64); // SHA-256 hex digest is 64 hex characters
    expect(/^[a-f0-9]{64}$/.test(hash1)).toBe(true);
  });

  it('signs and verifies access tokens with HS256 algorithm and claims', () => {
    const claims = { sub: 'user_123', sid: 'session_456' };
    const token = signAccessToken(claims, secret);

    const verified = verifyAccessToken(token, secret);
    expect(verified.sub).toBe('user_123');
    expect(verified.sid).toBe('session_456');

    // Verify token headers contain alg: HS256
    const decoded = jwt.decode(token, { complete: true });
    expect(decoded?.header.alg).toBe('HS256');
  });

  it('rejects access tokens signed with a different secret', () => {
    const claims = { sub: 'user_123', sid: 'session_456' };
    const token = signAccessToken(claims, secret);
    const wrongSecret = 'another-wrong-secret-at-least-32-chars-long';

    expect(() => verifyAccessToken(token, wrongSecret)).toThrow();
  });

  it('rejects expired access tokens', () => {
    const claims = { sub: 'user_123', sid: 'session_456' };
    // Create token expired 1 second ago
    const now = Math.floor(Date.now() / 1000);
    const expiredToken = jwt.sign(claims, secret, {
      algorithm: 'HS256',
      expiresIn: -1,
    });

    expect(() => verifyAccessToken(expiredToken, secret, now)).toThrow();
  });

  it('rejects tokens with missing or malformed claims', () => {
    const badToken = jwt.sign({ sub: 'user_123' }, secret, {
      algorithm: 'HS256',
    });
    expect(() => verifyAccessToken(badToken, secret)).toThrow('bad claims');
  });

  it('signs and verifies using the default JWT_ACCESS_SECRET from config', () => {
    const claims = { sub: 'user_default', sid: 'session_default' };
    const token = signAccessToken(claims);
    const verified = verifyAccessToken(token);
    expect(verified.sub).toBe('user_default');
    expect(verified.sid).toBe('session_default');
  });

  it('proves signing fails without valid JWT_ACCESS_SECRET in production mode', () => {
    const prevEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      const claims = { sub: 'user_prod', sid: 'session_prod' };

      // Fails with empty secret
      expect(() => signAccessToken(claims, '')).toThrow(/JWT_ACCESS_SECRET/);

      // Fails with placeholder secret
      expect(() =>
        signAccessToken(claims, 'dev-jwt-access-secret-minimum-32-characters-placeholder'),
      ).toThrow(/JWT_ACCESS_SECRET/);

      // Fails with short secret (<32 chars)
      expect(() => signAccessToken(claims, 'short-secret-under-32-chars')).toThrow(
        /JWT_ACCESS_SECRET/,
      );

      // Succeeds with valid 32+ character production secret
      const validSecret = 'production-secret-with-at-least-32-valid-characters';
      const token = signAccessToken(claims, validSecret);
      const verified = verifyAccessToken(token, validSecret);
      expect(verified.sub).toBe('user_prod');
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});

