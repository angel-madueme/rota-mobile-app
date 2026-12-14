import { Router, Request, Response, NextFunction } from 'express';
import { requireAuthChain } from '../../middleware/auth.js';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate.js';
import { requireTeamContext, requireRole } from '../../middleware/teamContext.js';
import {
  inviteCreateIpOwnerRateLimit,
  inviteCreateTeamRateLimit,
  invitePreviewRateLimit,
  inviteAcceptRateLimit,
  invitePendingListRateLimit,
} from '../../middleware/rateLimit.js';
import { teamIdParamSchema } from '../teams/teams.schema.js';
import {
  createInviteSchema,
  emptyInviteInputSchema,
  inviteIdParamSchema,
  inviteParamsSchema,
  inviteTokenSchema,
} from './invites.schema.js';
import { InvitesService } from './invites.service.js';

export function createInvitesRouter(service: InvitesService = new InvitesService()): Router {
  const router = Router();

  // POST /api/v1/teams/:teamId/invites - Create or refresh a pending invite (OWNER only)
  router.post(
    '/:teamId/invites',
    ...requireAuthChain(),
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
    ...requireAuthChain(),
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
    ...requireAuthChain(),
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

export function createInviteActionsRouter(service: InvitesService = new InvitesService()): Router {
  const router = Router();

  // POST /api/v1/invites/preview - Public preview of a pending invite (never consumes token)
  router.post(
    '/preview',
    invitePreviewRateLimit,
    validateBody(inviteTokenSchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const preview = await service.previewInvite(req.body);
        res.status(200).json({ data: preview });
      } catch (err) {
        next(err);
      }
    },
  );

  // GET /api/v1/invites/pending - List active pending invites for the verified caller's email
  router.get(
    '/pending',
    ...requireAuthChain(),
    invitePendingListRateLimit,
    validateQuery(emptyInviteInputSchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const invites = await service.listUserPendingInvites(req.auth!.userId);
        res.status(200).json({ data: invites });
      } catch (err) {
        next(err);
      }
    },
  );

  // POST /api/v1/invites/:inviteId/accept - Accept a pending invite by id (verified matching email)
  router.post(
    '/:inviteId/accept',
    ...requireAuthChain(),
    inviteAcceptRateLimit,
    validateParams(inviteIdParamSchema),
    validateBody(emptyInviteInputSchema),
    validateQuery(emptyInviteInputSchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const accepted = await service.acceptInviteById(req.auth!.userId, req.params.inviteId);
        res.status(200).json({ data: accepted });
      } catch (err) {
        next(err);
      }
    },
  );

  // POST /api/v1/invites/accept - Accept a pending invite (verified user with matching email)
  router.post(
    '/accept',
    ...requireAuthChain(),
    inviteAcceptRateLimit,
    validateBody(inviteTokenSchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const accepted = await service.acceptInvite(req.auth!.userId, req.body);
        res.status(200).json({ data: accepted });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

export const inviteActionsRouter = createInviteActionsRouter();
