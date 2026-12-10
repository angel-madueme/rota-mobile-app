import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { nanoid } from 'nanoid';
import { app } from '../src/app.js';
import { config } from '../src/config/env.js';
import { getGlobal, getShardClient } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { assignShardIndex } from '../src/lib/shard-routing.js';
import { signAccessToken } from '../src/lib/tokens.js';
import { ACTIVITY_EVENT_TYPES } from '../src/modules/activity/activity.types.js';
import { ActivityRepository } from '../src/modules/activity/activity.repository.js';
import { decodeActivityCursor, encodeActivityCursor } from '../src/modules/activity/activity.cursor.js';
import type { Prisma } from '../src/generated/shard/index.js';

describe('Phase 24 activity feed', () => {
  const db = getGlobal('write');
  const redis = getRedis();
  const users: Array<{ id: string; token: string }> = [];
  const teams: Array<{ teamId: string; shardIndex: number }> = [];
  const keys = new Set<string>();
  const instant = new Date('2026-12-08T09:00:00.123Z');
  let ip = 0;

  function get(teamIndex = 0, userIndex = 0) {
    const address = '198.18.24.' + (++ip % 250 + 1);
    keys.add('ratelimit:ip:general:' + address);
    return request(app).get('/api/v1/teams/' + teams[teamIndex].teamId + '/activity')
      .set('X-Forwarded-For', address + ', 162.158.1.1, 10.0.1.2')
      .set('Authorization', 'Bearer ' + users[userIndex].token);
  }

  async function seed(count: number, teamIndex = 0) {
    const scope = teams[teamIndex];
    const types = Object.values(ACTIVITY_EVENT_TYPES);
    const eventPrefix = nanoid(12).toLowerCase().replace(/[-_]/g, 'a');
    const rows = Array.from({ length: count }, (_, index) => ({
      id: eventPrefix + String(index).padStart(6, '0'),
      teamId: scope.teamId,
      type: types[index % types.length],
      actorId: 'former_member',
      subjectId: nanoid(),
      payload: {
        actorEmail: 'former@example.com',
        assigneeEmail: 'previous@example.com',
        note: 'Stored snapshot',
      },
      // Bursts share the exact same millisecond across the Prisma/raw SQL boundary.
      createdAt: new Date(instant.getTime() - Math.floor(index / 5) * 1000),
    }));
    await getShardClient(scope.shardIndex).activityEvent.createMany({ data: rows });
    return rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() ||
      (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  }

  beforeAll(async () => {
    if (redis.status === 'wait') await redis.connect();
    for (let index = 0; index < 4; index++) {
      const id = nanoid();
      const sid = nanoid();
      await db.user.create({ data: { id, email: id.toLowerCase() + '@example.com', emailVerifiedAt: instant } });
      await db.authSession.create({ data: { id: sid, userId: id, familyId: nanoid() } });
      users.push({ id, token: signAccessToken({ sub: id, sid }, config.JWT_ACCESS_SECRET) });
      keys.add('ratelimit:id:user:' + id.toLowerCase());
    }
    for (const shardIndex of [0, 1]) {
      let teamId = nanoid();
      while (assignShardIndex(teamId, 2) !== shardIndex) teamId = nanoid();
      await db.team.create({ data: {
        id: teamId, name: 'Phase 24 test', timeZone: 'Africa/Lagos',
        ownerId: users[0].id, shardIndex,
      } });
      teams.push({ teamId, shardIndex });
      await db.membership.createMany({ data: (['OWNER', 'MANAGER', 'STAFF'] as const).map((role, index) => ({
        id: nanoid(), teamId, userId: users[index].id, role,
      })) });
    }
  });

  beforeEach(async () => {
    for (const scope of teams) {
      await getShardClient(scope.shardIndex).activityEvent.deleteMany({ where: { teamId: scope.teamId } });
    }
    await redis.del(...users.map((user) => 'ratelimit:id:user:' + user.id.toLowerCase()));
  });

  afterEach(() => { vi.restoreAllMocks(); });

  afterAll(async () => {
    for (const scope of teams) {
      await getShardClient(scope.shardIndex).activityEvent.deleteMany({ where: { teamId: scope.teamId } });
    }
    await db.membership.deleteMany({ where: { teamId: { in: teams.map((team) => team.teamId) } } });
    await db.team.deleteMany({ where: { id: { in: teams.map((team) => team.teamId) } } });
    await db.user.deleteMany({ where: { id: { in: users.map((user) => user.id) } } });
    if (keys.size) await redis.del(...keys);
  });

  it('walks first, middle and last pages with timestamp ties, no gaps and no duplicates', async () => {
    const expected = await seed(23);
    const found: string[] = [];
    let cursor: string | null = null;
    const sizes: number[] = [];
    do {
      expect(sizes.length).toBeLessThan(10);
      const response = await get().query({ limit: 4, ...(cursor ? { cursor } : {}) });
      expect(response.status).toBe(200);
      expect(response.headers['x-request-id']).toBeTruthy();
      found.push(...response.body.data.items.map((item: { id: string }) => item.id));
      sizes.push(response.body.data.items.length);
      cursor = response.body.data.nextCursor;
    } while (cursor);
    expect(sizes).toEqual([4, 4, 4, 4, 4, 3]);
    expect(found).toEqual(expected.map((row) => row.id));
    expect(new Set(found).size).toBe(23);
  });

  it('keeps page two stable when a new event arrives after page one', async () => {
    const expected = await seed(12);
    const first = await get().query({ limit: 5 });
    await getShardClient(teams[0].shardIndex).activityEvent.create({ data: {
      ...expected[0], id: nanoid(), createdAt: new Date(instant.getTime() + 1000),
    } });
    const second = await get().query({ limit: 5, cursor: first.body.data.nextCursor });
    expect(second.body.data.items.map((item: { id: string }) => item.id)).toEqual(expected.slice(5, 10).map((row) => row.id));
  });

  it('uses default 20 and maximum 50 with the cursor from the last returned row', async () => {
    const expected = await seed(51);
    const first = await get();
    const max = await get().query({ limit: 50 });
    expect(first.body.data.items).toHaveLength(20);
    expect(max.body.data.items).toHaveLength(50);
    expect(decodeActivityCursor(first.body.data.nextCursor, config.JWT_ACCESS_SECRET).id).toBe(expected[19].id);
    const last = await get().query({ limit: 50, cursor: max.body.data.nextCursor });
    expect(last.body.data.items).toHaveLength(1);
    expect(last.body.data.nextCursor).toBeNull();
  });

  it.each(['51', '0', '-1', '1.5', 'abc', '', '1e1', ' 2', '9007199254740993'])(
    'rejects invalid limit %j with VALIDATION_ERROR', async (limit) => {
      const response = await get().query({ limit });
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    },
  );

  it.each([
    { cursor: 'garbage' }, { cursor: '' }, { cursor: 'x'.repeat(513) },
    { limit: ['1', '2'] }, { cursor: ['abc', 'def'] }, { extra: 'ignored' },
  ])('rejects malformed cursor or strict query %j', async (query) => {
    const response = await get().query(query);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(response.body)).not.toMatch(/SELECT|Prisma|stack|tokenHash/);
  });

  it('rejects altered position, altered signature and signed invalid position', async () => {
    await seed(3);
    const first = await get().query({ limit: 1 });
    const [encoded, signature] = first.body.data.nextCursor.split('.');
    const position = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    position.i = nanoid();
    const altered = Buffer.from(JSON.stringify(position)).toString('base64url') + '.' + signature;
    const signedInvalid = encodeActivityCursor({ createdAt: instant, id: 'invalid id' }, config.JWT_ACCESS_SECRET);
    for (const cursor of [altered, encoded + '.' + (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1), signedInvalid]) {
      const response = await get().query({ cursor });
      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'Cursor is not valid' } });
    }
  });

  it('uses another team cursor only as a position on the requested team and shard', async () => {
    await seed(12, 0);
    const other = await seed(12, 1);
    const first = await get(0).query({ limit: 3 });
    const cursor = first.body.data.nextCursor;
    const position = decodeActivityCursor(cursor, config.JWT_ACCESS_SECRET);
    const expected = other.filter((row) => row.createdAt < position.createdAt ||
      (row.createdAt.getTime() === position.createdAt.getTime() && row.id < position.id));
    const second = await get(1).query({ cursor, limit: 50 });
    expect(second.status).toBe(200);
    expect(second.body.data.items.map((item: { id: string }) => item.id)).toEqual(expected.map((row) => row.id));
    const payloadPosition = JSON.parse(Buffer.from(cursor.split('.')[0], 'base64url').toString('utf8'));
    expect(Object.keys(payloadPosition).sort()).toEqual(['i', 't']);
  });

  it('rejects non-members and signed-out callers before any events query', async () => {
    const eventsQuery = vi.spyOn(ActivityRepository.prototype, 'listActivity');
    const nonMember = await get(0, 3).query({ cursor: 'invalid' });
    expect(nonMember.status).toBe(404);
    expect(nonMember.body.error.code).toBe('NOT_FOUND');
    const signedOut = await request(app).get('/api/v1/teams/' + teams[0].teamId + '/activity').query({ limit: 'bad' });
    expect(signedOut.status).toBe(401);
    expect(signedOut.body.error.code).toBe('UNAUTHENTICATED');
    expect(eventsQuery).not.toHaveBeenCalled();
  });

  it.each([
    ['Owner', 0], ['Manager', 1], ['Staff', 2],
  ] as const)('shows the same complete team feed to %s on both shards', async (_role, userIndex) => {
    for (const teamIndex of [0, 1]) {
      const rows = await seed(Object.values(ACTIVITY_EVENT_TYPES).length, teamIndex);
      const response = await get(teamIndex, userIndex);
      expect(response.status).toBe(200);
      expect(response.body.data.items.map((item: { id: string }) => item.id)).toEqual(rows.map((row) => row.id));
      expect(new Set(response.body.data.items.map((item: { type: string }) => item.type))).toEqual(new Set(Object.values(ACTIVITY_EVENT_TYPES)));
    }
  });

  it('returns only stored payload and email snapshots without user lookups', async () => {
    const [row] = await seed(1);
    const payload: Prisma.InputJsonObject = {
      actorEmail: 'removed@example.com', requesterEmail: 'former@example.com',
      targetEmail: 'old-target@example.com', changes: { note: { old: null, new: 'Exact snapshot' } },
    };
    await getShardClient(teams[0].shardIndex).activityEvent.update({ where: { id: row.id }, data: { payload } });
    const userLookup = vi.spyOn(db.user, 'findUnique');
    const response = await get();
    expect(response.body.data.items).toEqual([{ id: row.id, type: row.type, occurredAt: row.createdAt.toISOString(), payload }]);
    expect(userLookup).not.toHaveBeenCalled();
  });

  it('returns an empty feed and null next cursor', async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ data: { items: [], nextCursor: null } });
  });

  it('returns RATE_LIMITED before events access when the per-user bucket is full', async () => {
    await redis.set('ratelimit:id:user:' + users[0].id.toLowerCase(), '600', 'EX', 60);
    const eventsQuery = vi.spyOn(ActivityRepository.prototype, 'listActivity');
    const response = await get();
    expect(response.status).toBe(429);
    expect(response.body.error.code).toBe('RATE_LIMITED');
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
    expect(eventsQuery).not.toHaveBeenCalled();
  });

  it('returns INTERNAL without database error details', async () => {
    vi.spyOn(ActivityRepository.prototype, 'listActivity').mockRejectedValueOnce(new Error('private SELECT database detail'));
    const response = await get();
    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('INTERNAL');
    expect(JSON.stringify(response.body)).not.toContain('private');
  });
});
