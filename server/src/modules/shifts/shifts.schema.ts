import { z } from 'zod';
import {
  MAX_CALENDAR_RANGE_MS,
  MAX_SHIFT_DURATION_MS,
  MAX_SHIFT_NOTE_LENGTH,
  MAX_SHIFT_TITLE_LENGTH,
} from './shifts.constants.js';

const isoUtcDateTimeSchema = z
  .string({ required_error: 'Timestamp is required' })
  .datetime({ offset: true, message: 'Must be an ISO-8601 date-time string with offset or Z' })
  .transform((val) => new Date(val));

const nullableOptionalNoteSchema = z
  .union([
    z
      .string()
      .trim()
      .max(MAX_SHIFT_NOTE_LENGTH, `Note must be at most ${MAX_SHIFT_NOTE_LENGTH} characters`)
      .transform((v) => (v.length === 0 ? null : v)),
    z.null(),
  ])
  .optional();

const nullableOptionalAssigneeSchema = z
  .union([
    z
      .string()
      .trim()
      .min(1, 'assigneeUserId cannot be empty')
      .max(64, 'assigneeUserId must be at most 64 characters'),
    z.null(),
  ])
  .optional();

export const shiftParamsSchema = z
  .object({
    teamId: z.string({ required_error: 'teamId is required' }).min(1, 'teamId cannot be empty'),
    shiftId: z.string({ required_error: 'shiftId is required' }).min(1, 'shiftId cannot be empty'),
  })
  .strict();

export const listShiftsQuerySchema = z
  .object({
    from: isoUtcDateTimeSchema,
    to: isoUtcDateTimeSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    const diffMs = data.to.getTime() - data.from.getTime();
    if (diffMs <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'to must be after from',
      });
      return;
    }
    if (diffMs > MAX_CALENDAR_RANGE_MS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'Date range cannot exceed 31 days',
      });
    }
  });

export const createShiftSchema = z
  .object({
    title: z
      .string({ required_error: 'Title is required' })
      .trim()
      .min(1, 'Title cannot be empty')
      .max(MAX_SHIFT_TITLE_LENGTH, `Title must be at most ${MAX_SHIFT_TITLE_LENGTH} characters`),
    startsAt: isoUtcDateTimeSchema,
    endsAt: isoUtcDateTimeSchema,
    assigneeUserId: nullableOptionalAssigneeSchema,
    note: nullableOptionalNoteSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    const durationMs = data.endsAt.getTime() - data.startsAt.getTime();
    if (durationMs <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endsAt'],
        message: 'endsAt must be after startsAt',
      });
      return;
    }
    if (durationMs > MAX_SHIFT_DURATION_MS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endsAt'],
        message: 'Shift cannot exceed 24 hours',
      });
    }
  });

export const updateShiftSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Title cannot be empty')
      .max(MAX_SHIFT_TITLE_LENGTH, `Title must be at most ${MAX_SHIFT_TITLE_LENGTH} characters`)
      .optional(),
    startsAt: isoUtcDateTimeSchema.optional(),
    endsAt: isoUtcDateTimeSchema.optional(),
    assigneeUserId: nullableOptionalAssigneeSchema,
    note: nullableOptionalNoteSchema,
  })
  .strict()
  .refine(
    (data) =>
      data.title !== undefined ||
      data.startsAt !== undefined ||
      data.endsAt !== undefined ||
      data.assigneeUserId !== undefined ||
      data.note !== undefined,
    {
      message: 'At least one field must be provided',
    },
  );

export type ShiftParamsInput = z.infer<typeof shiftParamsSchema>;
export type ListShiftsQueryInput = z.infer<typeof listShiftsQuerySchema>;
export type CreateShiftInput = z.infer<typeof createShiftSchema>;
export type UpdateShiftInput = z.infer<typeof updateShiftSchema>;
