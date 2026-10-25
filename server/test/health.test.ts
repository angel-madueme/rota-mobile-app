import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import { app } from '../src/app.js';
import { createHealthHandler } from '../src/routes/health.js';
import * as db from '../src/lib/db.js';

describe('GET /health & GET /api/v1/health', () => {
  it('returns 200 with status ok, full database checks, and request id against running services', async () => {
    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'ok',
      checks: {
        database: {
          global: 'ok',
          shard0: 'ok',
          shard1: 'ok',
        },
        redis: 'ok',
      },
    });
    expect(response.headers['x-request-id']).toBeDefined();
    expect(typeof response.headers['x-request-id']).toBe('string');
  });

  it('also responds identically on GET /api/v1/health', async () => {
    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'ok',
      checks: {
        database: {
          global: 'ok',
          shard0: 'ok',
          shard1: 'ok',
        },
        redis: 'ok',
      },
    });
    expect(response.headers['x-request-id']).toBeDefined();
  });
});

describe('Health Check Unit Tests with Mocked Clients', () => {
  it('all ok gives 200 and status ok', async () => {
    const testApp = express();
    testApp.get(
      '/health',
      createHealthHandler({
        checkGlobal: async () => '1',
        checkShard0: async () => '1',
        checkShard1: async () => '1',
        checkRedis: async () => 'PONG',
      }),
    );

    const res = await request(testApp).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: 'ok',
      checks: {
        database: {
          global: 'ok',
          shard0: 'ok',
          shard1: 'ok',
        },
        redis: 'ok',
      },
    });
  });

  it('one database failing gives 503 with that check marked fail', async () => {
    const testApp = express();
    testApp.get(
      '/health',
      createHealthHandler({
        checkGlobal: async () => '1',
        checkShard0: async () => '1',
        checkShard1: async () => {
          throw new Error('Connection refused to shard 1');
        },
        checkRedis: async () => 'PONG',
      }),
    );

    const res = await request(testApp).get('/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      status: 'degraded',
      checks: {
        database: {
          global: 'ok',
          shard0: 'ok',
          shard1: 'fail',
        },
        redis: 'ok',
      },
    });
  });

  it('global database failing gives 503 with global marked fail', async () => {
    const testApp = express();
    testApp.get(
      '/health',
      createHealthHandler({
        checkGlobal: async () => {
          throw new Error('Global database down');
        },
        checkShard0: async () => '1',
        checkShard1: async () => '1',
        checkRedis: async () => 'PONG',
      }),
    );

    const res = await request(testApp).get('/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      status: 'degraded',
      checks: {
        database: {
          global: 'fail',
          shard0: 'ok',
          shard1: 'ok',
        },
        redis: 'ok',
      },
    });
  });

  it('Redis failing gives 503 with redis marked fail', async () => {
    const testApp = express();
    testApp.get(
      '/health',
      createHealthHandler({
        checkGlobal: async () => '1',
        checkShard0: async () => '1',
        checkShard1: async () => '1',
        checkRedis: async () => {
          throw new Error('Redis connection timed out');
        },
      }),
    );

    const res = await request(testApp).get('/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      status: 'degraded',
      checks: {
        database: {
          global: 'ok',
          shard0: 'ok',
          shard1: 'ok',
        },
        redis: 'fail',
      },
    });
  });

  it('a timeout counts as fail and returns 503', async () => {
    const testApp = express();
    testApp.get(
      '/health',
      createHealthHandler({
        // Never resolves (simulating frozen network socket)
        checkGlobal: () => new Promise(() => {}),
        checkShard0: async () => '1',
        checkShard1: async () => '1',
        checkRedis: async () => 'PONG',
        timeoutMs: 30, // 30ms fast timeout for testing
      }),
    );

    const res = await request(testApp).get('/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      status: 'degraded',
      checks: {
        database: {
          global: 'fail',
          shard0: 'ok',
          shard1: 'ok',
        },
        redis: 'ok',
      },
    });
  });

  it('the response contains no secret-looking strings or raw error messages', async () => {
    const sensitiveString = 'postgresql://admin:supersecretpassword@secret-host.render.internal:5432/rota_global';
    const testApp = express();
    testApp.get(
      '/health',
      createHealthHandler({
        checkGlobal: async () => {
          throw new Error(`Connection failed: ${sensitiveString}`);
        },
        checkShard0: async () => '1',
        checkShard1: async () => '1',
        checkRedis: async () => 'PONG',
      }),
    );

    const res = await request(testApp).get('/health');
    expect(res.status).toBe(503);

    const responseText = JSON.stringify(res.body);
    expect(responseText).not.toContain('supersecretpassword');
    expect(responseText).not.toContain('secret-host');
    expect(responseText).not.toContain('admin');
    expect(responseText).not.toContain('postgresql://');
    expect(responseText).not.toContain('5432');
    expect(responseText).not.toContain('Connection failed');

    // Only expected fields
    expect(Object.keys(res.body).sort()).toEqual(['checks', 'status'].sort());
  });

  it('failure on the primary connection (write client) gives 503 with that check marked fail', async () => {
    const mockGlobalWrite = {
      $queryRawUnsafe: vi.fn().mockRejectedValue(new Error('Primary global connection lost')),
    };
    const spy = vi.spyOn(db, 'getGlobal').mockReturnValue(mockGlobalWrite as unknown as ReturnType<typeof db.getGlobal>);

    try {
      const res = await request(app).get('/health');
      expect(res.status).toBe(503);
      expect(res.body.status).toBe('degraded');
      expect(res.body.checks.database.global).toBe('fail');
      expect(spy).toHaveBeenCalledWith('write');
    } finally {
      spy.mockRestore();
    }
  });
});

describe('Reverse Proxy Trust (app.set trust proxy)', () => {
  it('has trust proxy set to 3 for Render reverse proxy chain', () => {
    expect(app.get('trust proxy')).toBe(3);
  });

  it('resolves real client IP from Render X-Forwarded-For chain', async () => {
    const testApp = express();
    testApp.set('trust proxy', 3);
    testApp.get('/ip-test', (req, res) => {
      res.json({ clientIp: req.ip });
    });

    const clientIp = '203.0.113.195';
    const cloudflareIp = '162.158.1.1';
    const renderInternal = '10.0.1.2';

    const res = await request(testApp)
      .get('/ip-test')
      .set('X-Forwarded-For', `${clientIp}, ${cloudflareIp}, ${renderInternal}`);

    expect(res.status).toBe(200);
    expect(res.body.clientIp).toBe(clientIp);
  });
});
