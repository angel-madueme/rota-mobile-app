import { Router, Request, Response, NextFunction } from 'express';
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
} from '../../middleware/rateLimit.js';
import { validateBody } from '../../middleware/validate.js';

export function createAuthRouter(service: AuthService = new AuthService()): Router {
  const router = Router();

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

  return router;
}

export const authRouter = createAuthRouter();

