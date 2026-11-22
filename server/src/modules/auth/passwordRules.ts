/**
 * ROTA — Server Password Rules (Decision 0029)
 * Shared validation functions and Zod schema for password validation.
 * Enforces 6 explicit rules:
 * 1. At least 10 characters, at most 128 characters
 * 2. One uppercase letter: /[A-Z]/
 * 3. One lowercase letter: /[a-z]/
 * 4. One number: /[0-9]/
 * 5. One symbol: /[^A-Za-z0-9\s]/ (any character that is not a letter, digit or whitespace)
 * 6. No whitespace anywhere: !/\s/.test(password) (space, tab, newline, non-breaking space).
 *    Never silently trimmed or stripped.
 */

import { z } from 'zod';

export function hasWhitespace(password: string): boolean {
  return /\s/.test(password ?? '');
}

export function isPasswordValid(password: string): boolean {
  if (typeof password !== 'string' || password.length < 10 || password.length > 128) {
    return false;
  }
  if (hasWhitespace(password)) {
    return false;
  }
  return (
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /[0-9]/.test(password) &&
    /[^A-Za-z0-9\s]/.test(password)
  );
}

export const passwordRuleSchema = z
  .string({ required_error: 'Password is required' })
  .min(10, 'Password must be at least 10 characters long')
  .max(128, 'Password must be at most 128 characters')
  .superRefine((val, ctx) => {
    if (hasWhitespace(val)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Passwords can't contain spaces",
      });
    }
    if (!/[A-Z]/.test(val)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Password must contain at least one uppercase letter',
      });
    }
    if (!/[a-z]/.test(val)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Password must contain at least one lowercase letter',
      });
    }
    if (!/[0-9]/.test(val)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Password must contain at least one number',
      });
    }
    if (!/[^A-Za-z0-9\s]/.test(val)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Password must contain at least one symbol',
      });
    }
  });
