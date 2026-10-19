import { z } from 'zod';

const envSchema = z.object({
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
  REDIS_URL: z.string().optional(),
  JWT_ACCESS_SECRET: z.string().default('dev-jwt-access-secret-minimum-32-characters-placeholder'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  FLUTTERWAVE_SECRET_KEY: z.string().optional(),
  FLUTTERWAVE_WEBHOOK_SECRET: z.string().optional(),
  CARD_TOKEN_ENCRYPTION_KEY: z.string().optional(),
  EXPO_ACCESS_TOKEN: z.string().optional(),
  SENTRY_DSN: z.string().optional(),
  RUN_WORKERS: z.coerce.boolean().default(false),
  CACHE_ENABLED: z.coerce.boolean().default(true),
});

export type Config = z.infer<typeof envSchema>;

function loadConfig(): Config {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const missingKeys = result.error.errors.map((err) => err.path.join('.')).join(', ');
    throw new Error(`Invalid environment configuration: ${missingKeys}`);
  }
  return result.data;
}

export const config = loadConfig();
