import { Router, Request, Response } from 'express';
import { getGlobal, getShardClient } from '../lib/db.js';
import { getRedis } from '../lib/redis.js';

export type CheckStatus = 'ok' | 'fail';

export interface HealthCheckDatabaseDetails {
  global: CheckStatus;
  shard0: CheckStatus;
  shard1: CheckStatus;
}

export interface HealthCheckResult {
  status: 'ok' | 'degraded';
  checks: {
    database: HealthCheckDatabaseDetails;
    redis: CheckStatus;
  };
}

export interface HealthCheckers {
  checkGlobal?: () => Promise<unknown>;
  checkShard0?: () => Promise<unknown>;
  checkShard1?: () => Promise<unknown>;
  checkRedis?: () => Promise<unknown>;
  timeoutMs?: number;
}

/**
 * Runs a check with a strict timeout.
 * Rejections or timeouts resolve to 'fail'. Never returns or logs error details, hostnames, or secrets.
 */
export async function checkWithTimeout(
  fn: () => Promise<unknown>,
  timeoutMs: number
): Promise<CheckStatus> {
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<CheckStatus>((resolve) => {
    timer = setTimeout(() => resolve('fail'), timeoutMs);
  });

  try {
    const res = await Promise.race([
      fn()
        .then(() => 'ok' as const)
        .catch(() => 'fail' as const),
      timeoutPromise,
    ]);
    return res;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Performs database and Redis health checks in parallel.
 * Returns HTTP 200 with status: 'ok' when all pass,
 * or status: 'degraded' (HTTP 503) showing 'fail' for failed components.
 */
export async function performHealthCheck(checkers: HealthCheckers = {}): Promise<HealthCheckResult> {
  const timeoutMs =
    checkers.timeoutMs ??
    (process.env.HEALTH_CHECK_TIMEOUT_MS ? parseInt(process.env.HEALTH_CHECK_TIMEOUT_MS, 10) : 5000);

  const checkGlobal = checkers.checkGlobal ?? (() => getGlobal('write').$queryRawUnsafe('SELECT 1'));
  const checkShard0 = checkers.checkShard0 ?? (() => getShardClient(0, 'write').$queryRawUnsafe('SELECT 1'));
  const checkShard1 = checkers.checkShard1 ?? (() => getShardClient(1, 'write').$queryRawUnsafe('SELECT 1'));
  const checkRedis = checkers.checkRedis ?? (async () => {
    const redis = getRedis();
    if (redis.status === 'wait') {
      await redis.connect();
    }
    const pong = await redis.ping();
    if (pong !== 'PONG') {
      throw new Error('PING failed');
    }
  });

  const [globalStatus, shard0Status, shard1Status, redisStatus] = await Promise.all([
    checkWithTimeout(checkGlobal, timeoutMs),
    checkWithTimeout(checkShard0, timeoutMs),
    checkWithTimeout(checkShard1, timeoutMs),
    checkWithTimeout(checkRedis, timeoutMs),
  ]);

  const allOk =
    globalStatus === 'ok' &&
    shard0Status === 'ok' &&
    shard1Status === 'ok' &&
    redisStatus === 'ok';

  return {
    status: allOk ? 'ok' : 'degraded',
    checks: {
      database: {
        global: globalStatus,
        shard0: shard0Status,
        shard1: shard1Status,
      },
      redis: redisStatus,
    },
  };
}

export function createHealthHandler(checkers?: HealthCheckers) {
  return async (_req: Request, res: Response) => {
    const result = await performHealthCheck(checkers);
    const httpStatus = result.status === 'ok' ? 200 : 503;
    res.status(httpStatus).json(result);
  };
}

export const healthRouter = Router();
const defaultHandler = createHealthHandler();

healthRouter.get('/health', defaultHandler);
healthRouter.get('/api/v1/health', defaultHandler);
