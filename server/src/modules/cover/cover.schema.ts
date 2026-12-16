import { z } from 'zod';

export const COVER_OFFER_STATUS_VALUES = ['PENDING', 'APPROVED', 'DECLINED', 'CANCELLED'] as const;

export const coverShiftParamsSchema = z
  .object({
    teamId: z.string({ required_error: 'teamId is required' }).min(1, 'teamId cannot be empty'),
    shiftId: z.string({ required_error: 'shiftId is required' }).min(1, 'shiftId cannot be empty'),
  })
  .strict();

export const coverOfferParamsSchema = z
  .object({
    teamId: z.string({ required_error: 'teamId is required' }).min(1, 'teamId cannot be empty'),
    offerId: z.string({ required_error: 'offerId is required' }).min(1, 'offerId cannot be empty'),
  })
  .strict();

export const listCoverOffersQuerySchema = z
  .object({
    status: z.enum(COVER_OFFER_STATUS_VALUES).optional(),
  })
  .strict();

export const emptyCoverBodySchema = z.preprocess(
  (val) => (val === undefined ? {} : val),
  z.object({}).strict(),
);

export const emptyCoverQuerySchema = z.object({}).strict();

export type CoverShiftParamsInput = z.infer<typeof coverShiftParamsSchema>;
export type CoverOfferParamsInput = z.infer<typeof coverOfferParamsSchema>;
export type ListCoverOffersQueryInput = z.infer<typeof listCoverOffersQuerySchema>;
