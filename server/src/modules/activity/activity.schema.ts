import { z } from 'zod';
import { DEFAULT_ACTIVITY_LIMIT, MAX_ACTIVITY_CURSOR_LENGTH, MAX_ACTIVITY_LIMIT } from './activity.constants.js';

export const listActivityQuerySchema = z.object({
  limit: z.string()
    .regex(/^[1-9]\d*$/, 'Limit must be a whole number from 1 to 50')
    .transform(Number)
    .pipe(z.number().int().min(1).max(MAX_ACTIVITY_LIMIT, 'Limit must be at most 50'))
    .default(String(DEFAULT_ACTIVITY_LIMIT)),
  cursor: z.string().min(1, 'Cursor is not valid')
    .max(MAX_ACTIVITY_CURSOR_LENGTH, 'Cursor is not valid').optional(),
}).strict();

export type ListActivityQuery = z.infer<typeof listActivityQuerySchema>;
