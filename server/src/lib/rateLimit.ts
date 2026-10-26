import type { Redis } from 'ioredis';
import { getRedis } from './redis.js';

export interface RateLimitCheckResult {
  allowed: boolean;
  current: number;
  limit: number;
  retryAfterSeconds: number;
}

const RATE_LIMIT_LUA = `
local current = redis.call('INCR', KEYS[1])
local ttl = redis.call('TTL', KEYS[1])
if ttl < 0 then
    redis.call('EXPIRE', KEYS[1], ARGV[1])
    ttl = tonumber(ARGV[1])
end
return { current, ttl }
`;

/**
 * Checks and increments a rate limit key atomically in Redis.
 * Returns whether the request is allowed and the remaining retry-after duration.
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  redisClient: Redis = getRedis(),
): Promise<RateLimitCheckResult> {
  const result = (await redisClient.eval(
    RATE_LIMIT_LUA,
    1,
    key,
    windowSeconds,
  )) as [number, number];

  const current = Number(result[0]);
  const ttl = Number(result[1]);
  const retryAfterSeconds = ttl > 0 ? ttl : windowSeconds;

  return {
    allowed: current <= limit,
    current,
    limit,
    retryAfterSeconds,
  };
}

/**
 * Helper to normalize account identifiers (such as emails) for rate limiting keys.
 * Accepts only a string, trims and lowercases it, and caps it at 254 characters.
 */
export function normalizeIdentifier(id: string): string {
  if (typeof id !== 'string') return '';
  return id.trim().toLowerCase().slice(0, 254);
}
