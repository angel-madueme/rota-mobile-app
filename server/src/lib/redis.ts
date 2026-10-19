import { Redis, type RedisOptions } from 'ioredis';
import { logger } from './logger.js';
import { config } from '../config/env.js';

interface CustomGlobal {
  __rota_redis_client?: Redis;
}

const customGlobal = globalThis as unknown as CustomGlobal;

/**
 * Factory function to create a new Redis connection.
 * Used for BullMQ queues/workers where separate dedicated connections are required.
 * Sets maxRetriesPerRequest: null as required by BullMQ.
 * Never logs credentials or connection URLs.
 */
export function createRedisConnection(overrides: RedisOptions = {}): Redis {
  const client = new Redis(config.REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    ...overrides,
  });

  client.on('connect', () => {
    logger.info({ event: 'redis_connect' }, 'Connected to Redis');
  });

  client.on('error', (err: Error) => {
    logger.error({ event: 'redis_error', error: err.message }, 'Redis connection error');
  });

  client.on('close', () => {
    logger.info({ event: 'redis_close' }, 'Redis connection closed');
  });

  return client;
}

/**
 * Accessor for singleton Redis client stored on globalThis (matching db.ts pattern).
 */
export function getRedis(): Redis {
  if (!customGlobal.__rota_redis_client) {
    customGlobal.__rota_redis_client = createRedisConnection();
  }
  return customGlobal.__rota_redis_client;
}

/**
 * Helper to ensure connection is established and verify responsiveness via PING.
 */
export async function connectAndPing(client: Redis = getRedis()): Promise<'PONG'> {
  if (client.status === 'wait') {
    await client.connect();
  }
  const pong = await client.ping();
  return pong as 'PONG';
}

/**
 * Clean shutdown function calling quit() with fallback to disconnect().
 */
export async function disconnectRedis(client?: Redis): Promise<void> {
  const target = client ?? customGlobal.__rota_redis_client;
  if (!target) return;

  try {
    if (target.status !== 'end' && target.status !== 'wait') {
      await target.quit();
    } else {
      target.disconnect();
    }
  } catch {
    target.disconnect();
  } finally {
    if (!client) {
      delete customGlobal.__rota_redis_client;
    }
  }
}
