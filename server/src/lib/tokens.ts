import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';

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

export function signAccessToken(claims: AccessClaims, secret: string): string {
  return jwt.sign(claims, secret, { algorithm: 'HS256', expiresIn: '15m' });
}

export function verifyAccessToken(
  token: string,
  secret: string,
  nowSeconds?: number,
): AccessClaims {
  // Pin the algorithm to HS256. Never let the token choose it.
  const payload = jwt.verify(token, secret, {
    algorithms: ['HS256'],
    clockTimestamp: nowSeconds,
  }) as jwt.JwtPayload;

  if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') {
    throw new Error('bad claims');
  }

  return { sub: payload.sub, sid: payload.sid };
}
