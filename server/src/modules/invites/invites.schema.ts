import { z } from 'zod';

export const createInviteSchema = z
  .object({
    email: z
      .string({ required_error: 'Email is required' })
      .trim()
      .toLowerCase()
      .email('Invalid email address')
      .max(255, 'Email must be at most 255 characters'),
    role: z.enum(['MANAGER', 'STAFF'], {
      errorMap: () => ({ message: 'Role must be MANAGER or STAFF' }),
    }),
  })
  .strict();

export const inviteParamsSchema = z
  .object({
    teamId: z.string({ required_error: 'teamId is required' }).min(1, 'teamId cannot be empty'),
    inviteId: z.string({ required_error: 'inviteId is required' }).min(1, 'inviteId cannot be empty'),
  })
  .strict();

export const inviteTokenSchema = z
  .object({
    token: z
      .string({ required_error: 'Token is required' })
      .trim()
      .min(1, 'Token is required')
      .max(500, 'Token is too long'),
  })
  .strict();

export type CreateInviteInput = z.infer<typeof createInviteSchema>;
export type InviteParamsInput = z.infer<typeof inviteParamsSchema>;
export type InviteTokenInput = z.infer<typeof inviteTokenSchema>;
