import { Router, Request, Response, NextFunction } from 'express';
import { AuthService } from './auth.service.js';
import { signupSchema } from './auth.schema.js';
import { signupRateLimit } from '../../middleware/rateLimit.js';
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

  return router;
}

export const authRouter = createAuthRouter();
