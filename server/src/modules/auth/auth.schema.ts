import { z } from 'zod';

export const signupSchema = z
  .object({
    email: z
      .string({ required_error: 'Email is required' })
      .trim()
      .toLowerCase()
      .email('Invalid email address')
      .max(255, 'Email must be at most 255 characters'),
    password: z
      .string({ required_error: 'Password is required' })
      .min(10, 'Password must be at least 10 characters long')
      .max(128, 'Password must be at most 128 characters'),
  })
  .strict();

export type SignupInput = z.infer<typeof signupSchema>;

export const loginSchema = z
  .object({
    email: z
      .string({ required_error: 'Email is required' })
      .trim()
      .toLowerCase()
      .email('Invalid email address')
      .max(255, 'Email must be at most 255 characters'),
    password: z
      .string({ required_error: 'Password is required' })
      .min(1, 'Password is required')
      .max(128, 'Password must be at most 128 characters'),
    deviceId: z.string().trim().max(255).optional(),
  })
  .strict();

export type LoginInput = z.infer<typeof loginSchema>;

export const magicLinkRequestSchema = z
  .object({
    email: z
      .string({ required_error: 'Email is required' })
      .trim()
      .toLowerCase()
      .email('Invalid email address')
      .max(255, 'Email must be at most 255 characters'),
  })
  .strict();

export type MagicLinkRequestInput = z.infer<typeof magicLinkRequestSchema>;

export const magicLinkVerifySchema = z
  .object({
    token: z
      .string({ required_error: 'Token is required' })
      .trim()
      .min(1, 'Token is required')
      .max(500, 'Token is too long'),
    deviceId: z.string().trim().max(255).optional(),
  })
  .strict();

export type MagicLinkVerifyInput = z.infer<typeof magicLinkVerifySchema>;

export const refreshSchema = z
  .object({
    refreshToken: z
      .string({ required_error: 'Refresh token is required' })
      .trim()
      .min(1, 'Refresh token is required')
      .max(500, 'Refresh token is too long'),
  })
  .strict();

export type RefreshInput = z.infer<typeof refreshSchema>;

export const passwordResetRequestSchema = z
  .object({
    email: z
      .string({ required_error: 'Email is required' })
      .trim()
      .toLowerCase()
      .email('Invalid email address')
      .max(255, 'Email must be at most 255 characters'),
  })
  .strict();

export type PasswordResetRequestInput = z.infer<typeof passwordResetRequestSchema>;

export const passwordResetConfirmSchema = z
  .object({
    token: z
      .string({ required_error: 'Token is required' })
      .trim()
      .min(1, 'Token is required')
      .max(500, 'Token is too long'),
    password: z
      .string({ required_error: 'Password is required' })
      .min(10, 'Password must be at least 10 characters long')
      .max(128, 'Password must be at most 128 characters'),
  })
  .strict();

export type PasswordResetConfirmInput = z.infer<typeof passwordResetConfirmSchema>;

export const passwordResetCheckSchema = z
  .object({
    token: z
      .string({ required_error: 'Token is required' })
      .regex(/^[A-Za-z0-9_-]{1,128}$/, 'Invalid token format'),
  })
  .strict();

export type PasswordResetCheckInput = z.infer<typeof passwordResetCheckSchema>;


