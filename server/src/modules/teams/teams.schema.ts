import { z } from 'zod';

export function isValidIanaTimeZone(tz: string): boolean {
  if (!tz || typeof tz !== 'string') return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const createTeamSchema = z
  .object({
    name: z
      .string({ required_error: 'Team name is required' })
      .trim()
      .min(2, 'Team name must be between 2 and 60 characters')
      .max(60, 'Team name must be between 2 and 60 characters'),
    timeZone: z
      .string({ required_error: 'Team time zone is required' })
      .refine(isValidIanaTimeZone, {
        message: 'Invalid IANA time zone',
      }),
  })
  .strict();

export const updateTeamSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Team name must be between 2 and 60 characters')
      .max(60, 'Team name must be between 2 and 60 characters')
      .optional(),
    timeZone: z
      .string()
      .refine(isValidIanaTimeZone, {
        message: 'Invalid IANA time zone',
      })
      .optional(),
  })
  .strict()
  .refine((data) => data.name !== undefined || data.timeZone !== undefined, {
    message: 'At least one field (name or timeZone) must be provided',
  });

export const teamIdParamSchema = z
  .object({
    teamId: z.string({ required_error: 'teamId is required' }).min(1, 'teamId cannot be empty'),
  })
  .strict();

export type CreateTeamInput = z.infer<typeof createTeamSchema>;
export type UpdateTeamInput = z.infer<typeof updateTeamSchema>;
