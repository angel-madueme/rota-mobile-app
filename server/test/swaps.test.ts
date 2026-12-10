import { describe, it, expect, beforeAll, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { nanoid } from 'nanoid';
import { app } from '../src/app.js';
import { config, DEV_JWT_ACCESS_SECRET_PLACEHOLDER } from '../src/config/env.js';
import { buildCalendarCacheKey, buildCalendarVersionKey } from '../src/lib/cache.js';
import { getGlobal, getShardClient } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { assignShardIndex } from '../src/lib/shard-routing.js';
import { signAccessToken } from '../src/lib/tokens.js';
import { ACTIVITY_EVENT_TYPES } from '../src/modules/activity/activity.types.js';
import { ShiftsRepository } from '../src/modules/shifts/shifts.repository.js';
import {
  DUPLICATE_PENDING_SWAP_MESSAGE,
  MAX_SWAPS_LIST_LIMIT,
  PAST_SHIFT_SWAP_MESSAGE,
  SWAP_TARGET_OVERLAP_MESSAGE,
} from '../src/modules/swaps/swaps.constants.js';
import { TEAM_INITIAL_STATUS } from '../src/modules/teams/teams.constants.js';
import type { Role } from '../src/generated/global/index.js';
import { Prisma as ShardPrisma } from '../src/generated/shard/index.js';

describe('Phase 21: Swaps API, Concurrency Locking, Auto-Cancel & Activity Events', () => {
  const db = getGlobal('write');
  const redis = getRedis();
  const secret = config.JWT_ACCESS_SECRET || DEV_JWT_ACCESS_SECRET_PLACEHOLDER;

  const createdUserIds: string[] = [];
  const createdTeamIds: Array<{ id: string; shardIndex: number }> = [];
  const trackedRedisKeys = new Set<string>();
  let ipCounter = 20;

  function nextTestIp(): string {
    ipCounter += 1;
    const third = Math.floor(ipCounter / 200) + 180;
    const fourth = (ipCounter % 200) + 10;
    const ip = `203.0.${third}.${fourth}`;
    trackedRedisKeys.add(`ratelimit:ip:general:${ip}`);
    return ip;
  }

  function forwardedHeader(ip: string): string {
    return `${ip}, 162.158.1.1, 10.0.1.2`;
  }

  function futureWindow(offsetHours: number, durationHours = 8): { startsAt: string; endsAt: string } {
    const baseMs = Date.now() + offsetHours * 60 * 60 * 1000;
    const startsAt = new Date(baseMs);
    const endsAt = new Date(baseMs + durationHours * 60 * 60 * 1000);
    return {
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
    };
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
    const owner = await createVerifiedUser('sw-owner');
    const manager = await createVerifiedUser('sw-mgr');
    const manager2 = await createVerifiedUser('sw-mgr2');
    const staffA = await createVerifiedUser('sw-staff-a');
    const staffB = await createVerifiedUser('sw-staff-b');
    const staffC = await createVerifiedUser('sw-staff-c');

    let teamId = `team_${nanoid(12)}`;
    while (assignShardIndex(teamId, 2) !== preferredShard) {
      teamId = `team_${nanoid(12)}`;
    }

    await db.team.create({
      data: {
        id: teamId,
        name: `Swaps Bistro S${preferredShard}`,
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
        { id: `mem_${nanoid(12)}`, teamId, userId: manager2.userId, role: 'MANAGER' as Role },
        { id: `mem_${nanoid(12)}`, teamId, userId: staffA.userId, role: 'STAFF' as Role },
        { id: `mem_${nanoid(12)}`, teamId, userId: staffB.userId, role: 'STAFF' as Role },
        { id: `mem_${nanoid(12)}`, teamId, userId: staffC.userId, role: 'STAFF' as Role },
      ],
    });

    createdTeamIds.push({ id: teamId, shardIndex: preferredShard });
    return { teamId, shardIndex: preferredShard, owner, manager, manager2, staffA, staffB, staffC };
  }

  async function createShiftViaApi(params: {
    teamId: string;
    actorToken: string;
    title: string;
    startsAt: string;
    endsAt: string;
    assigneeUserId: string | null;
  }) {
    const res = await request(app)
      .post(`/api/v1/teams/${params.teamId}/shifts`)
      .set('Authorization', `Bearer ${params.actorToken}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({
        title: params.title,
        startsAt: params.startsAt,
        endsAt: params.endsAt,
        assigneeUserId: params.assigneeUserId,
      });
    expect(res.status).toBe(201);
    return res.body.data as {
      id: string;
      teamId: string;
      title: string;
      startsAt: string;
      endsAt: string;
      assigneeUserId: string | null;
    };
  }


  async function acceptFixture(teamId: string, swapId: string) {
    const team = createdTeamIds.find((t) => t.id === teamId)!;
    const swap = await getShardClient(team.shardIndex).swapRequest.findFirstOrThrow({ where: { id: swapId, teamId } });
    const session = await db.authSession.findFirstOrThrow({ where: { userId: swap.targetUserId } });
    await request(app).post('/api/v1/teams/' + teamId + '/swaps/' + swapId + '/accept')
      .set('Authorization', 'Bearer ' + signAccessToken({ sub: swap.targetUserId, sid: session.id }, secret))
      .set('X-Forwarded-For', forwardedHeader(nextTestIp())).expect(200);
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
    for (const team of createdTeamIds) {
      const shardDb = getShardClient(team.shardIndex, 'write');
      await shardDb.activityEvent.deleteMany({ where: { teamId: team.id } });
      await shardDb.swapRequest.deleteMany({ where: { teamId: team.id } });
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

  describe('POST /swaps request rules & validation', () => {
    it('allows current assignee (Staff, Manager, Owner) to request a swap, omits emails in response, and records SWAP_REQUESTED', async () => {
      const { teamId, shardIndex, owner, manager, staffA, staffB } = await createTeamFixture(0);
      const w1 = futureWindow(48);
      const w2 = futureWindow(72);

      const staffShift = await createShiftViaApi({
        teamId,
        actorToken: owner.token,
        title: 'Barista Open',
        startsAt: w1.startsAt,
        endsAt: w1.endsAt,
        assigneeUserId: staffA.userId,
      });

      const swapRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: staffShift.id, targetUserId: staffB.userId });

      expect(swapRes.status).toBe(201);
      expect(swapRes.body.data).toEqual({
        id: expect.any(String),
        shiftId: staffShift.id,
        status: 'PENDING',
        requesterUserId: staffA.userId,
        targetUserId: staffB.userId,
        targetAcceptedAt: null,
        createdAt: expect.any(String),
        resolvedAt: null,
        resolvedByUserId: null,
        shift: {
          id: staffShift.id,
          title: 'Barista Open',
          startsAt: staffShift.startsAt,
          endsAt: staffShift.endsAt,
          assigneeUserId: staffA.userId,
        },
      });
      expect(JSON.stringify(swapRes.body.data)).not.toContain(staffA.email);
      expect(JSON.stringify(swapRes.body.data)).not.toContain(staffB.email);

      const shardDb = getShardClient(shardIndex, 'write');
      const events = await shardDb.activityEvent.findMany({
        where: { teamId, subjectId: swapRes.body.data.id },
      });
      expect(events).toHaveLength(1);
      expect(events[0].type).toBe(ACTIVITY_EVENT_TYPES.SWAP_REQUESTED);
      expect(events[0].actorId).toBe(staffA.userId);
      expect(events[0].payload).toEqual({
        swapId: swapRes.body.data.id,
        shiftId: staffShift.id,
        shiftTitle: 'Barista Open',
        shiftStartsAt: staffShift.startsAt,
        shiftEndsAt: staffShift.endsAt,
        requesterEmail: staffA.email,
        targetEmail: staffB.email,
        actorEmail: staffA.email,
      });

      // Manager assigned to a shift can also request a swap for their own shift
      const mgrShift = await createShiftViaApi({
        teamId,
        actorToken: owner.token,
        title: 'Manager Cover',
        startsAt: w2.startsAt,
        endsAt: w2.endsAt,
        assigneeUserId: manager.userId,
      });
      const mgrSwapRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: mgrShift.id, targetUserId: owner.userId });
      expect(mgrSwapRes.status).toBe(201);
      expect(mgrSwapRes.body.data.requesterUserId).toBe(manager.userId);
    });

    it('rejects non-assignee (403), unassigned shift (403), past/ended shift (400), non-member target (400), self target (400), unknown fields (400), and target overlap (409)', async () => {
      const { teamId, owner, staffA, staffB, staffC } = await createTeamFixture(0);
      const outsider = await createVerifiedUser('sw-outsider');
      const w = futureWindow(48);

      const staffAShift = await createShiftViaApi({
        teamId,
        actorToken: owner.token,
        title: 'Kitchen Shift',
        startsAt: w.startsAt,
        endsAt: w.endsAt,
        assigneeUserId: staffA.userId,
      });

      const unassignedShift = await createShiftViaApi({
        teamId,
        actorToken: owner.token,
        title: 'Open Shift',
        startsAt: w.startsAt,
        endsAt: w.endsAt,
        assigneeUserId: null,
      });

      const pastShift = await createShiftViaApi({
        teamId,
        actorToken: owner.token,
        title: 'Yesterday Ended Shift',
        startsAt: new Date(Date.now() - 20 * 60 * 60 * 1000).toISOString(),
        endsAt: new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString(),
        assigneeUserId: staffA.userId,
      });

      const staffBOverlapShift = await createShiftViaApi({
        teamId,
        actorToken: owner.token,
        title: 'Staff B Existing',
        startsAt: w.startsAt,
        endsAt: w.endsAt,
        assigneeUserId: staffB.userId,
      });
      expect(staffBOverlapShift.assigneeUserId).toBe(staffB.userId);

      // Non-assignee -> 403 FORBIDDEN
      const nonAssigneeRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffC.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: staffAShift.id, targetUserId: staffB.userId });
      expect(nonAssigneeRes.status).toBe(403);
      expect(nonAssigneeRes.body.error.code).toBe('FORBIDDEN');

      // Unassigned shift -> 403 FORBIDDEN
      const unassignedRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: unassignedShift.id, targetUserId: staffB.userId });
      expect(unassignedRes.status).toBe(403);
      expect(unassignedRes.body.error.code).toBe('FORBIDDEN');

      // Past / ended shift -> 400 VALIDATION_ERROR (FR-SWAP-01)
      const pastRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: pastShift.id, targetUserId: staffC.userId });
      expect(pastRes.status).toBe(400);
      expect(pastRes.body.error.code).toBe('VALIDATION_ERROR');
      expect(pastRes.body.error.message).toBe(PAST_SHIFT_SWAP_MESSAGE);

      // Non-member target -> 400 VALIDATION_ERROR
      const nonMemberTargetRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: staffAShift.id, targetUserId: outsider.userId });
      expect(nonMemberTargetRes.status).toBe(400);
      expect(nonMemberTargetRes.body.error.code).toBe('VALIDATION_ERROR');

      // Self target -> 400 VALIDATION_ERROR
      const selfTargetRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: staffAShift.id, targetUserId: staffA.userId });
      expect(selfTargetRes.status).toBe(400);
      expect(selfTargetRes.body.error.code).toBe('VALIDATION_ERROR');

      // Unknown fields rejected (.strict()) -> 400 VALIDATION_ERROR
      const extraFieldRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          shiftId: staffAShift.id,
          targetUserId: staffC.userId,
          reason: 'Doctor visit',
          secondShiftId: 'shf_fake',
        });
      expect(extraFieldRes.status).toBe(400);
      expect(extraFieldRes.body.error.code).toBe('VALIDATION_ERROR');

      // Target has overlapping shift -> 409 SHIFT_OVERLAP
      const overlapRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: staffAShift.id, targetUserId: staffB.userId });
      expect(overlapRes.status).toBe(409);
      expect(overlapRes.body.error.code).toBe('SHIFT_OVERLAP');
      expect(overlapRes.body.error.message).toBe(SWAP_TARGET_OVERLAP_MESSAGE);
    });
  });

  describe('Duplicate pending swap guard & 12-way concurrency', () => {
    it('rejects sequential and 12 simultaneous swap requests with exactly one 201 and 11 400s, and catches DB unique index violation', async () => {
      const { teamId, shardIndex, owner, staffA, staffB, staffC } = await createTeamFixture(0);
      const w1 = futureWindow(48);
      const w2 = futureWindow(72);

      const shiftSeq = await createShiftViaApi({
        teamId,
        actorToken: owner.token,
        title: 'Seq Guard Shift',
        startsAt: w1.startsAt,
        endsAt: w1.endsAt,
        assigneeUserId: staffA.userId,
      });

      const first = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: shiftSeq.id, targetUserId: staffB.userId });
      expect(first.status).toBe(201);

      const second = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: shiftSeq.id, targetUserId: staffC.userId });
      expect(second.status).toBe(400);
      expect(second.body.error.code).toBe('VALIDATION_ERROR');
      expect(second.body.error.message).toBe(DUPLICATE_PENDING_SWAP_MESSAGE);

      // Direct DB check: swap_requests_shift_id_pending_key rejects a second PENDING insert at index level
      const shardDb = getShardClient(shardIndex, 'write');
      await expect(
        shardDb.swapRequest.create({
          data: {
            id: `swp_dup_${nanoid(8)}`,
            teamId,
            shiftId: shiftSeq.id,
            requesterId: staffA.userId,
            targetUserId: staffC.userId,
            status: 'PENDING',
          },
        }),
      ).rejects.toThrow();

      // 12 simultaneous requests -> exactly 1 success (201) and 11 duplicate errors (400)
      const shiftConcurrent = await createShiftViaApi({
        teamId,
        actorToken: owner.token,
        title: 'Burst Guard Shift',
        startsAt: w2.startsAt,
        endsAt: w2.endsAt,
        assigneeUserId: staffA.userId,
      });

      const burstResponses = await Promise.all(
        Array.from({ length: 12 }, (_, idx) =>
          request(app)
            .post(`/api/v1/teams/${teamId}/swaps`)
            .set('Authorization', `Bearer ${staffA.token}`)
            .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
            .send({
              shiftId: shiftConcurrent.id,
              targetUserId: idx % 2 === 0 ? staffB.userId : staffC.userId,
            }),
        ),
      );

      const createdCount = burstResponses.filter((r) => r.status === 201).length;
      const duplicateResponses = burstResponses.filter((r) => r.status === 400);
      expect(createdCount).toBe(1);
      expect(duplicateResponses).toHaveLength(11);
      for (const r of duplicateResponses) {
        expect(r.body.error.code).toBe('VALIDATION_ERROR');
        expect(r.body.error.message).toBe(DUPLICATE_PENDING_SWAP_MESSAGE);
      }

      const pendingRows = await shardDb.swapRequest.findMany({
        where: { teamId, shiftId: shiftConcurrent.id, status: 'PENDING' },
      });
      expect(pendingRows).toHaveLength(1);
    });
  });

  describe('Approve, double approval, rollback, overlap, reject & cancel state machine', () => {
    it('enforces optimistic double-approval: one 200 and one 409 ALREADY_RESOLVED across repeated concurrent races', async () => {
      const { teamId, shardIndex, owner, manager, staffA, staffB } = await createTeamFixture(0);
      const shardDb = getShardClient(shardIndex, 'write');

      for (let round = 0; round < 5; round += 1) {
        const w = futureWindow(48 + round * 24);
        const shift = await createShiftViaApi({
          teamId,
          actorToken: owner.token,
          title: `Race Shift ${round}`,
          startsAt: w.startsAt,
          endsAt: w.endsAt,
          assigneeUserId: staffA.userId,
        });

        const swapRes = await request(app)
          .post(`/api/v1/teams/${teamId}/swaps`)
          .set('Authorization', `Bearer ${staffA.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({ shiftId: shift.id, targetUserId: staffB.userId });
        expect(swapRes.status).toBe(201);
        const swapId = swapRes.body.data.id as string;
      await acceptFixture(teamId, swapId);

        const [resA, resB] = await Promise.all([
          request(app)
            .post(`/api/v1/teams/${teamId}/swaps/${swapId}/approve`)
            .set('Authorization', `Bearer ${owner.token}`)
            .set('X-Forwarded-For', forwardedHeader(nextTestIp())),
          request(app)
            .post(`/api/v1/teams/${teamId}/swaps/${swapId}/approve`)
            .set('Authorization', `Bearer ${manager.token}`)
            .set('X-Forwarded-For', forwardedHeader(nextTestIp())),
        ]);

        const statuses = [resA.status, resB.status].sort((a, b) => a - b);
        expect(statuses).toEqual([200, 409]);

        const failed = resA.status === 409 ? resA : resB;
        expect(failed.body.error.code).toBe('ALREADY_RESOLVED');

        const updatedShift = await shardDb.shift.findUnique({ where: { id: shift.id } });
        expect(updatedShift?.assigneeUserId).toBe(staffB.userId);

        const updatedSwap = await shardDb.swapRequest.findUnique({ where: { id: swapId } });
        expect(updatedSwap?.status).toBe('APPROVED');
        expect(updatedSwap?.version).toBe(3);

        const approveEvents = await shardDb.activityEvent.findMany({
          where: { teamId, subjectId: swapId, type: ACTIVITY_EVENT_TYPES.SWAP_APPROVED },
        });
        expect(approveEvents).toHaveLength(1);
      }
    });

    it('moves shift, bumps calver, allows approver who is requester or target, enforces current membership, and rolls back if activity insert fails', async () => {
      const { teamId, shardIndex, owner, manager, staffA, staffB, staffC } = await createTeamFixture(0);
      const shardDb = getShardClient(shardIndex, 'write');
      const w1 = futureWindow(48);
      const w2 = futureWindow(72);

      // Reset calver cleanly
      const verKey = buildCalendarVersionKey(teamId);
      const vBefore = Number((await redis.get(verKey)) ?? '0');

      const shift = await createShiftViaApi({
        teamId,
        actorToken: owner.token,
        title: 'Coffee Bar',
        startsAt: w1.startsAt,
        endsAt: w1.endsAt,
        assigneeUserId: staffA.userId,
      });

      const swapRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: shift.id, targetUserId: staffB.userId });
      expect(swapRes.status).toBe(201);
      const swapId = swapRes.body.data.id as string;
      await acceptFixture(teamId, swapId);

      // Simulated activity insert failure rolls back BOTH swap and shift and leaves calver untouched
      const vBeforeFail = Number((await redis.get(verKey)) ?? '0');
      const spy = vi
        .spyOn(ShiftsRepository.prototype, 'insertActivityEvent')
        .mockRejectedValueOnce(new Error('Simulated activity failure'));

      const failRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps/${swapId}/approve`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(failRes.status).toBe(500);
      spy.mockRestore();

      const afterFailSwap = await shardDb.swapRequest.findUnique({ where: { id: swapId } });
      const afterFailShift = await shardDb.shift.findUnique({ where: { id: shift.id } });
      expect(afterFailSwap?.status).toBe('PENDING');
      expect(afterFailSwap?.version).toBe(2);
      expect(afterFailShift?.assigneeUserId).toBe(staffA.userId);
      expect(Number((await redis.get(verKey)) ?? '0')).toBe(vBeforeFail);

      // Real approve succeeds, moves assignee, bumps calver, writes 1 SWAP_APPROVED event
      const okRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps/${swapId}/approve`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(okRes.status).toBe(200);
      expect(okRes.body.data.status).toBe('APPROVED');
      expect(okRes.body.data.resolvedByUserId).toBe(manager.userId);
      expect(okRes.body.data.shift.assigneeUserId).toBe(staffB.userId);
      expect(Number((await redis.get(verKey)) ?? '0')).toBe(vBefore + 2);

      // Approver may also be the requester or the target when they hold Manager/Owner role
      const mgrShift = await createShiftViaApi({
        teamId,
        actorToken: owner.token,
        title: 'Manager Cover Self Approve',
        startsAt: w2.startsAt,
        endsAt: w2.endsAt,
        assigneeUserId: manager.userId,
      });
      const selfReqSwap = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: mgrShift.id, targetUserId: staffC.userId });
      expect(selfReqSwap.status).toBe(201);

      await acceptFixture(teamId, selfReqSwap.body.data.id);

      // Remove staffC before approve -> 400 VALIDATION_ERROR and swap stays PENDING
      await db.membership.delete({
        where: { teamId_userId: { teamId, userId: staffC.userId } },
      });
      const missingTargetApprove = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps/${selfReqSwap.body.data.id}/approve`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(missingTargetApprove.status).toBe(400);
      expect(missingTargetApprove.body.error.code).toBe('VALIDATION_ERROR');
      const stillPending = await shardDb.swapRequest.findUnique({
        where: { id: selfReqSwap.body.data.id },
      });
      expect(stillPending?.status).toBe('PENDING');

      // Now request with manager as target and let manager (target) approve
      const staffC2 = await createVerifiedUser('sw-staff-c2');
      await db.membership.create({
        data: { id: `mem_${nanoid(12)}`, teamId, userId: staffC2.userId, role: 'STAFF' as Role },
      });
      const w3 = futureWindow(96);
      const tgtShift = await createShiftViaApi({
        teamId,
        actorToken: owner.token,
        title: 'Target Approves Own',
        startsAt: w3.startsAt,
        endsAt: w3.endsAt,
        assigneeUserId: staffC2.userId,
      });
      const tgtSwapRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffC2.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: tgtShift.id, targetUserId: manager.userId });
      expect(tgtSwapRes.status).toBe(201);

      await acceptFixture(teamId, tgtSwapRes.body.data.id);
      const selfTargetApproveRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps/${tgtSwapRes.body.data.id}/approve`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(selfTargetApproveRes.status).toBe(200);
      expect(selfTargetApproveRes.body.data.shift.assigneeUserId).toBe(manager.userId);
    });

    it('returns 409 SHIFT_OVERLAP when target gained an overlapping shift before approval, keeping swap PENDING, and allows back-to-back touching shifts', async () => {
      const { teamId, shardIndex, owner, manager, staffA, staffB } = await createTeamFixture(0);
      const shardDb = getShardClient(shardIndex, 'write');
      const w = futureWindow(48, 8);

      const shift = await createShiftViaApi({
        teamId,
        actorToken: owner.token,
        title: 'Day Floor',
        startsAt: w.startsAt,
        endsAt: w.endsAt,
        assigneeUserId: staffA.userId,
      });

      const swapRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: shift.id, targetUserId: staffB.userId });
      expect(swapRes.status).toBe(201);
      const swapId = swapRes.body.data.id as string;
      await acceptFixture(teamId, swapId);

      // Manager assigns staffB to a conflicting shift before approving the swap
      const conflictingShift = await createShiftViaApi({
        teamId,
        actorToken: manager.token,
        title: 'Overlap Shift',
        startsAt: new Date(new Date(w.startsAt).getTime() + 2 * 60 * 60 * 1000).toISOString(),
        endsAt: new Date(new Date(w.endsAt).getTime() + 2 * 60 * 60 * 1000).toISOString(),
        assigneeUserId: staffB.userId,
      });

      const clashApproveRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps/${swapId}/approve`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(clashApproveRes.status).toBe(409);
      expect(clashApproveRes.body.error.code).toBe('SHIFT_OVERLAP');

      const swapRow = await shardDb.swapRequest.findUnique({ where: { id: swapId } });
      const shiftRow = await shardDb.shift.findUnique({ where: { id: shift.id } });
      expect(swapRow?.status).toBe('PENDING');
      expect(shiftRow?.assigneeUserId).toBe(staffA.userId);

      // Move staffB's shift to start right at shift.endsAt (touching boundary, half-open) -> approve succeeds
      await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${conflictingShift.id}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          startsAt: w.endsAt,
          endsAt: new Date(new Date(w.endsAt).getTime() + 4 * 60 * 60 * 1000).toISOString(),
        })
        .expect(200);

      const cleanApproveRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps/${swapId}/approve`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(cleanApproveRes.status).toBe(200);
      expect(cleanApproveRes.body.data.status).toBe('APPROVED');
      expect(cleanApproveRes.body.data.shift.assigneeUserId).toBe(staffB.userId);
    });

    it('handles reject -> 409 ALREADY_RESOLVED, requester cancel, 403/404/409 cancel edges, and allows re-request after reject/cancel', async () => {
      const { teamId, shardIndex, owner, manager, staffA, staffB, staffC } = await createTeamFixture(0);
      const shardDb = getShardClient(shardIndex, 'write');
      const w = futureWindow(48);

      const shift = await createShiftViaApi({
        teamId,
        actorToken: owner.token,
        title: 'Counter Shift',
        startsAt: w.startsAt,
        endsAt: w.endsAt,
        assigneeUserId: staffA.userId,
      });

      const swap1Res = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: shift.id, targetUserId: staffB.userId });
      expect(swap1Res.status).toBe(201);
      const swap1Id = swap1Res.body.data.id as string;

      // Reject -> 200 REJECTED, shift unchanged
      const rejectRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps/${swap1Id}/reject`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(rejectRes.status).toBe(200);
      expect(rejectRes.body.data.status).toBe('REJECTED');
      expect(rejectRes.body.data.resolvedByUserId).toBe(manager.userId);
      expect(rejectRes.body.data.shift.assigneeUserId).toBe(staffA.userId);

      // Approve after reject -> 409 ALREADY_RESOLVED
      const approveAfterReject = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps/${swap1Id}/approve`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(approveAfterReject.status).toBe(409);
      expect(approveAfterReject.body.error.code).toBe('ALREADY_RESOLVED');

      // Re-request on same shift -> 201 PENDING
      const swap2Res = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: shift.id, targetUserId: staffB.userId });
      expect(swap2Res.status).toBe(201);
      const swap2Id = swap2Res.body.data.id as string;

      // Non-visible Staff (staffC) cancel -> 404 NOT_FOUND
      const invisibleCancel = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps/${swap2Id}/cancel`)
        .set('Authorization', `Bearer ${staffC.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(invisibleCancel.status).toBe(404);
      expect(invisibleCancel.body.error.code).toBe('NOT_FOUND');

      // Visible non-requester (staffB target, Manager) cancel -> 403 FORBIDDEN
      for (const otherToken of [staffB.token, manager.token]) {
        const forbiddenCancel = await request(app)
          .post(`/api/v1/teams/${teamId}/swaps/${swap2Id}/cancel`)
          .set('Authorization', `Bearer ${otherToken}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
        expect(forbiddenCancel.status).toBe(403);
        expect(forbiddenCancel.body.error.code).toBe('FORBIDDEN');
      }

      // Requester cancel -> 200 CANCELLED + SWAP_CANCELLED(cause: REQUESTER)
      const cancelRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps/${swap2Id}/cancel`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.data.status).toBe('CANCELLED');
      expect(cancelRes.body.data.resolvedByUserId).toBe(staffA.userId);

      const cancelEvents = await shardDb.activityEvent.findMany({
        where: { teamId, subjectId: swap2Id, type: ACTIVITY_EVENT_TYPES.SWAP_CANCELLED },
      });
      expect(cancelEvents).toHaveLength(1);
      expect((cancelEvents[0].payload as { cause?: string }).cause).toBe('REQUESTER');

      // Cancel when already cancelled -> 409 ALREADY_RESOLVED
      const doubleCancelRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps/${swap2Id}/cancel`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(doubleCancelRes.status).toBe(409);
      expect(doubleCancelRes.body.error.code).toBe('ALREADY_RESOLVED');
    });
  });

  describe('GET /swaps visibility, status filter, ordering & 100 hard cap', () => {
    it('enforces Staff vs Owner/Manager visibility, status filtering, newest-first order, and hard cap of 100', async () => {
      const { teamId, shardIndex, owner, manager, staffA, staffB, staffC } = await createTeamFixture(1);
      const shardDb = getShardClient(shardIndex, 'write');
      const w1 = futureWindow(48);
      const w2 = futureWindow(72);

      const shiftA = await createShiftViaApi({
        teamId,
        actorToken: owner.token,
        title: 'Shift A',
        startsAt: w1.startsAt,
        endsAt: w1.endsAt,
        assigneeUserId: staffA.userId,
      });
      const shiftB = await createShiftViaApi({
        teamId,
        actorToken: owner.token,
        title: 'Shift B',
        startsAt: w2.startsAt,
        endsAt: w2.endsAt,
        assigneeUserId: staffB.userId,
      });

      const swapA = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: shiftA.id, targetUserId: staffB.userId });
      expect(swapA.status).toBe(201);

      const swapB = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: shiftB.id, targetUserId: staffC.userId });
      expect(swapB.status).toBe(201);

      await request(app)
        .post(`/api/v1/teams/${teamId}/swaps/${swapB.body.data.id}/reject`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .expect(200);

      // staffA sees only swapA (requester); staffC sees only swapB (target); staffB sees both; Owner/Manager see both newest first
      const listA = await request(app)
        .get(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(listA.status).toBe(200);
      expect(listA.body.data.map((x: { id: string }) => x.id)).toEqual([swapA.body.data.id]);

      const listC = await request(app)
        .get(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffC.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(listC.status).toBe(200);
      expect(listC.body.data.map((x: { id: string }) => x.id)).toEqual([swapB.body.data.id]);

      const listMgr = await request(app)
        .get(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(listMgr.status).toBe(200);
      expect(listMgr.body.data.map((x: { id: string }) => x.id)).toEqual([
        swapB.body.data.id,
        swapA.body.data.id,
      ]);

      // Status filter & invalid status query
      const pendingOnly = await request(app)
        .get(`/api/v1/teams/${teamId}/swaps`)
        .query({ status: 'PENDING' })
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(pendingOnly.status).toBe(200);
      expect(pendingOnly.body.data.map((x: { id: string }) => x.id)).toEqual([swapA.body.data.id]);

      const badStatus = await request(app)
        .get(`/api/v1/teams/${teamId}/swaps`)
        .query({ status: 'BOGUS' })
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(badStatus.status).toBe(400);
      expect(badStatus.body.error.code).toBe('VALIDATION_ERROR');

      // Hard cap of 100
      const baseCreatedAt = Date.now() + 60_000;
      await shardDb.swapRequest.createMany({
        data: Array.from({ length: 103 }, (_, i) => ({
          id: `swp_cap_${String(i).padStart(3, '0')}_${nanoid(6)}`,
          teamId,
          shiftId: shiftA.id,
          requesterId: staffA.userId,
          targetUserId: staffB.userId,
          status: 'REJECTED' as const,
          createdAt: new Date(baseCreatedAt + i * 100),
        })),
      });

      const cappedRes = await request(app)
        .get(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(cappedRes.status).toBe(200);
      expect(cappedRes.body.data).toHaveLength(MAX_SWAPS_LIST_LIMIT);
    });
  });

  describe('Auto-cancel on shift edits/delete, lock-order concurrency, cache parity, Staff DELETE gap & rate limit', () => {
    it('auto-cancels pending swap on startsAt, endsAt, assigneeUserId change or shift delete, while preserving it on title or note edits', async () => {
      const { teamId, shardIndex, owner, manager, staffA, staffB, staffC } = await createTeamFixture(0);
      const shardDb = getShardClient(shardIndex, 'write');

      const makePendingSwapShift = async (offsetHours: number, title: string) => {
        const w = futureWindow(offsetHours);
        const shift = await createShiftViaApi({
          teamId,
          actorToken: owner.token,
          title,
          startsAt: w.startsAt,
          endsAt: w.endsAt,
          assigneeUserId: staffA.userId,
        });
        const swapRes = await request(app)
          .post(`/api/v1/teams/${teamId}/swaps`)
          .set('Authorization', `Bearer ${staffA.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({ shiftId: shift.id, targetUserId: staffB.userId });
        expect(swapRes.status).toBe(201);
        return { shift, swapId: swapRes.body.data.id as string };
      };

      // 1) Title and note edits MUST NOT cancel pending swap
      const keepCase = await makePendingSwapShift(48, 'Keep Title/Note');
      await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${keepCase.shift.id}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ title: 'Renamed Title', note: 'Updated note' })
        .expect(200);

      const keepSwapRow = await shardDb.swapRequest.findUnique({ where: { id: keepCase.swapId } });
      expect(keepSwapRow?.status).toBe('PENDING');
      const keepCancelEvents = await shardDb.activityEvent.findMany({
        where: { teamId, subjectId: keepCase.swapId, type: ACTIVITY_EVENT_TYPES.SWAP_CANCELLED },
      });
      expect(keepCancelEvents).toHaveLength(0);

      // 2) startsAt change cancels pending swap with cause SHIFT_CHANGED
      const startCase = await makePendingSwapShift(72, 'Start Change');
      await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${startCase.shift.id}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          startsAt: new Date(new Date(startCase.shift.startsAt).getTime() + 60 * 60 * 1000).toISOString(),
        })
        .expect(200);
      const startSwapRow = await shardDb.swapRequest.findUnique({ where: { id: startCase.swapId } });
      expect(startSwapRow?.status).toBe('CANCELLED');
      const startCancelEvents = await shardDb.activityEvent.findMany({
        where: { teamId, subjectId: startCase.swapId, type: ACTIVITY_EVENT_TYPES.SWAP_CANCELLED },
      });
      expect(startCancelEvents).toHaveLength(1);
      expect((startCancelEvents[0].payload as { cause?: string; actorEmail?: string }).cause).toBe(
        'SHIFT_CHANGED',
      );
      expect((startCancelEvents[0].payload as { actorEmail?: string }).actorEmail).toBe(
        manager.email,
      );

      // 3) endsAt change cancels pending swap with cause SHIFT_CHANGED
      const endCase = await makePendingSwapShift(96, 'End Change');
      await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${endCase.shift.id}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({
          endsAt: new Date(new Date(endCase.shift.endsAt).getTime() + 60 * 60 * 1000).toISOString(),
        })
        .expect(200);
      expect(
        (await shardDb.swapRequest.findUnique({ where: { id: endCase.swapId } }))?.status,
      ).toBe('CANCELLED');

      // 4) assigneeUserId change cancels pending swap with cause SHIFT_CHANGED
      const assignCase = await makePendingSwapShift(120, 'Assignee Change');
      await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${assignCase.shift.id}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ assigneeUserId: staffC.userId })
        .expect(200);
      expect(
        (await shardDb.swapRequest.findUnique({ where: { id: assignCase.swapId } }))?.status,
      ).toBe('CANCELLED');

      // 5) Shift hard delete cancels pending swap with cause SHIFT_DELETED, records SWAP_CANCELLED + SHIFT_DELETED, and GET /swaps handles deleted shift
      const delCase = await makePendingSwapShift(144, 'Delete Shift Case');
      await request(app)
        .delete(`/api/v1/teams/${teamId}/shifts/${delCase.shift.id}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .expect(200);

      const delSwapRow = await shardDb.swapRequest.findUnique({ where: { id: delCase.swapId } });
      expect(delSwapRow?.status).toBe('CANCELLED');

      const delSwapEvents = await shardDb.activityEvent.findMany({
        where: { teamId, subjectId: delCase.swapId, type: ACTIVITY_EVENT_TYPES.SWAP_CANCELLED },
      });
      expect(delSwapEvents).toHaveLength(1);
      expect((delSwapEvents[0].payload as { cause?: string }).cause).toBe('SHIFT_DELETED');

      const listAfterDel = await request(app)
        .get(`/api/v1/teams/${teamId}/swaps`)
        .query({ status: 'CANCELLED' })
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(listAfterDel.status).toBe(200);
      const deletedSwapDto = (listAfterDel.body.data as Array<{ id: string; shift: unknown }>).find(
        (x) => x.id === delCase.swapId,
      );
      expect(deletedSwapDto).toBeDefined();
      expect(deletedSwapDto?.shift).toBeNull();
    });

    it('completes concurrent approve and shift edit on the same shift cleanly with zero deadlocks', async () => {
      const { teamId, shardIndex, owner, manager, staffA, staffB } = await createTeamFixture(0);
      const shardDb = getShardClient(shardIndex, 'write');

      for (let round = 0; round < 8; round += 1) {
        const w = futureWindow(48 + round * 24);
        const shift = await createShiftViaApi({
          teamId,
          actorToken: owner.token,
          title: `LockOrder Shift ${round}`,
          startsAt: w.startsAt,
          endsAt: w.endsAt,
          assigneeUserId: staffA.userId,
        });

        const swapRes = await request(app)
          .post(`/api/v1/teams/${teamId}/swaps`)
          .set('Authorization', `Bearer ${staffA.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({ shiftId: shift.id, targetUserId: staffB.userId });
        expect(swapRes.status).toBe(201);
        const swapId = swapRes.body.data.id as string;
      await acceptFixture(teamId, swapId);

        const [approveRes, patchRes] = await Promise.all([
          request(app)
            .post(`/api/v1/teams/${teamId}/swaps/${swapId}/approve`)
            .set('Authorization', `Bearer ${owner.token}`)
            .set('X-Forwarded-For', forwardedHeader(nextTestIp())),
          request(app)
            .patch(`/api/v1/teams/${teamId}/shifts/${shift.id}`)
            .set('Authorization', `Bearer ${manager.token}`)
            .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
            .send({
              startsAt: new Date(new Date(w.startsAt).getTime() + 30 * 60 * 1000).toISOString(),
            }),
        ]);

        // Neither call may fail with 500 deadlock
        expect(patchRes.status).toBe(200);
        expect([200, 409]).toContain(approveRes.status);

        const finalSwap = await shardDb.swapRequest.findUnique({ where: { id: swapId } });
        if (approveRes.status === 200) {
          expect(finalSwap?.status).toBe('APPROVED');
        } else {
          expect(approveRes.body.error.code).toBe('ALREADY_RESOLVED');
          expect(finalSwap?.status).toBe('CANCELLED');
        }
      }
    });

    it('returns identical calendar results after swap approval with CACHE_ENABLED=false and CACHE_ENABLED=true', async () => {
      const { teamId, owner, manager, staffA, staffB } = await createTeamFixture(0);
      const fromDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const toDate = new Date(Date.now() + 96 * 60 * 60 * 1000);
      const w = futureWindow(48);

      const shift = await createShiftViaApi({
        teamId,
        actorToken: owner.token,
        title: 'Cached Swap Shift',
        startsAt: w.startsAt,
        endsAt: w.endsAt,
        assigneeUserId: staffA.userId,
      });

      const swapRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: shift.id, targetUserId: staffB.userId });
      expect(swapRes.status).toBe(201);

      await acceptFixture(teamId, swapRes.body.data.id);

      // Warm cache before approve
      config.CACHE_ENABLED = true;
      const beforeCached = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({ from: fromDate.toISOString(), to: toDate.toISOString() })
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(beforeCached.status).toBe(200);
      expect(beforeCached.body.data[0].assigneeUserId).toBe(staffA.userId);

      // Ensure cached key exists
      const calVer = (await redis.get(buildCalendarVersionKey(teamId))) ?? '0';
      const cacheKey = buildCalendarCacheKey(teamId, calVer, fromDate, toDate);
      if (cacheKey) {
        expect(await redis.get(cacheKey)).not.toBeNull();
      }

      // Approve swap -> bumps calver
      await request(app)
        .post(`/api/v1/teams/${teamId}/swaps/${swapRes.body.data.id}/approve`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .expect(200);

      const afterCached = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({ from: fromDate.toISOString(), to: toDate.toISOString() })
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(afterCached.status).toBe(200);
      expect(afterCached.body.data[0].assigneeUserId).toBe(staffB.userId);

      config.CACHE_ENABLED = false;
      const afterUncached = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({ from: fromDate.toISOString(), to: toDate.toISOString() })
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(afterUncached.status).toBe(200);
      expect(afterUncached.body.data).toEqual(afterCached.body.data);
    });

    it('returns 403 FORBIDDEN when Staff tries to DELETE a shift and leaves both shift and pending swap intact (FR-PERM-01)', async () => {
      const { teamId, shardIndex, owner, staffA, staffB } = await createTeamFixture(0);
      const shardDb = getShardClient(shardIndex, 'write');
      const w = futureWindow(48);

      const shift = await createShiftViaApi({
        teamId,
        actorToken: owner.token,
        title: 'Staff Cannot Delete',
        startsAt: w.startsAt,
        endsAt: w.endsAt,
        assigneeUserId: staffA.userId,
      });

      const swapRes = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: shift.id, targetUserId: staffB.userId });
      expect(swapRes.status).toBe(201);

      const deleteAttempt = await request(app)
        .delete(`/api/v1/teams/${teamId}/shifts/${shift.id}`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));

      expect(deleteAttempt.status).toBe(403);
      expect(deleteAttempt.body.error.code).toBe('FORBIDDEN');

      const stillShift = await shardDb.shift.findUnique({ where: { id: shift.id } });
      const stillSwap = await shardDb.swapRequest.findUnique({
        where: { id: swapRes.body.data.id },
      });
      expect(stillShift).not.toBeNull();
      expect(stillShift?.title).toBe('Staff Cannot Delete');
      expect(stillSwap?.status).toBe('PENDING');
    });

    it('enforces per-user rate limit (429 RATE_LIMITED with Retry-After) on swap routes', async () => {
      const { teamId, staffA } = await createTeamFixture(0);
      const key = `ratelimit:id:user:${staffA.userId.toLowerCase()}`;
      trackedRedisKeys.add(key);

      await redis.set(key, '600', 'EX', 60);

      const limitedList = await request(app)
        .get(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(limitedList.status).toBe(429);
      expect(limitedList.body.error.code).toBe('RATE_LIMITED');
      expect(Number(limitedList.headers['retry-after'])).toBeGreaterThan(0);

      const limitedCreate = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: 'shf_any', targetUserId: staffA.userId });
      expect(limitedCreate.status).toBe(429);
      expect(limitedCreate.body.error.code).toBe('RATE_LIMITED');
    });

    it('returns the standard 500 INTERNAL envelope with X-Request-Id and no leaked internals when shard transaction wait times out (P2028)', async () => {
      const { teamId, shardIndex, owner, staffA, staffB } = await createTeamFixture(0);
      const shardDb = getShardClient(shardIndex, 'write');
      const w = futureWindow(48);

      const shift = await createShiftViaApi({
        teamId,
        actorToken: owner.token,
        title: 'Timeout Test Shift',
        startsAt: w.startsAt,
        endsAt: w.endsAt,
        assigneeUserId: staffA.userId,
      });

      const txTimeoutErr = new ShardPrisma.PrismaClientKnownRequestError(
        'Transaction API error: Unable to start a transaction in the given time (postgres://internal:secret@localhost/rota_shard_0)',
        {
          code: 'P2028',
          clientVersion: '6.19.3',
        },
      );
      vi.spyOn(shardDb, '$transaction').mockRejectedValueOnce(txTimeoutErr);

      const res = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: shift.id, targetUserId: staffB.userId });

      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        error: {
          code: 'INTERNAL',
          message: 'An internal server error occurred',
        },
      });
      expect(typeof res.headers['x-request-id']).toBe('string');
      expect((res.headers['x-request-id'] as string).length).toBeGreaterThan(0);
      expect(res.text).not.toContain('P2028');
      expect(res.text).not.toContain('Unable to start a transaction');
      expect(res.text).not.toContain('postgres://');
      expect(res.text).not.toContain('rota_shard_0');
      expect(res.text).not.toContain('stack');

      const swaps = await shardDb.swapRequest.findMany({ where: { teamId } });
      expect(swaps).toHaveLength(0);
    });
  });
});
