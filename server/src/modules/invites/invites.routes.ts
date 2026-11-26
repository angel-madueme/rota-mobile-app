import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import { requireTeamContext, requireRole } from '../../middleware/teamContext.js';
import {
  inviteCreateIpOwnerRateLimit,
  inviteCreateTeamRateLimit,
} from '../../middleware/rateLimit.js';
import { teamIdParamSchema } from '../teams/teams.schema.js';
import { createInviteSchema, inviteParamsSchema } from './invites.schema.js';
import { InvitesService } from './invites.service.js';

export function createInvitesRouter(service: InvitesService = new InvitesService()): Router {
  const router = Router();

  // POST /api/v1/teams/:teamId/invites - Create or refresh a pending invite (OWNER only)
  router.post(
    '/:teamId/invites',
    requireAuth(),
    validateParams(teamIdParamSchema),
    requireTeamContext(),
    requireRole('OWNER'),
    inviteCreateIpOwnerRateLimit,
    inviteCreateTeamRateLimit,
    validateBody(createInviteSchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const invite = await service.createInvite(req.params.teamId, req.auth!.userId, req.body);
        res.status(201).json({ data: invite });
      } catch (err) {
        next(err);
      }
    },
  );

  // GET /api/v1/teams/:teamId/invites - List pending invites (OWNER only)
  router.get(
    '/:teamId/invites',
    requireAuth(),
    validateParams(teamIdParamSchema),
    requireTeamContext(),
    requireRole('OWNER'),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const invites = await service.listPendingInvites(req.params.teamId);
        res.status(200).json({ data: invites });
      } catch (err) {
        next(err);
      }
    },
  );

  // DELETE /api/v1/teams/:teamId/invites/:inviteId - Revoke a pending invite (OWNER only)
  router.delete(
    '/:teamId/invites/:inviteId',
    requireAuth(),
    validateParams(inviteParamsSchema),
    requireTeamContext(),
    requireRole('OWNER'),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await service.revokePendingInvite(req.params.teamId, req.params.inviteId);
        res.status(200).json({ data: result });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

export const invitesRouter = createInvitesRouter();
