import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { getMyProfileAndTeams } from '../modules/teams/teams.service.js';

export const meRouter = Router();

// GET /api/v1/me - Profile and memberships
meRouter.get(
  '/',
  requireAuth(),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const profile = await getMyProfileAndTeams(req.auth!.userId);
      res.status(200).json({ data: profile });
    } catch (err) {
      next(err);
    }
  },
);
