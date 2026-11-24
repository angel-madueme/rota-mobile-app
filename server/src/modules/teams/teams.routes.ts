import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import { requireTeamContext, requireRole } from '../../middleware/teamContext.js';
import {
  createTeamSchema,
  updateTeamSchema,
  teamIdParamSchema,
} from './teams.schema.js';
import {
  createTeam,
  getTeam,
  updateTeam,
  getTeamMembers,
} from './teams.service.js';

export const teamsRouter = Router();

// POST /api/v1/teams - Create a team (any verified user; creator becomes OWNER)
teamsRouter.post(
  '/',
  requireAuth(),
  validateBody(createTeamSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const team = await createTeam(req.auth!.userId, req.body);
      res.status(201).json({ data: team });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/v1/teams/:teamId - Get team details (any member)
teamsRouter.get(
  '/:teamId',
  requireAuth(),
  validateParams(teamIdParamSchema),
  requireTeamContext(),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const team = await getTeam(req.params.teamId);
      res.status(200).json({ data: team });
    } catch (err) {
      next(err);
    }
  },
);

// PATCH /api/v1/teams/:teamId - Update team name/timeZone (OWNER only)
teamsRouter.patch(
  '/:teamId',
  requireAuth(),
  validateParams(teamIdParamSchema),
  requireTeamContext(),
  requireRole('OWNER'),
  validateBody(updateTeamSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const team = await updateTeam(req.params.teamId, req.body);
      res.status(200).json({ data: team });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/v1/teams/:teamId/members - Get team roster (any member)
teamsRouter.get(
  '/:teamId/members',
  requireAuth(),
  validateParams(teamIdParamSchema),
  requireTeamContext(),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const members = await getTeamMembers(req.params.teamId);
      res.status(200).json({ data: members });
    } catch (err) {
      next(err);
    }
  },
);
