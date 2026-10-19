import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';

function loadDotEnvIfNeeded() {
  if (process.env.DATABASE_URL && process.env.DIRECT_URL) return;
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

const dbEnvSchema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DIRECT_URL: z.string().min(1, 'DIRECT_URL is required'),
  DATABASE_READ_URL: z.string().min(1).optional(),
  SHARD_0_URL: z.string().min(1, 'SHARD_0_URL is required'),
  SHARD_0_DIRECT_URL: z.string().min(1, 'SHARD_0_DIRECT_URL is required'),
  SHARD_0_READ_URL: z.string().min(1).optional(),
  SHARD_1_URL: z.string().min(1, 'SHARD_1_URL is required'),
  SHARD_1_DIRECT_URL: z.string().min(1, 'SHARD_1_DIRECT_URL is required'),
  SHARD_1_READ_URL: z.string().min(1).optional(),
  SHARD_COUNT: z.coerce.number().int().positive().default(2),
});

export type DbConfig = {
  DATABASE_URL: string;
  DIRECT_URL: string;
  DATABASE_READ_URL: string;
  SHARD_0_URL: string;
  SHARD_0_DIRECT_URL: string;
  SHARD_0_READ_URL: string;
  SHARD_1_URL: string;
  SHARD_1_DIRECT_URL: string;
  SHARD_1_READ_URL: string;
  SHARD_COUNT: number;
};

export function getDbConfig(): DbConfig {
  loadDotEnvIfNeeded();
  const parsed = dbEnvSchema.parse(process.env);
  return {
    DATABASE_URL: parsed.DATABASE_URL,
    DIRECT_URL: parsed.DIRECT_URL,
    DATABASE_READ_URL: parsed.DATABASE_READ_URL || parsed.DATABASE_URL,
    SHARD_0_URL: parsed.SHARD_0_URL,
    SHARD_0_DIRECT_URL: parsed.SHARD_0_DIRECT_URL,
    SHARD_0_READ_URL: parsed.SHARD_0_READ_URL || parsed.SHARD_0_URL,
    SHARD_1_URL: parsed.SHARD_1_URL,
    SHARD_1_DIRECT_URL: parsed.SHARD_1_DIRECT_URL,
    SHARD_1_READ_URL: parsed.SHARD_1_READ_URL || parsed.SHARD_1_URL,
    SHARD_COUNT: parsed.SHARD_COUNT,
  };
}
