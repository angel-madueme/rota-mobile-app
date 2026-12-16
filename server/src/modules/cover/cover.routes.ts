import { Router, Request, Response, NextFunction } from 'express';
import { requireAuthChain } from '../../middleware/auth.js';
import { requireRole, requireTeamContext } from '../../middleware/teamContext.js';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate.js';
import { teamIdParamSchema } from '../teams/teams.schema.js';
import {
  coverOfferParamsSchema,
  coverShiftParamsSchema,
  emptyCoverBodySchema,
  emptyCoverQuerySchema,
  listCoverOffersQuerySchema,
  type ListCoverOffersQueryInput,
} from './cover.schema.js';
import { CoverService } from './cover.service.js';

export function createCoverRouter(service: CoverService = new CoverService()): Router {
  const router = Router();

  // POST /api/v1/teams/:teamId/shifts/:shiftId/cover - Put assigned future shift out for cover (assigned member only)
  router.post(
    '/:teamId/shifts/:shiftId/cover',
    ...requireAuthChain(),
    validateParams(coverShiftParamsSchema),
    requireTeamContext(),
    validateBody(emptyCoverBodySchema),
    validateQuery(emptyCoverQuerySchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const shift = await service.requestCover(
          req.teamContext!.scope,
          req.auth!.userId,
          req.params.shiftId,
        );
        res.status(200).json({ data: shift });
      } catch (err) {
        next(err);
      }
    },
  );

  // DELETE /api/v1/teams/:teamId/shifts/:shiftId/cover - Cancel active cover request (assigned member only)
  router.delete(
    '/:teamId/shifts/:shiftId/cover',
    ...requireAuthChain(),
    validateParams(coverShiftParamsSchema),
    requireTeamContext(),
    validateQuery(emptyCoverQuerySchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const shift = await service.cancelCoverRequest(
          req.teamContext!.scope,
          req.auth!.userId,
          req.params.shiftId,
        );
        res.status(200).json({ data: shift });
      } catch (err) {
        next(err);
      }
    },
  );

  // POST /api/v1/teams/:teamId/shifts/:shiftId/cover-offers - Offer to cover an open shift (any member except assignee)
  router.post(
    '/:teamId/shifts/:shiftId/cover-offers',
    ...requireAuthChain(),
    validateParams(coverShiftParamsSchema),
    requireTeamContext(),
    validateBody(emptyCoverBodySchema),
    validateQuery(emptyCoverQuerySchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const offer = await service.createCoverOffer(
          req.teamContext!.scope,
          req.auth!.userId,
          req.params.shiftId,
        );
        res.status(201).json({ data: offer });
      } catch (err) {
        next(err);
      }
    },
  );

  // GET /api/v1/teams/:teamId/cover-offers?status= - List team cover offers (Managers/Owner: all; Staff: own)
  router.get(
    '/:teamId/cover-offers',
    ...requireAuthChain(),
    validateParams(teamIdParamSchema),
    requireTeamContext(),
    validateQuery(listCoverOffersQuerySchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const query = req.validatedQuery as ListCoverOffersQueryInput;
        const offers = await service.listCoverOffers(
          req.teamContext!.scope,
          req.auth!.userId,
          req.teamContext!.role,
          query.status,
        );
        res.status(200).json({ data: offers });
      } catch (err) {
        next(err);
      }
    },
  );

  // POST /api/v1/teams/:teamId/cover-offers/:offerId/withdraw - Withdraw own pending offer (offerer only)
  router.post(
    '/:teamId/cover-offers/:offerId/withdraw',
    ...requireAuthChain(),
    validateParams(coverOfferParamsSchema),
    requireTeamContext(),
    validateBody(emptyCoverBodySchema),
    validateQuery(emptyCoverQuerySchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const offer = await service.withdrawCoverOffer(
          req.teamContext!.scope,
          req.auth!.userId,
          req.params.offerId,
        );
        res.status(200).json({ data: offer });
      } catch (err) {
        next(err);
      }
    },
  );

  // POST /api/v1/teams/:teamId/cover-offers/:offerId/approve - Approve pending cover offer (MANAGER or OWNER)
  router.post(
    '/:teamId/cover-offers/:offerId/approve',
    ...requireAuthChain(),
    validateParams(coverOfferParamsSchema),
    requireTeamContext(),
    requireRole('MANAGER'),
    validateBody(emptyCoverBodySchema),
    validateQuery(emptyCoverQuerySchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const offer = await service.approveCoverOffer(
          req.teamContext!.scope,
          req.auth!.userId,
          req.params.offerId,
        );
        res.status(200).json({ data: offer });
      } catch (err) {
        next(err);
      }
    },
  );

  // POST /api/v1/teams/:teamId/cover-offers/:offerId/decline - Decline pending cover offer (MANAGER or OWNER)
  router.post(
    '/:teamId/cover-offers/:offerId/decline',
    ...requireAuthChain(),
    validateParams(coverOfferParamsSchema),
    requireTeamContext(),
    requireRole('MANAGER'),
    validateBody(emptyCoverBodySchema),
    validateQuery(emptyCoverQuerySchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const offer = await service.declineCoverOffer(
          req.teamContext!.scope,
          req.auth!.userId,
          req.params.offerId,
        );
        res.status(200).json({ data: offer });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

export const coverRouter = createCoverRouter();
