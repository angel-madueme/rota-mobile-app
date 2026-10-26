import type { Request, Response, NextFunction, RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { verifyAccessToken } from '../lib/tokens.js';
import { getRedis } from '../lib/redis.js';
import { logger } from '../lib/logger.js';
import { perUserRateLimit } from './rateLimit.js';
import { REVOKED_SESSION_KEY_PREFIX } from '../modules/auth/auth.service.js';

export interface AuthContext {
  userId: string;
  sessionId: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export interface RequireAuthOptions {
  redisClient?: Redis;
  secret?: string;
  nowSeconds?: number;
  logger?: { warn: (obj: object, msg: string) => void };
}

/**
 * Authentication middleware (Step 7 of backend architecture pipeline).
 * - Reads `Authorization: Bearer <token>`.
 * - Verifies the JWT signature with algorithm pinned to HS256 and validated JWT_ACCESS_SECRET.
 * - Extracts `sub` (userId) and `sid` (sessionId).
 * - Checks the Redis revocation key `revoked:session:<sid>` on every authenticated request.
 * - If session is revoked, rejects immediately with 401 UNAUTHENTICATED.
 * - If Redis is unreachable, fails open for valid JWT signatures and logs DEGRADED_AUTH warning (trade-off accepted in PRD FR-AUTH-04).
 * - Missing, malformed, expired, or wrongly signed tokens return generic 401 UNAUTHENTICATED.
 * - Populates `req.auth = { userId, sessionId }`.
 */
export function requireAuth(options: RequireAuthOptions = {}): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        error: {
          code: 'UNAUTHENTICATED',
          message: 'Authentication required',
        },
      });
      return;
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      res.status(401).json({
        error: {
          code: 'UNAUTHENTICATED',
          message: 'Authentication required',
        },
      });
      return;
    }

    let claims;
    try {
      claims = verifyAccessToken(token, options.secret, options.nowSeconds);
    } catch {
      res.status(401).json({
        error: {
          code: 'UNAUTHENTICATED',
          message: 'Invalid or expired access token',
        },
      });
      return;
    }

    const redis = options.redisClient ?? getRedis();
    const revocationKey = `${REVOKED_SESSION_KEY_PREFIX}${claims.sid}`;

    try {
      const isRevoked = await redis.get(revocationKey);
      if (isRevoked) {
        res.status(401).json({
          error: {
            code: 'UNAUTHENTICATED',
            message: 'Session has been revoked',
          },
        });
        return;
      }
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error(String(err));
      const log =
        (req as unknown as { log?: { warn: (obj: object, msg: string) => void } }).log ??
        options.logger ??
        logger;
      log.warn(
        { event: 'degraded_auth', sessionId: claims.sid, error: error.message },
        'DEGRADED_AUTH: Redis unavailable while checking session revocation; accepting valid signature token',
      );
    }

    req.auth = {
      userId: claims.sub,
      sessionId: claims.sid,
    };

    next();
  };
}

/**
 * Shared authenticated middleware chain: requireAuth() followed immediately by perUserRateLimit.
 * Enforces JWT authentication and per-user rate limiting (600 req/min per user, PRD 12.5)
 * in the strict architecture order defined in .agents/rules/backend-architecture.md.
 */
export function requireAuthChain(options?: RequireAuthOptions): RequestHandler[] {
  return [requireAuth(options), perUserRateLimit];
}

export const authenticatedChain: RequestHandler[] = requireAuthChain();

