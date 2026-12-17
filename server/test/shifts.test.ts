import { describe, it, expect, beforeAll, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { nanoid } from 'nanoid';
import { app } from '../src/app.js';
import { getGlobal, getShardClient } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { signAccessToken } from '../src/lib/tokens.js';
import { config, DEV_JWT_ACCESS_SECRET_PLACEHOLDER } from '../src/config/env.js';
import { assignShardIndex } from '../src/lib/shard-routing.js';
import { buildCalendarCacheKey, buildCalendarVersionKey } from '../src/lib/cache.js';
import { TEAM_INITIAL_STATUS } from '../src/modules/teams/teams.constants.js';
import { ShiftsRepository } from '../src/modules/shifts/shifts.repository.js';
import { NON_MEMBER_ASSIGNEE_MESSAGE, SHIFT_ENDED_MESSAGE } from '../src/modules/shifts/shifts.constants.js';
import { systemClock } from '../src/lib/clock.js';
import { ACTIVITY_EVENT_TYPES } from '../src/modules/activity/activity.types.js';
import type { Role } from '../src/generated/global/index.js';

describe('Phase 19: Shifts API, Shard Migration A, Activity Events & Calendar Cache', () => {
  const db = getGlobal('write');
  const redis = getRedis();
  const secret = config.JWT_ACCESS_SECRET || DEV_JWT_ACCESS_SECRET_PLACEHOLDER;

  const createdUserIds: string[] = [];
  const createdTeamIds: Array<{ id: string; shardIndex: number }> = [];
  const createdRawShiftRefs: Array<{ id: string; shardIndex: number }> = [];
  const trackedRedisKeys = new Set<string>();
  let ipCounter = 10;

  function nextTestIp(): string {
    ipCounter += 1;
    const third = Math.floor(ipCounter / 200) + 150;
    const fourth = (ipCounter % 200) + 10;
    const ip = `203.0.${third}.${fourth}`;
    trackedRedisKeys.add(`ratelimit:ip:general:${ip}`);
    return ip;
  }

  function forwardedHeader(ip: string): string {
    return `${ip}, 162.158.1.1, 10.0.1.2`;
  }

  async function createVerifiedUser(prefix: string) {
    const userId = `usr_${nanoid(12)}`;
    const email = `${prefix}-${userId.toLowerCase()}@example.com`;
    const sessionId = `ses_${nanoid(12)}`;
    const familyId = `fam_${nanoid(12)}`;

    await db.user.create({
      data: {
        id: userId,
        email,
        emailVerifiedAt: new Date(),
      },
    });
    await db.authSession.create({
      data: {
        id: sessionId,
        userId,
        familyId,
      },
    });

    createdUserIds.push(userId);
    trackedRedisKeys.add(`ratelimit:id:user:${userId.toLowerCase()}`);
    const token = signAccessToken({ sub: userId, sid: sessionId }, secret);
    return { userId, email, token };
  }

  async function createTeamFixture(preferredShard: 0 | 1 = 0) {
    const owner = await createVerifiedUser('s19-owner');
    const manager = await createVerifiedUser('s19-mgr');
    const staffA = await createVerifiedUser('s19-staff-a');
    const staffB = await createVerifiedUser('s19-staff-b');

    let teamId = `team_${nanoid(12)}`;
    while (assignShardIndex(teamId, 2) !== preferredShard) {
      teamId = `team_${nanoid(12)}`;
    }

    await db.team.create({
      data: {
        id: teamId,
        name: `Shift Test Team S${preferredShard}`,
        timeZone: 'Europe/London',
        ownerId: owner.userId,
        status: TEAM_INITIAL_STATUS,
        shardIndex: preferredShard,
      },
    });

    await db.membership.createMany({
      data: [
        { id: `mem_${nanoid(12)}`, teamId, userId: owner.userId, role: 'OWNER' as Role },
        { id: `mem_${nanoid(12)}`, teamId, userId: manager.userId, role: 'MANAGER' as Role },
        { id: `mem_${nanoid(12)}`, teamId, userId: staffA.userId, role: 'STAFF' as Role },
        { id: `mem_${nanoid(12)}`, teamId, userId: staffB.userId, role: 'STAFF' as Role },
      ],
    });

    createdTeamIds.push({ id: teamId, shardIndex: preferredShard });
    return { teamId, shardIndex: preferredShard, owner, manager, staffA, staffB };
  }

  beforeAll(async () => {
    if (redis.status === 'wait') {
      await redis.connect();
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    config.CACHE_ENABLED = true;
  });

  afterAll(async () => {
    config.CACHE_ENABLED = true;
    for (const ref of createdRawShiftRefs) {
      await getShardClient(ref.shardIndex, 'write').shift.deleteMany({ where: { id: ref.id } });
    }
    for (const team of createdTeamIds) {
      const shardDb = getShardClient(team.shardIndex, 'write');
      await shardDb.activityEvent.deleteMany({ where: { teamId: team.id } });
      await shardDb.shift.deleteMany({ where: { teamId: team.id } });
      const calKeys = await redis.keys(`cal:${team.id}:*`);
      if (calKeys.length > 0) {
        await redis.del(...calKeys);
      }
      await redis.del(buildCalendarVersionKey(team.id));
    }
    if (trackedRedisKeys.size > 0) {
      await redis.del(...Array.from(trackedRedisKeys));
    }
    if (createdTeamIds.length > 0) {
      const ids = createdTeamIds.map((t) => t.id);
      await db.invite.deleteMany({ where: { teamId: { in: ids } } });
      await db.membership.deleteMany({ where: { teamId: { in: ids } } });
      await db.team.deleteMany({ where: { id: { in: ids } } });
    }
    if (createdUserIds.length > 0) {
      await db.authSession.deleteMany({ where: { userId: { in: createdUserIds } } });
      await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  describe('Shard Migration A schema, indexes, and DB CHECK constraint (Ruling 5)', () => {
    it('created swap_requests, activity_events with the Phase 24 feed index, and shifts CHECK constraint on both shards', async () => {
      for (const shardIndex of [0, 1]) {
        const shardDb = getShardClient(shardIndex, 'write');

        const tables = await shardDb.$queryRaw<Array<{ tablename: string }>>`
          SELECT tablename FROM pg_tables WHERE schemaname = 'public'
        `;
        const tableNames = tables.map((t) => t.tablename);
        expect(tableNames).toContain('shifts');
        expect(tableNames).toContain('swap_requests');
        expect(tableNames).toContain('activity_events');

        const indexes = await shardDb.$queryRaw<Array<{ tablename: string; indexname: string; indexdef: string }>>`
          SELECT tablename, indexname, indexdef
          FROM pg_indexes
          WHERE schemaname = 'public'
            AND tablename IN ('shifts', 'swap_requests', 'activity_events')
        `;

        const shiftIndexes = indexes.filter((i) => i.tablename === 'shifts').map((i) => i.indexname);
        expect(shiftIndexes.sort()).toEqual([
          'shifts_pkey',
          'shifts_team_id_assignee_user_id_starts_at_idx',
          'shifts_team_id_starts_at_idx',
        ]);

        const swapIndexes = indexes.filter((i) => i.tablename === 'swap_requests');
        const pendingPartial = swapIndexes.find((i) => i.indexname === 'swap_requests_shift_id_pending_key');
        expect(pendingPartial).toBeDefined();
        expect(pendingPartial?.indexdef).toContain("WHERE (status = 'PENDING'::\"SwapStatus\")");
        expect(swapIndexes.some((i) => i.indexname === 'swap_requests_team_id_status_created_at_idx')).toBe(
          true,
        );

        const activityIndexes = indexes
          .filter((i) => i.tablename === 'activity_events')
          .map((i) => i.indexname);
        expect(activityIndexes.sort()).toEqual(['activity_events_pkey', 'activity_events_team_id_created_at_id_idx']);
        const feedIndex = indexes.find((index) => index.indexname === 'activity_events_team_id_created_at_id_idx');
        expect(feedIndex?.indexdef).toContain('(team_id, created_at DESC, id DESC)');

        // Direct DB CHECK constraint rejects ends_at <= starts_at and > 24h on both shards
        const badEqualId = `shf_bad_eq_${nanoid(8)}`;
        const badOver24Id = `shf_bad_24_${nanoid(8)}`;
        createdRawShiftRefs.push(
          { id: badEqualId, shardIndex },
          { id: badOver24Id, shardIndex },
        );

        await expect(
          shardDb.$executeRaw`
            INSERT INTO shifts (id, team_id, title, starts_at, ends_at, created_by, created_at, updated_at)
            VALUES (${badEqualId}, 'chk_team', 'Invalid', '2026-12-10T09:00:00Z'::timestamp(3), '2026-12-10T09:00:00Z'::timestamp(3), 'chk_usr', NOW(), NOW())
          `,
        ).rejects.toThrow(/shifts_duration_check/);

        await expect(
          shardDb.$executeRaw`
            INSERT INTO shifts (id, team_id, title, starts_at, ends_at, created_by, created_at, updated_at)
            VALUES (${badOver24Id}, 'chk_team', 'Invalid Long', '2026-12-10T09:00:00Z'::timestamp(3), '2026-12-11T09:01:00Z'::timestamp(3), 'chk_usr', NOW(), NOW())
          `,
        ).rejects.toThrow(/shifts_duration_check/);
      }
    });
  });

  describe('Validation rules for POST, PATCH, and GET shifts', () => {
    it('enforces duration bounds, overnight shifts, strict bodies, partial PATCH merging, and query bounds', async () => {
      const { teamId, manager, staffA } = await createTeamFixture(0);

      // endsAt <= startsAt rejected
      const equalRes = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Zero Shift',
          startsAt: '2026-12-10T09:00:00.000Z',
          endsAt: '2026-12-10T09:00:00.000Z',
        });
      expect(equalRes.status).toBe(400);
      expect(equalRes.body.error.code).toBe('VALIDATION_ERROR');

      const invertedRes = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Inverted Shift',
          startsAt: '2026-12-10T12:00:00.000Z',
          endsAt: '2026-12-10T09:00:00.000Z',
        });
      expect(invertedRes.status).toBe(400);
      expect(invertedRes.body.error.code).toBe('VALIDATION_ERROR');

      // 24h + 1m rejected
      const tooLongRes = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: '24h1m Shift',
          startsAt: '2026-12-10T09:00:00.000Z',
          endsAt: '2026-12-11T09:01:00.000Z',
        });
      expect(tooLongRes.status).toBe(400);
      expect(tooLongRes.body.error.code).toBe('VALIDATION_ERROR');

      // Unknown field rejected
      const unknownPostRes = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Extra Field',
          startsAt: '2026-12-10T09:00:00.000Z',
          endsAt: '2026-12-10T17:00:00.000Z',
          location: 'Harbour St',
        });
      expect(unknownPostRes.status).toBe(400);
      expect(unknownPostRes.body.error.code).toBe('VALIDATION_ERROR');

      // Exact 24-hour shift allowed
      const exact24Res = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: '24h On Call',
          startsAt: '2026-12-10T09:00:00.000Z',
          endsAt: '2026-12-11T09:00:00.000Z',
          assigneeUserId: staffA.userId,
        });
      expect(exact24Res.status).toBe(201);

      // Overnight shift allowed
      vi.spyOn(systemClock, 'now').mockReturnValue(new Date('2026-12-01T00:00:00.000Z'));
      const overnightRes = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Closing Night',
          startsAt: '2026-12-12T22:00:00.000Z',
          endsAt: '2026-12-13T06:00:00.000Z',
        });
      expect(overnightRes.status).toBe(201);
      const overnightId = overnightRes.body.data.id as string;

      // PATCH empty object rejected, unknown key rejected, and partial >24h rejected
      const emptyPatch = await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${overnightId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(emptyPatch.status).toBe(400);

      const unknownPatch = await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${overnightId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ title: 'Edited', extra: true });
      expect(unknownPatch.status).toBe(400);

      const invalidDurationPatch = await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${overnightId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ endsAt: '2026-12-13T22:01:00.000Z' });
      expect(invalidDurationPatch.status).toBe(400);
      expect(invalidDurationPatch.body.error.code).toBe('VALIDATION_ERROR');

      // GET validation: missing from/to, to <= from, > 31 days, unknown query param
      const missingQuery = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(missingQuery.status).toBe(400);

      const missingTo = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({ from: '2026-12-01T00:00:00.000Z' })
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(missingTo.status).toBe(400);

      const missingFrom = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({ to: '2026-12-08T00:00:00.000Z' })
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(missingFrom.status).toBe(400);

      const reversedRange = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({ from: '2026-12-10T00:00:00.000Z', to: '2026-12-09T00:00:00.000Z' })
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(reversedRange.status).toBe(400);

      const over31Days = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({ from: '2026-12-01T00:00:00.000Z', to: '2027-01-01T00:01:00.000Z' })
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(over31Days.status).toBe(400);

      const exact31Days = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({ from: '2026-12-01T00:00:00.000Z', to: '2027-01-01T00:00:00.000Z' })
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(exact31Days.status).toBe(200);

      const unknownQuery = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({
          from: '2026-12-01T00:00:00.000Z',
          to: '2026-12-08T00:00:00.000Z',
          assigneeUserId: staffA.userId,
        })
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(unknownQuery.status).toBe(400);
    });
  });

  describe('Overlap, Past Shifts, Hard Delete, and Assignee Membership (Rulings 1, 2, 5)', () => {
    it('enforces half-open [startsAt, endsAt) overlap rules and rejects non-member or removed assignees', async () => {
      vi.spyOn(systemClock, 'now').mockReturnValue(new Date('2026-12-01T00:00:00.000Z'));
      const { teamId, shardIndex, owner, manager, staffA, staffB } = await createTeamFixture(1);
      const outsider = await createVerifiedUser('s19-outsider');
      const shardDb = getShardClient(shardIndex, 'write');

      // Non-member assignee rejected with 400 VALIDATION_ERROR
      const nonMemberAssign = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Barista',
          startsAt: '2026-12-15T08:00:00.000Z',
          endsAt: '2026-12-15T12:00:00.000Z',
          assigneeUserId: outsider.userId,
        });
      expect(nonMemberAssign.status).toBe(400);
      expect(nonMemberAssign.body.error.code).toBe('VALIDATION_ERROR');
      expect(nonMemberAssign.body.error.message).toBe(NON_MEMBER_ASSIGNEE_MESSAGE);

      // Base shift for staffA: 08:00 to 12:00
      const baseRes = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Morning Shift',
          startsAt: '2026-12-15T08:00:00.000Z',
          endsAt: '2026-12-15T12:00:00.000Z',
          assigneeUserId: staffA.userId,
        });
      expect(baseRes.status).toBe(201);
      const baseId = baseRes.body.data.id as string;

      // Back-to-back touching shift 12:00 to 16:00 allowed
      const adjacentRes = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Afternoon Shift',
          startsAt: '2026-12-15T12:00:00.000Z',
          endsAt: '2026-12-15T16:00:00.000Z',
          assigneeUserId: staffA.userId,
        });
      expect(adjacentRes.status).toBe(201);
      const adjacentId = adjacentRes.body.data.id as string;

      // True overlap (11:00 to 15:00) -> 409 SHIFT_OVERLAP
      const clashRes = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Midday Overlap',
          startsAt: '2026-12-15T11:00:00.000Z',
          endsAt: '2026-12-15T15:00:00.000Z',
          assigneeUserId: staffA.userId,
        });
      expect(clashRes.status).toBe(409);
      expect(clashRes.body.error.code).toBe('SHIFT_OVERLAP');

      // Different assignee at exact same 08:00 to 12:00 allowed
      const otherAssigneeRes = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Staff B Morning',
          startsAt: '2026-12-15T08:00:00.000Z',
          endsAt: '2026-12-15T12:00:00.000Z',
          assigneeUserId: staffB.userId,
        });
      expect(otherAssigneeRes.status).toBe(201);

      // Two overlapping unassigned shifts allowed
      for (const label of ['Open A', 'Open B']) {
        const openRes = await request(app)
          .post(`/api/v1/teams/${teamId}/shifts`)
          .set('Authorization', `Bearer ${manager.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({
            title: label,
            startsAt: '2026-12-15T09:00:00.000Z',
            endsAt: '2026-12-15T14:00:00.000Z',
          });
        expect(openRes.status).toBe(201);
      }

      // PATCH ignores the shift itself when updating time safely
      const selfEditRes = await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${baseId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Morning Extended',
          startsAt: '2026-12-15T07:30:00.000Z',
          endsAt: '2026-12-15T12:00:00.000Z',
        });
      expect(selfEditRes.status).toBe(200);

      // PATCH moving into clash with adjacent shift -> 409 SHIFT_OVERLAP
      const moveClashRes = await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${baseId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          endsAt: '2026-12-15T12:30:00.000Z',
        });
      expect(moveClashRes.status).toBe(409);
      expect(moveClashRes.body.error.code).toBe('SHIFT_OVERLAP');

      // PATCH assigning staffA into Staff B's overlapping shift -> 409 SHIFT_OVERLAP
      const reassignClash = await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${otherAssigneeRes.body.data.id}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ assigneeUserId: staffA.userId });
      expect(reassignClash.status).toBe(409);
      expect(reassignClash.body.error.code).toBe('SHIFT_OVERLAP');

      // PATCH assigneeUserId: null unassigns so overlapping time is now allowed
      const unassignRes = await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${adjacentId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ assigneeUserId: null });
      expect(unassignRes.status).toBe(200);
      expect(unassignRes.body.data.assigneeUserId).toBeNull();

      // Past shifts can be created, but ended shifts (endsAt <= now) cannot be edited or deleted
      const pastCreate = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Past Shift',
          startsAt: '2025-01-05T08:00:00.000Z',
          endsAt: '2025-01-05T16:00:00.000Z',
          assigneeUserId: staffA.userId,
        });
      expect(pastCreate.status).toBe(201);
      const pastId = pastCreate.body.data.id as string;

      const pastPatch = await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${pastId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ title: 'Past Shift Amended' });
      expect(pastPatch.status).toBe(400);
      expect(pastPatch.body.error.code).toBe('VALIDATION_ERROR');
      expect(pastPatch.body.error.message).toBe(SHIFT_ENDED_MESSAGE);

      const pastDelete = await request(app)
        .delete(`/api/v1/teams/${teamId}/shifts/${pastId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(pastDelete.status).toBe(400);
      expect(pastDelete.body.error.code).toBe('VALIDATION_ERROR');
      expect(pastDelete.body.error.message).toBe(SHIFT_ENDED_MESSAGE);
      expect(await shardDb.shift.findUnique({ where: { id: pastId } })).not.toBeNull();

      // Removed member can no longer be assigned on POST or PATCH
      const removeRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${staffB.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(removeRes.status).toBe(200);

      const assignRemovedPost = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Blocked Removed',
          startsAt: '2026-12-18T08:00:00.000Z',
          endsAt: '2026-12-18T12:00:00.000Z',
          assigneeUserId: staffB.userId,
        });
      expect(assignRemovedPost.status).toBe(400);
      expect(assignRemovedPost.body.error.code).toBe('VALIDATION_ERROR');
      expect(assignRemovedPost.body.error.message).toBe(NON_MEMBER_ASSIGNEE_MESSAGE);

      const assignRemovedPatch = await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${adjacentId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ assigneeUserId: staffB.userId });
      expect(assignRemovedPatch.status).toBe(400);
      expect(assignRemovedPatch.body.error.code).toBe('VALIDATION_ERROR');
      expect(assignRemovedPatch.body.error.message).toBe(NON_MEMBER_ASSIGNEE_MESSAGE);
    });
  });

  describe('Concurrency serialization via pg_advisory_xact_lock (Part 5)', () => {
    it('allows only 1 of 12 simultaneous overlapping creates for the same assignee while not blocking a different assignee', async () => {
      const { teamId, shardIndex, manager, staffA, staffB } = await createTeamFixture(0);
      const shardDb = getShardClient(shardIndex, 'read');

      const staffACalls = Array.from({ length: 12 }, (_, idx) =>
        request(app)
          .post(`/api/v1/teams/${teamId}/shifts`)
          .set('Authorization', `Bearer ${manager.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({
            title: `Concurrent A ${idx}`,
            startsAt: '2026-12-20T09:00:00.000Z',
            endsAt: '2026-12-20T17:00:00.000Z',
            assigneeUserId: staffA.userId,
          }),
      );

      const staffBCall = request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Concurrent B',
          startsAt: '2026-12-20T09:00:00.000Z',
          endsAt: '2026-12-20T17:00:00.000Z',
          assigneeUserId: staffB.userId,
        });

      const [aResults, bResult] = await Promise.all([Promise.all(staffACalls), staffBCall]);

      const aStatuses = aResults.map((r) => r.status).sort();
      expect(aStatuses.filter((s) => s === 201)).toHaveLength(1);
      expect(aStatuses.filter((s) => s === 409)).toHaveLength(11);
      for (const r of aResults) {
        if (r.status === 409) {
          expect(r.body.error.code).toBe('SHIFT_OVERLAP');
        }
      }

      expect(bResult.status).toBe(201);

      const persistedA = await shardDb.shift.findMany({
        where: { teamId, assigneeUserId: staffA.userId },
      });
      expect(persistedA).toHaveLength(1);
    });
  });

  describe('Calendar range query, overnight boundaries, and sorting (Ruling 5)', () => {
    it('returns full team calendar ordered by startsAt then id, including 23h-before overnight shifts and excluding shifts ending exactly at from', async () => {
      const { teamId, manager, staffA, staffB } = await createTeamFixture(0);
      const fromIso = '2026-12-21T00:00:00.000Z';
      const toIso = '2026-12-28T00:00:00.000Z';

      // Ends exactly at `from` -> must NOT be returned
      await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Ends At From Boundary',
          startsAt: '2026-12-20T00:00:00.000Z',
          endsAt: fromIso,
          assigneeUserId: staffA.userId,
        })
        .expect(201);

      // Starts 23h before `from` and ends 1h after `from` -> MUST be returned
      const overlap23hRes = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Overnight 23h Before From',
          startsAt: '2026-12-20T01:00:00.000Z',
          endsAt: '2026-12-21T01:00:00.000Z',
          assigneeUserId: staffB.userId,
        })
        .expect(201);

      // Starts exactly at `to` -> must NOT be returned
      await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Starts At To Boundary',
          startsAt: toIso,
          endsAt: '2026-12-28T08:00:00.000Z',
        })
        .expect(201);

      // In-range shift for another team member (Staff still sees full team calendar)
      const inRangeRes = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'In Range Assigned To A',
          startsAt: '2026-12-22T09:00:00.000Z',
          endsAt: '2026-12-22T17:00:00.000Z',
          assigneeUserId: staffA.userId,
        })
        .expect(201);

      const getRes = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({ from: fromIso, to: toIso })
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));

      expect(getRes.status).toBe(200);
      const items = getRes.body.data as Array<Record<string, unknown>>;
      expect(items.map((s) => s.id)).toEqual([overlap23hRes.body.data.id, inRangeRes.body.data.id]);
      // Must expose assigneeUserId, never assignee email
      for (const item of items) {
        expect(item).not.toHaveProperty('assigneeEmail');
        expect(item).not.toHaveProperty('email');
      }
      expect(items[1].assigneeUserId).toBe(staffA.userId);
    });
  });

  describe('Activity event payloads, email snapshots, and transactional rollback (Part 3 & Decision 8)', () => {
    it('writes SHIFT_CREATED, sparse SHIFT_UPDATED (preserving emails after removal), and SHIFT_DELETED in the same shard tx', async () => {
      const { teamId, shardIndex, owner, manager, staffA, staffB } = await createTeamFixture(0);
      const shardDb = getShardClient(shardIndex, 'read');
      // Freeze clock mid-shift (in progress: startsAt <= now < endsAt) and advance by 1s per action for deterministic activity order
      const clockSpy = vi.spyOn(systemClock, 'now');
      clockSpy.mockReturnValue(new Date('2026-11-23T10:00:00.000Z'));

      // 1. Create an in-progress shift assigned to staffA with note
      const createRes = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Espresso Bar',
          startsAt: '2026-11-23T07:00:00.000Z',
          endsAt: '2026-11-23T15:00:00.000Z',
          assigneeUserId: staffA.userId,
          note: 'Open shutters',
        });
      expect(createRes.status).toBe(201);
      const shiftId = createRes.body.data.id as string;

      // 2. Edit title and assignee (staffA -> staffB); other fields unchanged
      clockSpy.mockReturnValue(new Date('2026-11-23T10:00:01.000Z'));
      const patchRes = await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${shiftId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Pastry Counter',
          startsAt: '2026-11-23T07:00:00.000Z', // unchanged value must not appear in changes
          assigneeUserId: staffB.userId,
        });
      expect(patchRes.status).toBe(200);

      // Remove staffA and staffB later; stored payload emails must remain intact
      clockSpy.mockReturnValue(new Date('2026-11-23T10:00:02.000Z'));
      await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${staffA.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .expect(200);
      await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${staffB.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .expect(200);

      // 3. Delete shift
      clockSpy.mockReturnValue(new Date('2026-11-23T10:00:03.000Z'));
      await request(app)
        .delete(`/api/v1/teams/${teamId}/shifts/${shiftId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .expect(200);

      const events = await shardDb.activityEvent.findMany({
        where: { teamId, subjectId: shiftId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      expect(events).toHaveLength(3);

      expect(events[0].type).toBe(ACTIVITY_EVENT_TYPES.SHIFT_CREATED);
      expect(events[0].actorId).toBe(manager.userId);
      expect(events[0].payload).toEqual({
        actorEmail: manager.email,
        assigneeEmail: staffA.email,
        title: 'Espresso Bar',
        startsAt: '2026-11-23T07:00:00.000Z',
        endsAt: '2026-11-23T15:00:00.000Z',
        assigneeUserId: staffA.userId,
        note: 'Open shutters',
      });

      expect(events[1].type).toBe(ACTIVITY_EVENT_TYPES.SHIFT_UPDATED);
      expect(events[1].actorId).toBe(owner.userId);
      expect(events[1].payload).toEqual({
        actorEmail: owner.email,
        assigneeEmail: staffB.email,
        changes: {
          title: { old: 'Espresso Bar', new: 'Pastry Counter' },
          assigneeUserId: { old: staffA.userId, new: staffB.userId },
          assigneeEmail: { old: staffA.email, new: staffB.email },
        },
      });

      expect(events[2].type).toBe(ACTIVITY_EVENT_TYPES.SHIFT_DELETED);
      expect(events[2].actorId).toBe(manager.userId);
      expect(events[2].payload).toEqual({
        actorEmail: manager.email,
        assigneeEmail: staffB.email,
        title: 'Pastry Counter',
        startsAt: '2026-11-23T07:00:00.000Z',
        endsAt: '2026-11-23T15:00:00.000Z',
        assigneeUserId: staffB.userId,
      });

      expect(await shardDb.activityEvent.count({ where: { teamId } })).toBe(3);
    });

    it('records assigneeEmail: null for unassigned shifts and preserves old assigneeEmail when unassigning', async () => {
      const { teamId, shardIndex, owner, manager } = await createTeamFixture(1);
      const shardDb = getShardClient(shardIndex, 'read');

      // 1. Unassigned create -> assigneeEmail is null
      const createOpenRes = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Open Counter',
          startsAt: '2026-12-23T09:00:00.000Z',
          endsAt: '2026-12-23T17:00:00.000Z',
        });
      expect(createOpenRes.status).toBe(201);
      const openId = createOpenRes.body.data.id as string;
      expect(await shardDb.activityEvent.count({ where: { teamId } })).toBe(1);

      // 2. Assign to owner, then unassign -> SHIFT_UPDATED keeps old assigneeEmail
      await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${openId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ assigneeUserId: owner.userId })
        .expect(200);
      expect(await shardDb.activityEvent.count({ where: { teamId } })).toBe(2);

      await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${openId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ assigneeUserId: null })
        .expect(200);
      expect(await shardDb.activityEvent.count({ where: { teamId } })).toBe(3);

      // 3. Delete now-unassigned shift -> assigneeEmail is null
      await request(app)
        .delete(`/api/v1/teams/${teamId}/shifts/${openId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .expect(200);

      const events = await shardDb.activityEvent.findMany({
        where: { teamId, subjectId: openId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      expect(events).toHaveLength(4);
      expect(events[0].payload).toMatchObject({
        actorEmail: manager.email,
        assigneeEmail: null,
        assigneeUserId: null,
      });
      expect(events[2].payload).toEqual({
        actorEmail: manager.email,
        assigneeEmail: owner.email,
        changes: {
          assigneeUserId: { old: owner.userId, new: null },
          assigneeEmail: { old: owner.email, new: null },
        },
      });
      expect(events[3].payload).toMatchObject({
        actorEmail: manager.email,
        assigneeEmail: null,
        assigneeUserId: null,
      });
    });

    it('rolls back shift create, update, and delete completely if activity_events insert fails', async () => {
      const { teamId, shardIndex, manager } = await createTeamFixture(1);
      const shardDb = getShardClient(shardIndex, 'read');

      // Fail activity insert on POST -> shift is NOT persisted and calver is untouched
      vi.spyOn(ShiftsRepository.prototype, 'insertActivityEvent').mockRejectedValueOnce(
        new Error('Simulated activity insert failure on create'),
      );
      const failedPost = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Rollback Create',
          startsAt: '2026-12-24T09:00:00.000Z',
          endsAt: '2026-12-24T17:00:00.000Z',
        });
      expect(failedPost.status).toBe(500);
      expect(await shardDb.shift.count({ where: { teamId } })).toBe(0);
      expect(await shardDb.activityEvent.count({ where: { teamId } })).toBe(0);
      expect(await redis.get(buildCalendarVersionKey(teamId))).toBeNull();

      // Create one real shift
      const realPost = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Surviving Shift',
          startsAt: '2026-12-24T09:00:00.000Z',
          endsAt: '2026-12-24T17:00:00.000Z',
        });
      expect(realPost.status).toBe(201);
      const shiftId = realPost.body.data.id as string;
      expect(await redis.get(buildCalendarVersionKey(teamId))).toBe('1');

      // Fail activity insert on PATCH -> shift title remains unchanged and calver stays 1
      vi.spyOn(ShiftsRepository.prototype, 'insertActivityEvent').mockRejectedValueOnce(
        new Error('Simulated activity insert failure on update'),
      );
      const failedPatch = await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${shiftId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ title: 'Should Rollback' });
      expect(failedPatch.status).toBe(500);
      const afterFailedPatch = await shardDb.shift.findUnique({ where: { id: shiftId } });
      expect(afterFailedPatch?.title).toBe('Surviving Shift');
      expect(await redis.get(buildCalendarVersionKey(teamId))).toBe('1');

      // Fail activity insert on DELETE -> shift still exists and calver stays 1
      vi.spyOn(ShiftsRepository.prototype, 'insertActivityEvent').mockRejectedValueOnce(
        new Error('Simulated activity insert failure on delete'),
      );
      const failedDelete = await request(app)
        .delete(`/api/v1/teams/${teamId}/shifts/${shiftId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(failedDelete.status).toBe(500);
      expect(await shardDb.shift.findUnique({ where: { id: shiftId } })).not.toBeNull();
      expect(await shardDb.activityEvent.count({ where: { teamId } })).toBe(1);
      expect(await redis.get(buildCalendarVersionKey(teamId))).toBe('1');
    });
  });

  describe('Calendar Redis cache, invalidation after commit, failure tolerance, and CACHE_ENABLED=false (Part 4 & 5)', () => {
    it('serves cache hits after a miss, normalizes UTC keys, invalidates via calver after writes, survives Redis incr failure, and skips cache when disabled', async () => {
      const { teamId, manager, staffA } = await createTeamFixture(0);
      const fromUtc = new Date('2026-12-28T00:00:00.000Z');
      const toUtc = new Date('2027-01-04T00:00:00.000Z');

      const repoSpy = vi.spyOn(ShiftsRepository.prototype, 'listShiftsInRange');

      // 1. Initial GET (miss -> populates cal:<teamId>:v0:<from>:<to>)
      const missRes = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({ from: '2026-12-28T01:00:00+01:00', to: '2027-01-04T01:00:00+01:00' })
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(missRes.status).toBe(200);
      expect(missRes.body.data).toEqual([]);
      expect(repoSpy).toHaveBeenCalledTimes(1);

      const v0Key = buildCalendarCacheKey(teamId, '0', fromUtc, toUtc)!;
      expect(v0Key).toBe(
        `cal:${teamId}:v0:2026-12-28T00:00:00.000Z:2027-01-04T00:00:00.000Z`,
      );
      expect(await redis.exists(v0Key)).toBe(1);
      const ttl = await redis.ttl(v0Key);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(60);

      // 2. Second GET with Z format hits the same normalized UTC key without hitting PostgreSQL
      const hitRes = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({ from: fromUtc.toISOString(), to: toUtc.toISOString() })
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(hitRes.status).toBe(200);
      expect(hitRes.body.data).toEqual([]);
      expect(repoSpy).toHaveBeenCalledTimes(1);

      // 3. Create shift -> bumps calver -> next GET reads fresh data (v1)
      const createRes = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Cache Invalidation Shift',
          startsAt: '2026-12-29T09:00:00.000Z',
          endsAt: '2026-12-29T17:00:00.000Z',
        });
      expect(createRes.status).toBe(201);
      const shiftId = createRes.body.data.id as string;
      expect(await redis.get(buildCalendarVersionKey(teamId))).toBe('1');

      const afterCreateRes = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({ from: fromUtc.toISOString(), to: toUtc.toISOString() })
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(afterCreateRes.status).toBe(200);
      expect(afterCreateRes.body.data).toHaveLength(1);
      expect(afterCreateRes.body.data[0].title).toBe('Cache Invalidation Shift');
      expect(repoSpy).toHaveBeenCalledTimes(2);

      // 4. PATCH invalidates again -> v2
      await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${shiftId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ title: 'Updated Cached Shift' })
        .expect(200);
      expect(await redis.get(buildCalendarVersionKey(teamId))).toBe('2');

      const afterPatchRes = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({ from: fromUtc.toISOString(), to: toUtc.toISOString() })
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(afterPatchRes.status).toBe(200);
      expect(afterPatchRes.body.data[0].title).toBe('Updated Cached Shift');
      expect(repoSpy).toHaveBeenCalledTimes(3);

      // 5. Failed cache invalidation on write does NOT fail the HTTP request
      vi.spyOn(redis, 'incr').mockRejectedValueOnce(new Error('Simulated Redis incr failure'));
      const secondShiftRes = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          title: 'Saved Even When Redis Fails',
          startsAt: '2026-12-30T09:00:00.000Z',
          endsAt: '2026-12-30T17:00:00.000Z',
        });
      expect(secondShiftRes.status).toBe(201);

      // 6. CACHE_ENABLED=false reads DB directly (includes the 2nd shift cleanly)
      config.CACHE_ENABLED = false;
      const uncachedRes1 = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({ from: fromUtc.toISOString(), to: toUtc.toISOString() })
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      const uncachedRes2 = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({ from: fromUtc.toISOString(), to: toUtc.toISOString() })
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(uncachedRes1.status).toBe(200);
      expect(uncachedRes2.status).toBe(200);
      expect(uncachedRes1.body.data).toHaveLength(2);
      expect(uncachedRes2.body.data).toEqual(uncachedRes1.body.data);
      // Both uncached reads queried PostgreSQL directly (calls 4 and 5)
      expect(repoSpy).toHaveBeenCalledTimes(5);

      config.CACHE_ENABLED = true;
      await request(app)
        .delete(`/api/v1/teams/${teamId}/shifts/${shiftId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .expect(200);
      const afterDeleteCachedRes = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({ from: fromUtc.toISOString(), to: toUtc.toISOString() })
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(afterDeleteCachedRes.status).toBe(200);
      expect(afterDeleteCachedRes.body.data.map((s: { id: string }) => s.id)).toEqual([
        secondShiftRes.body.data.id,
      ]);
      expect(repoSpy).toHaveBeenCalledTimes(6);

      // Verify CACHE_ENABLED=false returns identical payload to CACHE_ENABLED=true
      config.CACHE_ENABLED = false;
      const afterDeleteUncachedRes = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({ from: fromUtc.toISOString(), to: toUtc.toISOString() })
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(afterDeleteUncachedRes.status).toBe(200);
      expect(afterDeleteUncachedRes.body.data).toEqual(afterDeleteCachedRes.body.data);
      expect(repoSpy).toHaveBeenCalledTimes(7);
    });
  });
});
