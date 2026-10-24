import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';

function loadDotEnvIfNeeded() {
  if (process.env.REDIS_URL && process.env.NODE_ENV) return;
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), 'server', '.env'),
    path.resolve(process.cwd(), '..', '.env'),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      const content = fs.readFileSync(file, 'utf8');
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const idx = trimmed.indexOf('=');
        if (idx !== -1) {
          const key = trimmed.slice(0, idx).trim();
          let val = trimmed.slice(idx + 1).trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          if (process.env[key] === undefined) {
            process.env[key] = val;
          }
        }
      }
      break;
    }
  }
}

export const DEV_JWT_ACCESS_SECRET_PLACEHOLDER =
  'dev-jwt-access-secret-minimum-32-characters-placeholder';

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().default(3000),
    PUBLIC_BASE_URL: z.string().url().default('http://localhost:3000'),
    APP_SCHEME: z.string().default('rota'),
    DATABASE_URL: z.string().optional(),
    DIRECT_URL: z.string().optional(),
    DATABASE_READ_URL: z.string().optional(),
    SHARD_0_URL: z.string().optional(),
    SHARD_0_DIRECT_URL: z.string().optional(),
    SHARD_0_READ_URL: z.string().optional(),
    SHARD_1_URL: z.string().optional(),
    SHARD_1_DIRECT_URL: z.string().optional(),
    SHARD_1_READ_URL: z.string().optional(),
    SHARD_COUNT: z.coerce.number().default(2),
    REDIS_URL: z
      .string({ required_error: 'REDIS_URL is required' })
      .min(1, 'REDIS_URL is required')
      .refine(
        (val) => val.startsWith('redis://') || val.startsWith('rediss://'),
        { message: 'REDIS_URL must start with redis:// or rediss://' },
      ),
    JWT_ACCESS_SECRET: z.string().default(DEV_JWT_ACCESS_SECRET_PLACEHOLDER),
    // 6. Email (SMTP)
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().optional(),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    SMTP_FROM: z.string().optional(),
    EMAIL_FROM: z.string().optional(),
    FLUTTERWAVE_PUBLIC_KEY: z.string().optional(),
    FLUTTERWAVE_SECRET_KEY: z.string().optional(),
    FLUTTERWAVE_WEBHOOK_SECRET_HASH: z.string().optional(),
    FLUTTERWAVE_MERCHANT_COUNTRY: z.string().optional(),
    CARD_TOKEN_ENCRYPTION_KEY: z.string().optional(),
    EXPO_ACCESS_TOKEN: z.string().optional(),
    SENTRY_DSN: z.string().optional(),
    RUN_WORKERS: z.coerce.boolean().default(false),
    CACHE_ENABLED: z.coerce.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production') {
      const secret = data.JWT_ACCESS_SECRET?.trim();
      if (!secret) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_ACCESS_SECRET'],
          message: 'JWT_ACCESS_SECRET is required in production and cannot be empty',
        });
      } else if (secret === DEV_JWT_ACCESS_SECRET_PLACEHOLDER) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_ACCESS_SECRET'],
          message: 'JWT_ACCESS_SECRET cannot equal the development placeholder in production',
        });
      } else if (secret.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_ACCESS_SECRET'],
          message: 'JWT_ACCESS_SECRET must be at least 32 characters in production',
        });
      }
    }
  });

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  loadDotEnvIfNeeded();
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const errorMessages = result.error.errors
      .map((err) => `${err.path.join('.')}: ${err.message}`)
      .join(', ');
    throw new Error(`Invalid environment configuration: ${errorMessages}`);
  }
  return result.data;
}

export const config = loadConfig();

