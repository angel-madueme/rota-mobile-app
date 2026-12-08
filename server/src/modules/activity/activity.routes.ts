import { Router, type Request, type Response, type NextFunction } from 'express';
import { requireAuthChain } from '../../middleware/auth.js';
import { requireTeamContext } from '../../middleware/teamContext.js';
import { validateParams, validateQuery } from '../../middleware/validate.js';
import { teamIdParamSchema } from '../teams/teams.schema.js';
import { listActivityQuerySchema, type ListActivityQuery } from './activity.schema.js';
import { ActivityService } from './activity.service.js';

export function createActivityRouter(service: ActivityService = new ActivityService()): Router {
  const router = Router();
  // Minimum role: member. All roles see the same team feed (FR-PERM-01).
  router.get(
    '/:teamId/activity',
    ...requireAuthChain(),
    validateParams(teamIdParamSchema),
    requireTeamContext(),
    validateQuery(listActivityQuerySchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const page = await service.listActivity(req.teamContext!.scope, req.validatedQuery as ListActivityQuery);
        res.status(200).json({ data: page });
      } catch (err) {
        next(err);
      }
    },
  );
  return router;
}

export const activityRouter = createActivityRouter();
