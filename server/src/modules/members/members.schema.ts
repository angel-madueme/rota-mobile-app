import { z } from 'zod';

export const memberParamsSchema = z
  .object({
    teamId: z.string({ required_error: 'teamId is required' }).min(1, 'teamId cannot be empty'),
    userId: z.string({ required_error: 'userId is required' }).min(1, 'userId cannot be empty'),
  })
  .strict();

export const updateMemberRoleSchema = z
  .object({
    role: z.enum(['MANAGER', 'STAFF'], {
      errorMap: () => ({ message: 'Role must be MANAGER or STAFF' }),
    }),
  })
  .strict();

export type MemberParamsInput = z.infer<typeof memberParamsSchema>;
export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;
