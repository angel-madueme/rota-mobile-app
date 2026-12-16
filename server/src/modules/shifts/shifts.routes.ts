import { Router, Request, Response, NextFunction } from 'express';
import { requireAuthChain } from '../../middleware/auth.js';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate.js';
import { requireRole, requireTeamContext } from '../../middleware/teamContext.js';
import { teamIdParamSchema } from '../teams/teams.schema.js';
import {
  createShiftSchema,
  listShiftsQuerySchema,
  shiftParamsSchema,
  updateShiftSchema,
  type ListShiftsQueryInput,
} from './shifts.schema.js';
import { ShiftsService } from './shifts.service.js';

export function createShiftsRouter(service: ShiftsService = new ShiftsService()): Router {
  const router = Router();

  // GET /api/v1/teams/:teamId/shifts?from&to - List shifts in team calendar range (any member)
  router.get(
    '/:teamId/shifts',
    ...requireAuthChain(),
    validateParams(teamIdParamSchema),
    requireTeamContext(),
    validateQuery(listShiftsQuerySchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const query = req.validatedQuery as ListShiftsQueryInput;
        const shifts = await service.listShifts(req.teamContext!.scope, query.from, query.to);
        res.status(200).json({ data: shifts });
      } catch (err) {
        next(err);
      }
    },
  );

  // GET /api/v1/teams/:teamId/shifts/:shiftId - Get one shift detail (any member)
  router.get(
    '/:teamId/shifts/:shiftId',
    ...requireAuthChain(),
    validateParams(shiftParamsSchema),
    requireTeamContext(),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const shift = await service.getShiftById(req.teamContext!.scope, req.params.shiftId);
        res.status(200).json({ data: shift });
      } catch (err) {
        next(err);
      }
    },
  );

  // POST /api/v1/teams/:teamId/shifts - Create a shift (MANAGER or OWNER)
  router.post(
    '/:teamId/shifts',
    ...requireAuthChain(),
    validateParams(teamIdParamSchema),
    requireTeamContext(),
    requireRole('MANAGER'),
    validateBody(createShiftSchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const shift = await service.createShift(
          req.teamContext!.scope,
          req.auth!.userId,
          req.body,
        );
        res.status(201).json({ data: shift });
      } catch (err) {
        next(err);
      }
    },
  );

  // PATCH /api/v1/teams/:teamId/shifts/:shiftId - Update a shift (MANAGER or OWNER)
  router.patch(
    '/:teamId/shifts/:shiftId',
    ...requireAuthChain(),
    validateParams(shiftParamsSchema),
    requireTeamContext(),
    requireRole('MANAGER'),
    validateBody(updateShiftSchema),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const shift = await service.updateShift(
          req.teamContext!.scope,
          req.auth!.userId,
          req.params.shiftId,
          req.body,
        );
        res.status(200).json({ data: shift });
      } catch (err) {
        next(err);
      }
    },
  );

  // DELETE /api/v1/teams/:teamId/shifts/:shiftId - Hard-delete a shift (MANAGER or OWNER)
  router.delete(
    '/:teamId/shifts/:shiftId',
    ...requireAuthChain(),
    validateParams(shiftParamsSchema),
    requireTeamContext(),
    requireRole('MANAGER'),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await service.deleteShift(
          req.teamContext!.scope,
          req.auth!.userId,
          req.params.shiftId,
        );
        res.status(200).json({ data: result });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

export const shiftsRouter = createShiftsRouter();
