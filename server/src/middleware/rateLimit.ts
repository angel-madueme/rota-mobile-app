import type { Request, Response, NextFunction, RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { checkRateLimit, normalizeIdentifier } from '../lib/rateLimit.js';
import { getRedis } from '../lib/redis.js';
import { logger } from '../lib/logger.js';
import {
  INVITE_PREVIEW_IP_LIMIT,
  INVITE_ACCEPT_IP_LIMIT,
  INVITE_ACCEPT_USER_LIMIT,
  INVITE_PENDING_LIST_IP_LIMIT,
  INVITE_PENDING_LIST_USER_LIMIT,
  INVITE_PREVIEW_ACCEPT_WINDOW_SECONDS,
} from '../modules/invites/invites.constants.js';

export interface RateLimiterOptions {
  endpointGroup: string;
  ipLimit?: number;
  ipWindowSeconds?: number;
  identityLimit?: number;
  identityWindowSeconds?: number;
  getIdentifier?: (req: Request) => string | undefined | Promise<string | undefined>;
  failClosed?: boolean;
  redisClient?: Redis;
}

export function createRateLimiter(options: RateLimiterOptions): RequestHandler {
  const {
    endpointGroup,
    ipLimit,
    ipWindowSeconds,
    identityLimit,
    identityWindowSeconds = ipWindowSeconds ?? 60,
    getIdentifier,
    failClosed = false,
  } = options;

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const redis = options.redisClient ?? getRedis();
    const clientIp = req.ip || req.socket.remoteAddress || '127.0.0.1';

    try {
      // 1. Check IP rate limit (if configured)
      if (ipLimit && ipWindowSeconds) {
        const ipKey = `ratelimit:ip:${endpointGroup}:${clientIp}`;
        const ipResult = await checkRateLimit(ipKey, ipLimit, ipWindowSeconds, redis);

        if (!ipResult.allowed) {
          res.setHeader('Retry-After', String(ipResult.retryAfterSeconds));
          res.status(429).json({
            error: {
              code: 'RATE_LIMITED',
              message: 'Too many requests from this IP. Please try again later.',
            },
          });
          return;
        }
      }

      // 2. Check Identity rate limit (if configured and identifier present)
      if (identityLimit && getIdentifier) {
        const rawId = await getIdentifier(req);
        if (rawId) {
          const id = normalizeIdentifier(rawId);
          const idKey = `ratelimit:id:${endpointGroup}:${id}`;
          const idResult = await checkRateLimit(
            idKey,
            identityLimit,
            identityWindowSeconds,
            redis,
          );

          if (!idResult.allowed) {
            res.setHeader('Retry-After', String(idResult.retryAfterSeconds));
            res.status(429).json({
              error: {
                code: 'RATE_LIMITED',
                message: 'Too many requests for this account. Please try again later.',
              },
            });
            return;
          }
        }
      }

      next();
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (failClosed) {
        logger.error(
          { event: 'rate_limit_fail_closed', endpointGroup, error: error.message },
          'Rate limiter Redis error; failing closed with 503',
        );
        res.status(503).json({
          error: {
            code: 'INTERNAL',
            message: 'Service temporarily unavailable',
          },
        });
        return;
      }

      logger.warn(
        { event: 'rate_limit_fail_open', endpointGroup, error: error.message },
        'Rate limiter Redis error; failing open',
      );
      next();
    }
  };
}

/**
 * General IP rate limiter mounted at middleware step 4 (300 requests / minute, fail-open).
 * PRD Section 12.5 line 788: "| Everything else | 300 per min | 600 per min per user |"
 * security.md line 120: "| Everything else | 300 per min | 600 per min per user |"
 */
export const generalIpRateLimit = createRateLimiter({
  endpointGroup: 'general',
  ipLimit: 300,
  ipWindowSeconds: 60,
  failClosed: false,
});

/**
 * Safely extracts, trims, lowercases, and bounds email identifiers for rate limiting.
 * Accepts only a string, capped at 254 characters (RFC 5321 max email length).
 * Returns undefined (falling back to IP-only rate limiting) for anything else
 * (arrays, objects, numbers, empty strings, oversized strings).
 */
export function extractEmailIdentifier(req: Request): string | undefined {
  const email = req.body?.email;
  if (typeof email !== 'string') {
    return undefined;
  }
  const trimmed = email.trim().toLowerCase();
  if (trimmed.length === 0 || trimmed.length > 254) {
    return undefined;
  }
  return trimmed;
}

/**
 * Login rate limiter: 10 per 10 min per IP, 5 per 10 min per email (fail-closed).
 * PRD Section 12.5: "| Login | 10 attempts per 10 minutes per IP | 5 failed attempts per 10 minutes per email |"
 * security.md Section 6: "| Login | 10 per 10 min | 5 per 10 min per email |"
 * Decision 0033.
 */
export const LOGIN_RATE_LIMIT_WINDOW_SECONDS = 600; // 10 minutes (Decision 0033)

export const loginRateLimit = createRateLimiter({
  endpointGroup: 'login',
  ipLimit: 10,
  ipWindowSeconds: LOGIN_RATE_LIMIT_WINDOW_SECONDS,
  identityLimit: 5,
  identityWindowSeconds: LOGIN_RATE_LIMIT_WINDOW_SECONDS,
  getIdentifier: extractEmailIdentifier,
  failClosed: true,
});

/**
 * Sign-up rate limiter: 20 per hour per IP, 5 per hour per email (fail-closed).
 * PRD Section 12.5: "| Sign-up | 20 per hour | 5 per hour per email |"
 * PRD Section 8.1 FR-AUTH-06: "Sign-up, login, magic-link request, password-reset request, and invite endpoints are rate limited in Redis, by IP and by account identifier. See section 12.5."
 * security.md Section 6: "| Sign-up | 20 per hour | 5 per hour per email |"
 */

export const signupRateLimit = createRateLimiter({
  endpointGroup: 'signup',
  ipLimit: 20,
  ipWindowSeconds: 3600,
  identityLimit: 5,
  identityWindowSeconds: 3600,
  getIdentifier: extractEmailIdentifier,
  failClosed: true,
});

/**
 * Magic link rate limiter: 20 per hour per IP, 5 per hour per email (fail-closed).
 * PRD Section 12.5 line 785: "| Magic link and password reset request | 20 per hour | 5 per hour per email |"
 * security.md line 117: "| Magic link and password reset request | 20 per hour | 5 per hour per email |"
 */
export const magicLinkRateLimit = createRateLimiter({
  endpointGroup: 'magic_link',
  ipLimit: 20,
  ipWindowSeconds: 3600,
  identityLimit: 5,
  identityWindowSeconds: 3600,
  getIdentifier: extractEmailIdentifier,
  failClosed: true,
});

/**
 * Password reset rate limiter: 20 per hour per IP, 5 per hour per email (fail-closed).
 * PRD Section 12.5 line 785: "| Magic link and password reset request | 20 per hour | 5 per hour per email |"
 * security.md line 117: "| Magic link and password reset request | 20 per hour | 5 per hour per email |"
 */
export const passwordResetRateLimit = createRateLimiter({
  endpointGroup: 'password_reset',
  ipLimit: 20,
  ipWindowSeconds: 3600,
  identityLimit: 5,
  identityWindowSeconds: 3600,
  getIdentifier: extractEmailIdentifier,
  failClosed: true,
});

/**
 * Password reset check rate limiter: 20 per hour per IP (fail-closed).
 * PRD Section 12.5 line 785, decision record 0026.
 */
export const passwordResetCheckRateLimit = createRateLimiter({
  endpointGroup: 'password_reset_check',
  ipLimit: 20,
  ipWindowSeconds: 3600,
  failClosed: true,
});

/**
 * Per-user rate limiter mounted after auth middleware (600 requests / minute per user, fail-open).
 * PRD Section 12.5 line 792: "| Everything else | 300 per min | 600 per min per user |"
 * backend-architecture.md Section 3: "The per-user rate limit runs after auth, because it needs the user id."
 */
export const perUserRateLimit = createRateLimiter({
  endpointGroup: 'user',
  identityLimit: 600,
  identityWindowSeconds: 60,
  getIdentifier: (req: Request) => req.auth?.userId,
  failClosed: false,
});

/**
 * Invite creation IP + Owner rate limiter: 60 per hour per IP, 20 per hour per Owner (fail-closed, Decision 0037).
 * PRD Section 12.5: "| Invite creation | 60 per hour | 20 per hour per Owner, 50 per day per team |"
 */
export const inviteCreateIpOwnerRateLimit = createRateLimiter({
  endpointGroup: 'invite_create',
  ipLimit: 60,
  ipWindowSeconds: 3600,
  identityLimit: 20,
  identityWindowSeconds: 3600,
  getIdentifier: (req: Request) => req.auth?.userId,
  failClosed: true,
});

/**
 * Invite creation team daily rate limiter: 50 per day per team (fail-closed, Decision 0037).
 * PRD Section 12.5: "| Invite creation | 60 per hour | 20 per hour per Owner, 50 per day per team |"
 */
export const inviteCreateTeamRateLimit = createRateLimiter({
  endpointGroup: 'invite_create_team',
  identityLimit: 50,
  identityWindowSeconds: 86400,
  getIdentifier: (req: Request) => req.params.teamId,
  failClosed: true,
});

/**
 * Invite preview rate limiter: 30 per hour per IP (fail-closed, Decision 0039).
 * PRD Section 12.5: "| Invite preview and accept | 30 per hour | 20 per hour per user (accept only) |"
 */
export const invitePreviewRateLimit = createRateLimiter({
  endpointGroup: 'invite_preview',
  ipLimit: INVITE_PREVIEW_IP_LIMIT,
  ipWindowSeconds: INVITE_PREVIEW_ACCEPT_WINDOW_SECONDS,
  failClosed: true,
});

/**
 * Invite accept rate limiter: 30 per hour per IP, 20 per hour per signed-in user (fail-closed, Decision 0039).
 * PRD Section 12.5: "| Invite preview and accept | 30 per hour | 20 per hour per user (accept only) |"
 */
export const inviteAcceptRateLimit = createRateLimiter({
  endpointGroup: 'invite_accept',
  ipLimit: INVITE_ACCEPT_IP_LIMIT,
  ipWindowSeconds: INVITE_PREVIEW_ACCEPT_WINDOW_SECONDS,
  identityLimit: INVITE_ACCEPT_USER_LIMIT,
  identityWindowSeconds: INVITE_PREVIEW_ACCEPT_WINDOW_SECONDS,
  getIdentifier: (req: Request) => req.auth?.userId,
  failClosed: true,
});

/**
 * Pending invites lookup rate limiter: 60 per hour per IP, 60 per hour per signed-in user (fail-closed).
 */
export const invitePendingListRateLimit = createRateLimiter({
  endpointGroup: 'invite_pending_list',
  ipLimit: INVITE_PENDING_LIST_IP_LIMIT,
  ipWindowSeconds: INVITE_PREVIEW_ACCEPT_WINDOW_SECONDS,
  identityLimit: INVITE_PENDING_LIST_USER_LIMIT,
  identityWindowSeconds: INVITE_PREVIEW_ACCEPT_WINDOW_SECONDS,
  getIdentifier: (req: Request) => req.auth?.userId,
  failClosed: true,
});


