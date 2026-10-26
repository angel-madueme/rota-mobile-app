import { Router, Request, Response, NextFunction, RequestHandler } from 'express';
import { AuthService } from './auth.service.js';
import {
  signupSchema,
  loginSchema,
  magicLinkRequestSchema,
  magicLinkVerifySchema,
  refreshSchema,
} from './auth.schema.js';
import {
  signupRateLimit,
  loginRateLimit,
  magicLinkRateLimit,
  perUserRateLimit,
} from '../../middleware/rateLimit.js';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';

export function createAuthRouter(
  service: AuthService = new AuthService(),
  customAuthMiddleware?: RequestHandler,
): Router {
  const router = Router();
  const auth = customAuthMiddleware ?? requireAuth();

  /**
   * POST /auth/signup (FR-AUTH-01, FR-AUTH-06, FR-AUTH-07)
   * Public endpoint, rate limited by IP (20/hr) and email (5/hr).
   * Validates body with Zod, hashes password, stores unverified user, queues verification email.
   * Always responds with envelope: { data: { message: 'Check your email' } }
   */
  router.post(
    '/signup',
    signupRateLimit,
    validateBody(signupSchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await service.signup(req.body);
        res.status(200).json({
          data: {
            message: result.message,
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * POST /auth/login (FR-AUTH-01, FR-AUTH-06, FR-AUTH-07)
   * Public endpoint, rate limited by IP (10/15min) and email (5/15min, fail-closed).
   * Verifies credentials with constant timing, rejects unverified users with 403 EMAIL_NOT_VERIFIED,
   * creates an AuthSession and RefreshToken, and returns access and refresh tokens.
   */
  router.post(
    '/login',
    loginRateLimit,
    validateBody(loginSchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await service.login(req.body);
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json({
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * POST /auth/magic-link (FR-AUTH-01, FR-AUTH-06)
   * Public endpoint, rate limited by IP (20/hr) and email (5/hr, fail-closed).
   * Invalidates earlier unused magic tokens, creates a new MAGIC token (15m expiry), and queues email.
   * Responds with identical envelope whether email exists or not: { data: { message: 'Check your email' } }
   */
  router.post(
    '/magic-link',
    magicLinkRateLimit,
    validateBody(magicLinkRequestSchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await service.requestMagicLink(req.body);
        res.status(200).json({
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * POST /auth/magic-link/verify (FR-AUTH-01, FR-AUTH-07, decision 0002)
   * Public redemption endpoint for MAGIC and VERIFY_EMAIL tokens.
   * Claims token atomically, sets emailVerifiedAt, issues an AuthSession and RefreshToken, and returns tokens.
   * Used, expired, unknown or wrong-type tokens all return 410 TOKEN_USED with "This link is no longer valid".
   */
  router.post(
    '/magic-link/verify',
    validateBody(magicLinkVerifySchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await service.verifyMagicLink(req.body);
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json({
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * POST /auth/refresh (FR-AUTH-03, decision 0005)
   * Public rotation endpoint for refresh tokens.
   * Atomically claims presented token and returns next access + refresh token pair.
   * Reuse revokes the whole family and returns 401 TOKEN_REUSED.
   * Unknown, expired, or revoked-session tokens return generic 401 UNAUTHENTICATED.
   */
  router.post(
    '/refresh',
    validateBody(refreshSchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await service.refresh(req.body);
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json({
          data: result,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * POST /auth/logout (FR-AUTH-04, N-10)
   * Authenticated endpoint, per-user rate limited (600/min).
   * Revokes the current session in DB and writes revocation to Redis.
   * Idempotent (calling it twice does not error).
   */
  router.post(
    '/logout',
    auth,
    perUserRateLimit,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.auth) {
          res.status(401).json({
            error: {
              code: 'UNAUTHENTICATED',
              message: 'Authentication required',
            },
          });
          return;
        }

        await service.revokeSession(req.auth.sessionId);
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json({
          data: {
            message: 'Logged out',
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  /**
   * POST /auth/logout-all (FR-AUTH-04, N-10)
   * Authenticated endpoint, per-user rate limited (600/min).
   * Revokes all active sessions for the user in DB and writes each session ID to Redis revocation set.
   * After commit, old access tokens are rejected on next request.
   */
  router.post(
    '/logout-all',
    auth,
    perUserRateLimit,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.auth) {
          res.status(401).json({
            error: {
              code: 'UNAUTHENTICATED',
              message: 'Authentication required',
            },
          });
          return;
        }

        await service.revokeAllUserSessions(req.auth.userId);
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json({
          data: {
            message: 'Logged out of all devices',
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

export const authRouter = createAuthRouter();

