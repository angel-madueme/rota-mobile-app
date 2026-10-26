import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config, DEV_JWT_ACCESS_SECRET_PLACEHOLDER } from '../config/env.js';

/** 32 random bytes, base64url. This is the secret that goes in the link or the app. */
export function newSecretToken(): string {
  return randomBytes(32).toString('base64url');
}

/** The database stores only this. SHA-256 is right for high-entropy random tokens. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface AccessClaims {
  sub: string;
  sid: string;
}

export function signAccessToken(
  claims: AccessClaims,
  secret?: string,
): string {
  const isProd = process.env.NODE_ENV === 'production' || config.NODE_ENV === 'production';
  const configuredSecret = config.JWT_ACCESS_SECRET?.trim();
  const fallbackSecret = !isProd ? DEV_JWT_ACCESS_SECRET_PLACEHOLDER : '';
  const effectiveSecret = (secret !== undefined ? secret : configuredSecret) || fallbackSecret;

  if (
    isProd &&
    (!effectiveSecret ||
      effectiveSecret === DEV_JWT_ACCESS_SECRET_PLACEHOLDER ||
      effectiveSecret.length < 32)
  ) {
    throw new Error('JWT_ACCESS_SECRET is required and must be at least 32 characters in production');
  }

  if (!effectiveSecret) {
    throw new Error('JWT_ACCESS_SECRET is required');
  }

  return jwt.sign(claims, effectiveSecret, { algorithm: 'HS256', expiresIn: '15m' });
}

export function verifyAccessToken(
  token: string,
  secret?: string,
  nowSeconds?: number,
): AccessClaims {
  const isProd = process.env.NODE_ENV === 'production' || config.NODE_ENV === 'production';
  const configuredSecret = config.JWT_ACCESS_SECRET?.trim();
  const fallbackSecret = !isProd ? DEV_JWT_ACCESS_SECRET_PLACEHOLDER : '';
  const effectiveSecret = (secret !== undefined ? secret : configuredSecret) || fallbackSecret;

  // Pin the algorithm to HS256. Never let the token choose it.
  const payload = jwt.verify(token, effectiveSecret, {
    algorithms: ['HS256'],
    clockTimestamp: nowSeconds,
  }) as jwt.JwtPayload;

  if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') {
    throw new Error('bad claims');
  }

  return { sub: payload.sub, sid: payload.sid };
}


