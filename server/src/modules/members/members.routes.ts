import { Router, Request, Response, NextFunction } from 'express';
import { requireAuthChain } from '../../middleware/auth.js';
import { validateBody, validateParams } from '../../middleware/validate.js';
import { requireTeamContext, requireRole } from '../../middleware/teamContext.js';
import { memberParamsSchema, updateMemberRoleSchema } from './members.schema.js';
import { MembersService } from './members.service.js';

export function createMembersRouter(service: MembersService = new MembersService()): Router {
  const router = Router();

  // PATCH /api/v1/teams/:teamId/members/:userId - Change member role (OWNER only)
  router.patch(
    '/:teamId/members/:userId',
    ...requireAuthChain(),
    validateParams(memberParamsSchema),
    requireTeamContext(),
    requireRole('OWNER'),
    validateBody(updateMemberRoleSchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await service.updateMemberRole(
          req.params.teamId,
          req.params.userId,
          req.body,
        );
        res.status(200).json({ data: result });
      } catch (err) {
        next(err);
      }
    },
  );

  // DELETE /api/v1/teams/:teamId/members/:userId - Remove a member (OWNER only)
  router.delete(
    '/:teamId/members/:userId',
    ...requireAuthChain(),
    validateParams(memberParamsSchema),
    requireTeamContext(),
    requireRole('OWNER'),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await service.removeMember(
          req.params.teamId,
          req.params.userId,
          req.auth!.userId,
        );
        res.status(200).json({ data: result });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

export const membersRouter = createMembersRouter();
