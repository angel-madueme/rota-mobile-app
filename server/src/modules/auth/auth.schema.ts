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
