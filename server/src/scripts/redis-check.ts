import { nanoid } from 'nanoid';
import { getRedis, connectAndPing, disconnectRedis } from '../lib/redis.js';
import { config } from '../config/env.js';

function getRedisHostPort(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname || 'localhost';
    const port = parsed.port || '6379';
    return `${host}:${port}`;
  } catch {
    return 'localhost:6379';
  }
}

async function runRedisCheck(): Promise<void> {
  console.log('====================================================');
  console.log('REDIS CONNECTIVITY & FUNCTIONALITY CHECK');
  console.log('====================================================\n');

  const redis = getRedis();
  const testKey = `rota:check:${nanoid(8)}`;
  const testValue = `check_val_${nanoid(8)}`;
  let allPassed = true;

  try {
    // 1. PING
    try {
      const pong = await connectAndPing(redis);
      if (pong === 'PONG') {
        console.log('[PASS] Step 1: PING returned PONG');
      } else {
        console.log(`[FAIL] Step 1: Expected PONG, got ${pong}`);
        allPassed = false;
      }
    } catch (err) {
      const target = getRedisHostPort(config.REDIS_URL);
      console.error('[FAIL] Step 1: PING failed to connect.');
      console.error(`Redis is not reachable at ${target}. In Ubuntu run: sudo service redis-server start`);
      throw err;
    }

    // 2. SET with 10-second TTL
    try {
      const setRes = await redis.set(testKey, testValue, 'EX', 10);
      if (setRes === 'OK') {
        console.log(`[PASS] Step 2: SET ${testKey} with 10s TTL`);
      } else {
        console.log(`[FAIL] Step 2: SET returned ${setRes}`);
        allPassed = false;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[FAIL] Step 2: SET failed: ${msg}`);
      allPassed = false;
    }

    // 3. GET key back
    try {
      const getVal = await redis.get(testKey);
      if (getVal === testValue) {
        console.log('[PASS] Step 3: GET returned stored value');
      } else {
        console.log(`[FAIL] Step 3: Expected "${testValue}", got "${getVal}"`);
        allPassed = false;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[FAIL] Step 3: GET failed: ${msg}`);
      allPassed = false;
    }

    // 4. Check TTL
    try {
      const ttl = await redis.ttl(testKey);
      if (ttl > 0 && ttl <= 10) {
        console.log(`[PASS] Step 4: TTL verified (${ttl}s remaining)`);
      } else {
        console.log(`[FAIL] Step 4: Unexpected TTL ${ttl}`);
        allPassed = false;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[FAIL] Step 4: TTL check failed: ${msg}`);
      allPassed = false;
    }

    // 5. Delete key
    try {
      const delCount = await redis.del(testKey);
      const exists = await redis.exists(testKey);
      if (delCount === 1 && exists === 0) {
        console.log('[PASS] Step 5: DEL successfully removed key');
      } else {
        console.log(`[FAIL] Step 5: DEL returned ${delCount}, exists=${exists}`);
        allPassed = false;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[FAIL] Step 5: DEL failed: ${msg}`);
      allPassed = false;
    }

    console.log('\n----------------------------------------------------');
    if (allPassed) {
      console.log('✔ ALL REDIS CHECKS PASSED');
    } else {
      console.error('✖ ONE OR MORE REDIS CHECKS FAILED');
      process.exitCode = 1;
    }
  } finally {
    // Ensure test key is removed even if a step failed
    try {
      await redis.del(testKey);
    } catch {
      // Ignore cleanup error
    }
    await disconnectRedis(redis);
  }
}

runRedisCheck().catch(() => {
  process.exit(1);
});
