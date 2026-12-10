import { z } from 'zod';

export const SWAP_STATUS_VALUES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;

export const swapParamsSchema = z
  .object({
    teamId: z.string({ required_error: 'teamId is required' }).min(1, 'teamId cannot be empty'),
    swapId: z.string({ required_error: 'swapId is required' }).min(1, 'swapId cannot be empty'),
  })
  .strict();

export const createSwapSchema = z
  .object({
    shiftId: z
      .string({ required_error: 'shiftId is required' })
      .trim()
      .min(1, 'shiftId cannot be empty')
      .max(64, 'shiftId must be at most 64 characters'),
    targetUserId: z
      .string({ required_error: 'targetUserId is required' })
      .trim()
      .min(1, 'targetUserId cannot be empty')
      .max(64, 'targetUserId must be at most 64 characters'),
  })
  .strict();

export const listSwapsQuerySchema = z
  .object({
    status: z.enum(SWAP_STATUS_VALUES).optional(),
  })
  .strict();

export type SwapParamsInput = z.infer<typeof swapParamsSchema>;
export type CreateSwapInput = z.infer<typeof createSwapSchema>;
export type ListSwapsQueryInput = z.infer<typeof listSwapsQuerySchema>;

export const swapResponseInputSchema = z.object({}).strict();
