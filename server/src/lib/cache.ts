import type { Redis } from 'ioredis';
import { config } from '../config/env.js';
import { getRedis } from './redis.js';
import { logger } from './logger.js';

export const CALENDAR_CACHE_TTL_SECONDS = 60;
export const MAX_CALENDAR_CACHE_KEY_LENGTH = 200;
export const ROSTER_CACHE_TTL_SECONDS = 300;

export interface CacheLogger {
  warn: (obj: object, msg: string) => void;
}

export interface CacheOptions {
  redisClient?: Redis;
  enabled?: boolean;
  log?: CacheLogger;
}

/**
 * Builds the Redis version-counter key for a team's shift calendar cache.
 */
export function buildCalendarVersionKey(teamId: string): string {
  return `calver:${teamId}`;
}

/**
 * Builds the Redis version-counter key for a team's roster cache.
 */
export function buildRosterVersionKey(teamId: string): string {
  return `rosterver:${teamId}`;
}

/**
 * Builds the versioned roster cache key for a single team.
 */
export function buildRosterCacheKey(teamId: string, version: string): string {
  return `roster:${teamId}:v${version}`;
}

/**
 * Builds the versioned calendar cache key using normalized UTC millisecond ISO timestamps.
 * Returns null if the resulting key exceeds MAX_CALENDAR_CACHE_KEY_LENGTH.
 */
export function buildCalendarCacheKey(
  teamId: string,
  version: string,
  from: Date,
  to: Date,
): string | null {
  const normalizedFrom = from.toISOString();
  const normalizedTo = to.toISOString();
  const key = `cal:${teamId}:v${version}:${normalizedFrom}:${normalizedTo}`;
  if (key.length > MAX_CALENDAR_CACHE_KEY_LENGTH) {
    return null;
  }
  return key;
}

/**
 * Reads a JSON value from Redis cache. Never throws; falls back cleanly to null on Redis or parse error.
 */
export async function getCachedJson<T>(key: string, options: CacheOptions = {}): Promise<T | null> {
  const enabled = options.enabled ?? config.CACHE_ENABLED;
  if (!enabled) {
    return null;
  }

  const redis = options.redisClient ?? getRedis();
  const log = options.log ?? logger;

  try {
    const raw = await redis.get(key);
    if (!raw) {
      return null;
    }
    return JSON.parse(raw) as T;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    log.warn({ event: 'cache_read_failed', key, error: message }, 'Cache read failed; falling back to DB');
    return null;
  }
}

/**
 * Stores a JSON value in Redis cache with an explicit TTL in seconds. Never throws.
 */
export async function setCachedJson(
  key: string,
  value: unknown,
  ttlSeconds: number,
  options: CacheOptions = {},
): Promise<void> {
  const enabled = options.enabled ?? config.CACHE_ENABLED;
  if (!enabled) {
    return;
  }

  const redis = options.redisClient ?? getRedis();
  const log = options.log ?? logger;

  try {
    await redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    log.warn({ event: 'cache_write_failed', key, error: message }, 'Cache write failed; continuing');
  }
}

/**
 * Reads a cache version counter, returning "0" if missing or if Redis fails.
 */
export async function getCacheVersion(versionKey: string, options: CacheOptions = {}): Promise<string | null> {
  const enabled = options.enabled ?? config.CACHE_ENABLED;
  if (!enabled) {
    return null;
  }

  const redis = options.redisClient ?? getRedis();
  const log = options.log ?? logger;

  try {
    const current = await redis.get(versionKey);
    return current ?? '0';
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    log.warn(
      { event: 'cache_version_read_failed', key: versionKey, error: message },
      'Cache version lookup failed; falling back to DB',
    );
    return null;
  }
}

/**
 * Atomically increments a cache version counter in Redis.
 * Must be called ONLY after the database transaction has committed. Never throws.
 */
export async function bumpCacheVersion(versionKey: string, options: CacheOptions = {}): Promise<void> {
  const enabled = options.enabled ?? config.CACHE_ENABLED;
  if (!enabled) {
    return;
  }

  const redis = options.redisClient ?? getRedis();
  const log = options.log ?? logger;

  try {
    await redis.incr(versionKey);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    log.warn(
      { event: 'cache_invalidation_failed', key: versionKey, error: message },
      'Cache version bump failed after DB commit; continuing without failing request',
    );
  }
}
