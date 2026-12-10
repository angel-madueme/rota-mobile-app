import { Router, Request, Response, NextFunction } from 'express';
import { requireAuthChain } from '../../middleware/auth.js';
import { requireRole, requireTeamContext } from '../../middleware/teamContext.js';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate.js';
import { teamIdParamSchema } from '../teams/teams.schema.js';
import {
  createSwapSchema,
  swapResponseInputSchema,
  listSwapsQuerySchema,
  swapParamsSchema,
  type ListSwapsQueryInput,
} from './swaps.schema.js';
import { SwapsService } from './swaps.service.js';

export function createSwapsRouter(service: SwapsService = new SwapsService()): Router {
  const router = Router();

  // POST /api/v1/teams/:teamId/swaps - Request a swap for own future shift (any team member)
  router.post(
    '/:teamId/swaps',
    ...requireAuthChain(),
    validateParams(teamIdParamSchema),
    requireTeamContext(),
    validateBody(createSwapSchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const swap = await service.createSwap(
          req.teamContext!.scope,
          req.auth!.userId,
          req.body,
        );
        res.status(201).json({ data: swap });
      } catch (err) {
        next(err);
      }
    },
  );

  // GET /api/v1/teams/:teamId/swaps?status= - List team swaps (Owner/Manager: all; Staff: own/targeted)
  router.get(
    '/:teamId/swaps',
    ...requireAuthChain(),
    validateParams(teamIdParamSchema),
    requireTeamContext(),
    validateQuery(listSwapsQuerySchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const query = req.validatedQuery as ListSwapsQueryInput;
        const swaps = await service.listSwaps(
          req.teamContext!.scope,
          req.auth!.userId,
          req.teamContext!.role,
          query.status,
        );
        res.status(200).json({ data: swaps });
      } catch (err) {
        next(err);
      }
    },
  );

  // POST /api/v1/teams/:teamId/swaps/:swapId/approve - Approve pending swap (MANAGER or OWNER)
  router.post(
    '/:teamId/swaps/:swapId/approve',
    ...requireAuthChain(),
    validateParams(swapParamsSchema),
    requireTeamContext(),
    requireRole('MANAGER'),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const swap = await service.approveSwap(
          req.teamContext!.scope,
          req.auth!.userId,
          req.params.swapId,
        );
        res.status(200).json({ data: swap });
      } catch (err) {
        next(err);
      }
    },
  );

  // POST /api/v1/teams/:teamId/swaps/:swapId/reject - Reject pending swap (MANAGER or OWNER)
  router.post(
    '/:teamId/swaps/:swapId/reject',
    ...requireAuthChain(),
    validateParams(swapParamsSchema),
    requireTeamContext(),
    requireRole('MANAGER'),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const swap = await service.rejectSwap(
          req.teamContext!.scope,
          req.auth!.userId,
          req.params.swapId,
        );
        res.status(200).json({ data: swap });
      } catch (err) {
        next(err);
      }
    },
  );

  // POST /api/v1/teams/:teamId/swaps/:swapId/cancel - Cancel own pending swap (requester only)
  router.post(
    '/:teamId/swaps/:swapId/cancel',
    ...requireAuthChain(),
    validateParams(swapParamsSchema),
    requireTeamContext(),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const swap = await service.cancelSwap(
          req.teamContext!.scope,
          req.auth!.userId,
          req.teamContext!.role,
          req.params.swapId,
        );
        res.status(200).json({ data: swap });
      } catch (err) {
        next(err);
      }
    },
  );


  for (const action of ['accept', 'decline'] as const) {
    router.post(
      '/:teamId/swaps/:swapId/' + action,
      ...requireAuthChain(),
      validateParams(swapParamsSchema),
      requireTeamContext(),
      validateBody(swapResponseInputSchema),
      validateQuery(swapResponseInputSchema),
      async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
          const swap = await service.respondToSwap(
            req.teamContext!.scope, req.auth!.userId, req.params.swapId, action,
          );
          res.status(200).json({ data: swap });
        } catch (err) { next(err); }
      },
    );
  }

  return router;
}

export const swapsRouter = createSwapsRouter();
