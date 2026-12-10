import { describe, it, expect, beforeAll, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { nanoid } from 'nanoid';
import type { Transporter } from 'nodemailer';
import { app } from '../src/app.js';
import { config, DEV_JWT_ACCESS_SECRET_PLACEHOLDER } from '../src/config/env.js';
import {
  buildCalendarCacheKey,
  buildCalendarVersionKey,
  buildRosterCacheKey,
  buildRosterVersionKey,
  getCacheVersion,
  getCachedJson,
  setCachedJson,
} from '../src/lib/cache.js';
import { getGlobal, getShardClient } from '../src/lib/db.js';
import { defaultEmailQueue, type EmailJobData } from '../src/lib/email/queue.js';
import { getRedis } from '../src/lib/redis.js';
import { assignShardIndex } from '../src/lib/shard-routing.js';
import { signAccessToken } from '../src/lib/tokens.js';
import { ACTIVITY_EVENT_TYPES } from '../src/modules/activity/activity.types.js';
import { logger } from '../src/lib/logger.js';
import { MembersRepository } from '../src/modules/members/members.repository.js';
import { MembersService } from '../src/modules/members/members.service.js';
import { getTeamMembers } from '../src/modules/teams/teams.service.js';
import { TEAM_INITIAL_STATUS } from '../src/modules/teams/teams.constants.js';
import type { Role } from '../src/generated/global/index.js';

const PRD_SECTION_11_CODES = new Set([
  'VALIDATION_ERROR',
  'UNAUTHENTICATED',
  'TOKEN_REUSED',
  'FORBIDDEN',
  'EMAIL_NOT_VERIFIED',
  'NOT_FOUND',
  'SEAT_LIMIT_REACHED',
  'SHIFT_OVERLAP',
  'ALREADY_RESOLVED',
  'REQUEST_IN_PROGRESS',
  'PAYMENT_IN_PROGRESS',
  'PLAN_NO_EXTRA_SEATS',
  'SEATS_EXCEED_TARGET',
  'TOKEN_USED',
  'IDEMPOTENCY_KEY_REUSED',
  'RATE_LIMITED',
  'TEAM_RESTRICTED',
  'INTERNAL',
]);

describe('Phase 23: Member Removal Cleanup & Roster Cache', () => {
  const db = getGlobal('write');
  const redis = getRedis();
  const secret = config.JWT_ACCESS_SECRET || DEV_JWT_ACCESS_SECRET_PLACEHOLDER;
  const originalTransporter = defaultEmailQueue.getTransporter();

  const createdUserIds: string[] = [];
  const createdTeamIds: Array<{ id: string; shardIndex: number }> = [];
  const trackedRedisKeys = new Set<string>();
  let queuedEmails: Array<{ name: string; data: EmailJobData }> = [];
  let ipCounter = 30;

  function nextTestIp(): string {
    ipCounter += 1;
    const third = Math.floor(ipCounter / 200) + 190;
    const fourth = (ipCounter % 200) + 10;
    const ip = `203.0.${third}.${fourth}`;
    trackedRedisKeys.add(`ratelimit:ip:general:${ip}`);
    return ip;
  }

  function forwardedHeader(ip: string): string {
    return `${ip}, 162.158.1.1, 10.0.1.2`;
  }

  function offsetHoursWindow(offsetHours: number, durationHours = 4): { startsAt: string; endsAt: string } {
    const startMs = Date.now() + offsetHours * 60 * 60 * 1000;
    return {
      startsAt: new Date(startMs).toISOString(),
      endsAt: new Date(startMs + durationHours * 60 * 60 * 1000).toISOString(),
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
    trackedRedisKeys.add(`ratelimit:id:invite_accept:${userId.toLowerCase()}`);
    const token = signAccessToken({ sub: userId, sid: sessionId }, secret);
    return { userId, email, token };
  }

  async function createTeamFixture(preferredShard: 0 | 1 = 0) {
    const owner = await createVerifiedUser('p23-owner');
    const manager = await createVerifiedUser('p23-mgr');
    const targetUser = await createVerifiedUser('p23-target');
    const peerA = await createVerifiedUser('p23-peera');
    const peerB = await createVerifiedUser('p23-peerb');
    const outsider = await createVerifiedUser('p23-out');

    let teamId = `team_${nanoid(12)}`;
    while (assignShardIndex(teamId, 2) !== preferredShard) {
      teamId = `team_${nanoid(12)}`;
    }

    await db.team.create({
      data: {
        id: teamId,
        name: `Removal Cafe S${preferredShard}`,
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
        { id: `mem_${nanoid(12)}`, teamId, userId: targetUser.userId, role: 'STAFF' as Role },
        { id: `mem_${nanoid(12)}`, teamId, userId: peerA.userId, role: 'STAFF' as Role },
        { id: `mem_${nanoid(12)}`, teamId, userId: peerB.userId, role: 'STAFF' as Role },
      ],
    });

    createdTeamIds.push({ id: teamId, shardIndex: preferredShard });
    trackedRedisKeys.add(buildCalendarVersionKey(teamId));
    trackedRedisKeys.add(buildRosterVersionKey(teamId));
    for (let v = 0; v <= 10; v += 1) {
      trackedRedisKeys.add(buildRosterCacheKey(teamId, String(v)));
    }
    trackedRedisKeys.add(`ratelimit:id:invite_create:${owner.userId.toLowerCase()}`);
    trackedRedisKeys.add(`ratelimit:id:invite_create_team:${teamId.toLowerCase()}`);

    return {
      teamId,
      shardIndex: preferredShard,
      owner,
      manager,
      targetUser,
      peerA,
      peerB,
      outsider,
    };
  }

  async function createShiftApi(
    teamId: string,
    token: string,
    body: { title: string; startsAt: string; endsAt: string; assigneeUserId: string | null },
  ): Promise<string> {
    const res = await request(app)
      .post(`/api/v1/teams/${teamId}/shifts`)
      .set('Authorization', `Bearer ${token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send(body);
    expect(res.status).toBe(201);
    return res.body.data.id as string;
  }

  async function createSwapApi(
    teamId: string,
    requesterToken: string,
    shiftId: string,
    targetUserId: string,
  ): Promise<string> {
    const res = await request(app)
      .post(`/api/v1/teams/${teamId}/swaps`)
      .set('Authorization', `Bearer ${requesterToken}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ shiftId, targetUserId });
    expect(res.status).toBe(201);
    return res.body.data.id as string;
  }

  beforeAll(async () => {
    if (redis.status === 'wait') {
      await redis.connect();
    }
    const fakeTransporter = {
      sendMail: async () => ({ messageId: 'fake-p23-msg' }),
    } as unknown as Transporter;
    defaultEmailQueue.setTransporter(fakeTransporter);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await defaultEmailQueue.drain();
    queuedEmails = [];
  });

  afterAll(async () => {
    defaultEmailQueue.setTransporter(originalTransporter);

    if (trackedRedisKeys.size > 0) {
      await redis.del(...Array.from(trackedRedisKeys));
    }

    for (const t of createdTeamIds) {
      const shardDb = getShardClient(t.shardIndex, 'write');
      await shardDb.activityEvent.deleteMany({ where: { teamId: t.id } });
      await shardDb.swapRequest.deleteMany({ where: { teamId: t.id } });
      await shardDb.shift.deleteMany({ where: { teamId: t.id } });
    }

    const globalIds = createdTeamIds.map((t) => t.id);
    if (globalIds.length > 0) {
      await db.invite.deleteMany({ where: { teamId: { in: globalIds } } });
      await db.membership.deleteMany({ where: { teamId: { in: globalIds } } });
      await db.team.deleteMany({ where: { id: { in: globalIds } } });
    }

    if (createdUserIds.length > 0) {
      await db.authSession.deleteMany({ where: { userId: { in: createdUserIds } } });
      await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  describe('1. Removal cleanup on shifts, swaps, and activity events', () => {
    it('cancels pending swaps as requester and target, keeps resolved history and peer swaps, unassigns future shifts, preserves past shifts, and writes SHIFT_UPDATED + SWAP_CANCELLED (MEMBER_REMOVED)', async () => {
      const { teamId, shardIndex, owner, manager, targetUser, peerA, peerB } =
        await createTeamFixture(0);
      const shardDb = getShardClient(shardIndex, 'read');

      // Past shift assigned to targetUser -> must keep assignee on removal
      const pastWindow = offsetHoursWindow(-48, 4);
      const pastShiftId = await createShiftApi(teamId, manager.token, {
        title: 'Past Stock Check',
        ...pastWindow,
        assigneeUserId: targetUser.userId,
      });

      // Future shifts:
      // 1) Assigned to targetUser + PENDING swap as requester
      const fut1Id = await createShiftApi(teamId, manager.token, {
        title: 'Morning Counter',
        ...offsetHoursWindow(24, 4),
        assigneeUserId: targetUser.userId,
      });
      const swapAsRequesterId = await createSwapApi(
        teamId,
        targetUser.token,
        fut1Id,
        peerA.userId,
      );

      // 2) Assigned to peerA + PENDING swap where targetUser is target
      const fut2Id = await createShiftApi(teamId, manager.token, {
        title: 'Afternoon Floor',
        ...offsetHoursWindow(30, 4),
        assigneeUserId: peerA.userId,
      });
      const swapAsTargetId = await createSwapApi(
        teamId,
        peerA.token,
        fut2Id,
        targetUser.userId,
      );

      // 3) Future shift assigned to targetUser with an APPROVED historical swap + no pending swap
      const fut3Id = await createShiftApi(teamId, manager.token, {
        title: 'Opening Espresso',
        ...offsetHoursWindow(48, 4),
        assigneeUserId: peerB.userId,
      });
      const approvedHistorySwapId = await createSwapApi(
        teamId,
        peerB.token,
        fut3Id,
        targetUser.userId,
      );
      await request(app).post(`/api/v1/teams/${teamId}/swaps/${approvedHistorySwapId}/accept`)
        .set('Authorization', `Bearer ${targetUser.token}`).expect(200);
      await request(app)
        .post(`/api/v1/teams/${teamId}/swaps/${approvedHistorySwapId}/approve`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .expect(200);
      // After approve, fut3 is now assigned to targetUser, and approvedHistorySwapId is APPROVED

      // 4) Unrelated PENDING swap between peerA and peerB -> must remain PENDING
      const fut4Id = await createShiftApi(teamId, manager.token, {
        title: 'Peer Closing',
        ...offsetHoursWindow(72, 4),
        assigneeUserId: peerB.userId,
      });
      const unrelatedPendingSwapId = await createSwapApi(
        teamId,
        peerB.token,
        fut4Id,
        peerA.userId,
      );

      // 5) Rejected historical swap involving targetUser -> must remain REJECTED
      const fut5Id = await createShiftApi(teamId, manager.token, {
        title: 'Pastry Prep',
        ...offsetHoursWindow(96, 4),
        assigneeUserId: peerA.userId,
      });
      const rejectedHistorySwapId = await createSwapApi(
        teamId,
        peerA.token,
        fut5Id,
        targetUser.userId,
      );
      await request(app)
        .post(`/api/v1/teams/${teamId}/swaps/${rejectedHistorySwapId}/reject`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .expect(200);

      // Warm calendar cache before removal to prove calver bump invalidates it
      const calFrom = new Date(Date.now() - 72 * 60 * 60 * 1000);
      const calTo = new Date(Date.now() + 120 * 60 * 60 * 1000);
      const calVerBefore = (await getCacheVersion(buildCalendarVersionKey(teamId))) ?? '0';
      const warmCalKey = buildCalendarCacheKey(teamId, calVerBefore, calFrom, calTo);
      const calWarmRes = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts?from=${encodeURIComponent(calFrom.toISOString())}&to=${encodeURIComponent(calTo.toISOString())}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(calWarmRes.status).toBe(200);
      if (warmCalKey) {
        trackedRedisKeys.add(warmCalKey);
      }

      // Remove targetUser (Owner only)
      const removeRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${targetUser.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(removeRes.status).toBe(200);
      expect(removeRes.body.data.removed).toBe(true);
      expect(removeRes.body.data.userId).toBe(targetUser.userId);

      // Future shifts assigned to targetUser (fut1 and fut3) are now unassigned
      const fut1 = await shardDb.shift.findUnique({ where: { id: fut1Id } });
      const fut2 = await shardDb.shift.findUnique({ where: { id: fut2Id } });
      const fut3 = await shardDb.shift.findUnique({ where: { id: fut3Id } });
      const pastShift = await shardDb.shift.findUnique({ where: { id: pastShiftId } });
      expect(fut1?.assigneeUserId).toBeNull();
      expect(fut2?.assigneeUserId).toBe(peerA.userId);
      expect(fut3?.assigneeUserId).toBeNull();
      expect(pastShift?.assigneeUserId).toBe(targetUser.userId);

      // Pending swaps involving targetUser were explicitly CANCELLED; history & peers untouched
      const reqSwap = await shardDb.swapRequest.findUnique({ where: { id: swapAsRequesterId } });
      const tgtSwap = await shardDb.swapRequest.findUnique({ where: { id: swapAsTargetId } });
      const approvedHist = await shardDb.swapRequest.findUnique({ where: { id: approvedHistorySwapId } });
      const rejectedHist = await shardDb.swapRequest.findUnique({ where: { id: rejectedHistorySwapId } });
      const unrelatedSwap = await shardDb.swapRequest.findUnique({ where: { id: unrelatedPendingSwapId } });

      expect(reqSwap?.status).toBe('CANCELLED');
      expect(reqSwap?.resolvedBy).toBe(owner.userId);
      expect(tgtSwap?.status).toBe('CANCELLED');
      expect(tgtSwap?.resolvedBy).toBe(owner.userId);
      expect(approvedHist?.status).toBe('APPROVED');
      expect(rejectedHist?.status).toBe('REJECTED');
      expect(unrelatedSwap?.status).toBe('PENDING');

      // GET /swaps for remaining manager still shows cancelled swaps and resolved history
      const swapsAfterRes = await request(app)
        .get(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(swapsAfterRes.status).toBe(200);
      const swapStatusById = new Map<string, string>(
        (swapsAfterRes.body.data as Array<{ id: string; status: string }>).map((s) => [s.id, s.status]),
      );
      expect(swapStatusById.get(swapAsRequesterId)).toBe('CANCELLED');
      expect(swapStatusById.get(swapAsTargetId)).toBe('CANCELLED');
      expect(swapStatusById.get(approvedHistorySwapId)).toBe('APPROVED');
      expect(swapStatusById.get(rejectedHistorySwapId)).toBe('REJECTED');
      expect(swapStatusById.get(unrelatedPendingSwapId)).toBe('PENDING');

      // Activity events: SHIFT_UPDATED for fut1 & fut3 only (none for pastShift)
      const shiftUpdateEvents = await shardDb.activityEvent.findMany({
        where: {
          teamId,
          type: ACTIVITY_EVENT_TYPES.SHIFT_UPDATED,
          actorId: owner.userId,
        },
        orderBy: { subjectId: 'asc' },
      });
      const unassignedSubjectIds = shiftUpdateEvents.map((e) => e.subjectId).sort();
      expect(unassignedSubjectIds).toEqual([fut1Id, fut3Id].sort());
      for (const ev of shiftUpdateEvents) {
        expect(ev.payload).toEqual({
          actorEmail: owner.email,
          assigneeEmail: targetUser.email,
          changes: {
            assigneeUserId: { old: targetUser.userId, new: null },
            assigneeEmail: { old: targetUser.email, new: null },
          },
        });
      }

      // Activity events: SWAP_CANCELLED with cause MEMBER_REMOVED for the 2 pending swaps
      const cancelEvents = await shardDb.activityEvent.findMany({
        where: {
          teamId,
          type: ACTIVITY_EVENT_TYPES.SWAP_CANCELLED,
        },
      });
      const bySwapId = new Map(cancelEvents.map((e) => [e.subjectId, e]));
      expect(bySwapId.size).toBe(2);
      expect(bySwapId.get(swapAsRequesterId)?.actorId).toBe(owner.userId);
      expect(bySwapId.get(swapAsRequesterId)?.payload).toMatchObject({
        swapId: swapAsRequesterId,
        shiftId: fut1Id,
        requesterEmail: targetUser.email,
        targetEmail: peerA.email,
        actorEmail: owner.email,
        cause: 'MEMBER_REMOVED',
      });
      expect(bySwapId.get(swapAsTargetId)?.actorId).toBe(owner.userId);
      expect(bySwapId.get(swapAsTargetId)?.payload).toMatchObject({
        swapId: swapAsTargetId,
        shiftId: fut2Id,
        requesterEmail: peerA.email,
        targetEmail: targetUser.email,
        actorEmail: owner.email,
        cause: 'MEMBER_REMOVED',
      });

      // calver bumped and fresh calendar reflects unassigned shifts
      const calVerAfter = await getCacheVersion(buildCalendarVersionKey(teamId));
      expect(Number(calVerAfter)).toBeGreaterThan(Number(calVerBefore));
      if (calVerAfter) {
        const nextCalKey = buildCalendarCacheKey(teamId, calVerAfter, calFrom, calTo);
        if (nextCalKey) trackedRedisKeys.add(nextCalKey);
      }

      const calFreshRes = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts?from=${encodeURIComponent(calFrom.toISOString())}&to=${encodeURIComponent(calTo.toISOString())}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(calFreshRes.status).toBe(200);
      const freshById = new Map<string, string | null>(
        (calFreshRes.body.data as Array<{ id: string; assigneeUserId: string | null }>).map((s) => [
          s.id,
          s.assigneeUserId,
        ]),
      );
      expect(freshById.get(fut1Id)).toBeNull();
      expect(freshById.get(fut3Id)).toBeNull();
      expect(freshById.get(pastShiftId)).toBe(targetUser.userId);
    });
  });

  describe('2. Retry safety, idempotency, already-removed 404, and timeout 500', () => {
    it('re-running shard cleanup twice leaves identical state with zero duplicate events', async () => {
      const { teamId, shardIndex, owner, manager, targetUser, peerA } = await createTeamFixture(1);
      const shardDb = getShardClient(shardIndex, 'read');

      const shiftId = await createShiftApi(teamId, manager.token, {
        title: 'Bar Close',
        ...offsetHoursWindow(36, 4),
        assigneeUserId: targetUser.userId,
      });
      const swapId = await createSwapApi(teamId, targetUser.token, shiftId, peerA.userId);

      // Run initial removal via HTTP
      const res = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${targetUser.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(res.status).toBe(200);

      const eventCountAfterRemove = await shardDb.activityEvent.count({ where: { teamId } });

      // Run cleanupRemovedMemberWithRetry two more times -> zero changes, zero new events
      const svc = new MembersService();
      const scope = { teamId, shardIndex };
      const retry1 = await svc.cleanupRemovedMemberWithRetry(scope, owner.userId, targetUser.userId);
      const retry2 = await svc.cleanupRemovedMemberWithRetry(scope, owner.userId, targetUser.userId);

      expect(retry1).toEqual({ unassignedShiftCount: 0, cancelledSwapCount: 0 });
      expect(retry2).toEqual({ unassignedShiftCount: 0, cancelledSwapCount: 0 });
      expect(await shardDb.activityEvent.count({ where: { teamId } })).toBe(eventCountAfterRemove);
      expect((await shardDb.shift.findUnique({ where: { id: shiftId } }))?.assigneeUserId).toBeNull();
      expect((await shardDb.swapRequest.findUnique({ where: { id: swapId } }))?.status).toBe('CANCELLED');
    });

    it('recovers automatically inside removeMember after a simulated shard failure, and finishes cleanly via retry runner after a hard failure between DBs', async () => {
      const { teamId, shardIndex, owner, manager, targetUser, peerA } = await createTeamFixture(0);
      const shardDb = getShardClient(shardIndex, 'read');

      const shiftId = await createShiftApi(teamId, manager.token, {
        title: 'Retry Shift',
        ...offsetHoursWindow(20, 4),
        assigneeUserId: targetUser.userId,
      });
      const swapId = await createSwapApi(teamId, targetUser.token, shiftId, peerA.userId);

      // Part A: Simulated failure on attempt 1 recovers automatically on attempt 2 inside retry runner
      const repoA = new MembersRepository();
      const origCleanupA = repoA.cleanupRemovedMemberOnShard.bind(repoA);
      let callsA = 0;
      vi.spyOn(repoA, 'cleanupRemovedMemberOnShard').mockImplementation(async (params) => {
        callsA += 1;
        if (callsA === 1) {
          throw new Error('Simulated transient shard connection drop');
        }
        return origCleanupA(params);
      });

      const svcAutoRetry = new MembersService(repoA, undefined, {}, { maxAttempts: 3, retryDelayMs: 0 });
      const outcomeA = await svcAutoRetry.removeMember(teamId, targetUser.userId, owner.userId);
      expect(outcomeA.removed).toBe(true);
      expect(callsA).toBe(2);
      expect((await shardDb.shift.findUnique({ where: { id: shiftId } }))?.assigneeUserId).toBeNull();
      expect((await shardDb.swapRequest.findUnique({ where: { id: swapId } }))?.status).toBe('CANCELLED');

      // Part B: Simulated failure exhausting retries after global commit -> membership gone, then manual retry finishes shard cleanup
      const repoB = new MembersRepository();
      const shiftBId = await createShiftApi(teamId, manager.token, {
        title: 'Interrupted Shift',
        ...offsetHoursWindow(40, 4),
        assigneeUserId: peerA.userId,
      });
      vi.spyOn(repoB, 'cleanupRemovedMemberOnShard').mockRejectedValueOnce(
        new Error('Simulated crash after global commit'),
      );
      const svcOneTry = new MembersService(repoB, undefined, {}, { maxAttempts: 1, retryDelayMs: 0 });
      await expect(svcOneTry.removeMember(teamId, peerA.userId, owner.userId)).rejects.toThrow(
        'Simulated crash after global commit',
      );

      // Global membership was already removed (immediate 404 for peerA on next request)
      const peerAccessRes = await request(app)
        .get(`/api/v1/teams/${teamId}/members`)
        .set('Authorization', `Bearer ${peerA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(peerAccessRes.status).toBe(404);
      expect(peerAccessRes.body.error.code).toBe('NOT_FOUND');

      // Finish cleanup cleanly via retry runner while shiftBId still belongs to peerA
      expect((await shardDb.shift.findUnique({ where: { id: shiftBId } }))?.assigneeUserId).toBe(
        peerA.userId,
      );
      vi.restoreAllMocks();
      const svcRecover = new MembersService();
      const recovery = await svcRecover.cleanupRemovedMemberWithRetry(
        { teamId, shardIndex },
        owner.userId,
        peerA.userId,
      );
      expect(recovery.unassignedShiftCount).toBe(1);
      expect((await shardDb.shift.findUnique({ where: { id: shiftBId } }))?.assigneeUserId).toBeNull();

      // Second HTTP DELETE for already-removed member returns 404 (matching never-member)
      const secondHttpDelete = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${peerA.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(secondHttpDelete.status).toBe(404);
      expect(secondHttpDelete.body.error.code).toBe('NOT_FOUND');
    });

    it('returns 500 INTERNAL with zero leaked internals on a shard transaction timeout, and returns 404 on repeat/unknown DELETE', async () => {
      const { teamId, owner, targetUser, outsider } = await createTeamFixture(0);

      // Unknown / never-member -> 404
      const ghostRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${outsider.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(ghostRes.status).toBe(404);
      expect(ghostRes.body.error.code).toBe('NOT_FOUND');

      // Simulate persistent shard timeout (e.g., Prisma P2028 transaction API timeout) on all 3 tries
      const timeoutErr = Object.assign(
        new Error('Transaction API error: Transaction already closed (prisma SELECT FOR UPDATE timeout)'),
        { code: 'P2028' },
      );
      const cleanupSpy = vi
        .spyOn(MembersRepository.prototype, 'cleanupRemovedMemberOnShard')
        .mockRejectedValue(timeoutErr);
      const logErrorSpy = vi.spyOn(logger, 'error');

      const errRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${targetUser.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(errRes.status).toBe(500);
      expect(errRes.body.error.code).toBe('INTERNAL');
      expect(PRD_SECTION_11_CODES.has(errRes.body.error.code)).toBe(true);
      expect(cleanupSpy).toHaveBeenCalledTimes(3);
      const serialized = JSON.stringify(errRes.body);
      expect(serialized).not.toMatch(/P2028|SELECT|prisma|closed/i);

      // Verify exhaustion log records teamId and userId only (no emails)
      const exhaustionLog = logErrorSpy.mock.calls.find(
        (c) => c[1] === 'Member removal shard cleanup failed after retries',
      );
      expect(exhaustionLog).toBeDefined();
      expect(exhaustionLog![0]).toEqual({ teamId, userId: targetUser.userId });
      expect(JSON.stringify(exhaustionLog![0])).not.toContain('@');

      // Repeat DELETE after removal -> still 404 NOT_FOUND and does not bump calver when nothing changed
      vi.restoreAllMocks();
      const verBeforeRepeat = (await getCacheVersion(buildCalendarVersionKey(teamId))) ?? '0';
      const repeatRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${targetUser.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(repeatRes.status).toBe(404);
      expect(repeatRes.body.error.code).toBe('NOT_FOUND');
      expect((await getCacheVersion(buildCalendarVersionKey(teamId))) ?? '0').toBe(verBeforeRepeat);
    });

    it('finishes shard cleanup on repeat DELETE after 3-try 500 failure, keeps 3rd DELETE at 404 with no new events or calver bump, blocks non-owner repeat cleanup, handles concurrent repeat DELETEs safely, and leaves never-member untouched', async () => {
      const { teamId, shardIndex, owner, manager, targetUser, peerA, outsider } =
        await createTeamFixture(0);
      const shardDb = getShardClient(shardIndex, 'read');

      // Future shift + pending swap tied to targetUser
      const shiftId = await createShiftApi(teamId, manager.token, {
        title: 'Recovery Window',
        ...offsetHoursWindow(24, 4),
        assigneeUserId: targetUser.userId,
      });
      const swapId = await createSwapApi(teamId, targetUser.token, shiftId, peerA.userId);
      const calVerStart = (await getCacheVersion(buildCalendarVersionKey(teamId))) ?? '0';

      // Never-member userId -> 404, 0 events written, 0 rows changed, calver untouched
      const neverMemberRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${outsider.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(neverMemberRes.status).toBe(404);
      expect(neverMemberRes.body.error.code).toBe('NOT_FOUND');
      expect((await shardDb.shift.findUnique({ where: { id: shiftId } }))?.assigneeUserId).toBe(
        targetUser.userId,
      );
      expect((await shardDb.swapRequest.findUnique({ where: { id: swapId } }))?.status).toBe('PENDING');
      expect((await getCacheVersion(buildCalendarVersionKey(teamId))) ?? '0').toBe(calVerStart);

      // Fail all 3 shard cleanup attempts on the first DELETE -> 500 INTERNAL, no leaked internals
      const cleanupFailSpy = vi
        .spyOn(MembersRepository.prototype, 'cleanupRemovedMemberOnShard')
        .mockRejectedValue(new Error('Simulated SQL transient error on primary shard'));

      const firstDeleteRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${targetUser.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(firstDeleteRes.status).toBe(500);
      expect(firstDeleteRes.body.error.code).toBe('INTERNAL');
      expect(JSON.stringify(firstDeleteRes.body)).not.toMatch(/SQL|shard|transient/i);
      expect(cleanupFailSpy).toHaveBeenCalledTimes(3);

      // Membership deleted, but shift and pending swap remain uncleaned
      expect(
        await db.membership.findUnique({
          where: { teamId_userId: { teamId, userId: targetUser.userId } },
        }),
      ).toBeNull();
      expect((await shardDb.shift.findUnique({ where: { id: shiftId } }))?.assigneeUserId).toBe(
        targetUser.userId,
      );
      expect((await shardDb.swapRequest.findUnique({ where: { id: swapId } }))?.status).toBe('PENDING');

      // Manager and Staff (peerA) repeating DELETE get 403 FORBIDDEN and trigger ZERO cleanup calls
      vi.restoreAllMocks();
      const nonOwnerCleanupSpy = vi.spyOn(
        MembersRepository.prototype,
        'cleanupRemovedMemberOnShard',
      );
      const mgrRepeat = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${targetUser.userId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(mgrRepeat.status).toBe(403);
      expect(mgrRepeat.body.error.code).toBe('FORBIDDEN');

      const staffRepeat = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${targetUser.userId}`)
        .set('Authorization', `Bearer ${peerA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(staffRepeat.status).toBe(403);
      expect(staffRepeat.body.error.code).toBe('FORBIDDEN');
      expect(nonOwnerCleanupSpy).not.toHaveBeenCalled();

      // Repeat DELETE by Owner returns 404, finishes cleanup, writes events once, and bumps calver
      vi.restoreAllMocks();
      const repeatDeleteRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${targetUser.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(repeatDeleteRes.status).toBe(404);
      expect(repeatDeleteRes.body.error.code).toBe('NOT_FOUND');

      expect((await shardDb.shift.findUnique({ where: { id: shiftId } }))?.assigneeUserId).toBeNull();
      expect((await shardDb.swapRequest.findUnique({ where: { id: swapId } }))?.status).toBe(
        'CANCELLED',
      );
      const calVerAfterRepeatCleanup = Number(
        (await getCacheVersion(buildCalendarVersionKey(teamId))) ?? '0',
      );
      expect(calVerAfterRepeatCleanup).toBeGreaterThan(Number(calVerStart));

      const eventsAfterSecond = await shardDb.activityEvent.findMany({
        where: { teamId, type: { in: [ACTIVITY_EVENT_TYPES.SHIFT_UPDATED, ACTIVITY_EVENT_TYPES.SWAP_CANCELLED] } },
      });
      expect(eventsAfterSecond).toHaveLength(2);

      // Third DELETE returns 404, writes no new events, and does not bump calver
      const thirdDeleteRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${targetUser.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(thirdDeleteRes.status).toBe(404);
      expect(thirdDeleteRes.body.error.code).toBe('NOT_FOUND');

      const eventsAfterThird = await shardDb.activityEvent.count({
        where: { teamId, type: { in: [ACTIVITY_EVENT_TYPES.SHIFT_UPDATED, ACTIVITY_EVENT_TYPES.SWAP_CANCELLED] } },
      });
      expect(eventsAfterThird).toBe(2);
      expect(
        Number((await getCacheVersion(buildCalendarVersionKey(teamId))) ?? '0'),
      ).toBe(calVerAfterRepeatCleanup);

      // Concurrent repeat DELETEs after another interrupted removal leave zero duplicate events
      const shift2Id = await createShiftApi(teamId, manager.token, {
        title: 'Concurrent Repeat Recovery',
        ...offsetHoursWindow(48, 4),
        assigneeUserId: peerA.userId,
      });
      const failSpy2 = vi
        .spyOn(MembersRepository.prototype, 'cleanupRemovedMemberOnShard')
        .mockRejectedValue(new Error('Simulated shard failure before repeat race'));
      await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${peerA.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .expect(500);
      expect(failSpy2).toHaveBeenCalledTimes(3);
      vi.restoreAllMocks();

      const [repeatRaceA, repeatRaceB] = await Promise.all([
        request(app)
          .delete(`/api/v1/teams/${teamId}/members/${peerA.userId}`)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp())),
        request(app)
          .delete(`/api/v1/teams/${teamId}/members/${peerA.userId}`)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp())),
      ]);
      expect(repeatRaceA.status).toBe(404);
      expect(repeatRaceB.status).toBe(404);
      expect((await shardDb.shift.findUnique({ where: { id: shift2Id } }))?.assigneeUserId).toBeNull();

      const shift2Events = await shardDb.activityEvent.findMany({
        where: { teamId, subjectId: shift2Id, type: ACTIVITY_EVENT_TYPES.SHIFT_UPDATED },
      });
      expect(shift2Events).toHaveLength(1);
    });
  });

  describe('3. Roster cache hit, invalidations, team isolation, non-member 404, and Redis down', () => {
    it('serves second call from Redis cache, misses after invite accept, role change, and removal, enforces team isolation, rejects non-members before cache reads, and falls back to DB when Redis is down', async () => {
      const teamA = await createTeamFixture(0);
      const teamB = await createTeamFixture(1);
      // Free 1 seat on teamA (from 5/5 Starter limit to 4/5) so inviting newJoiner succeeds with 201.
      await db.membership.delete({
        where: { teamId_userId: { teamId: teamA.teamId, userId: teamA.peerB.userId } },
      });
      const newJoiner = await createVerifiedUser('p23-joiner');
      vi.spyOn(defaultEmailQueue, 'add').mockImplementation(async (name: string, data: EmailJobData) => {
        queuedEmails.push({ name, data });
      });
      trackedRedisKeys.add(`ratelimit:ip:invite_create:${nextTestIp()}`);

      // Non-member receives 404 before any cache read
      const getSpyBefore = vi.spyOn(redis, 'get');
      const nonMemberRes = await request(app)
        .get(`/api/v1/teams/${teamA.teamId}/members`)
        .set('Authorization', `Bearer ${teamA.outsider.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(nonMemberRes.status).toBe(404);
      expect(nonMemberRes.body.error.code).toBe('NOT_FOUND');
      const rosterReadsForOutsider = getSpyBefore.mock.calls.filter(
        (call) =>
          typeof call[0] === 'string' &&
          (call[0].startsWith('rosterver:') || call[0].startsWith('roster:')),
      );
      expect(rosterReadsForOutsider).toHaveLength(0);
      getSpyBefore.mockRestore();

      // Team A first call misses -> populates roster:<teamA>:v0
      const resA1 = await request(app)
        .get(`/api/v1/teams/${teamA.teamId}/members`)
        .set('Authorization', `Bearer ${teamA.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(resA1.status).toBe(200);
      expect((resA1.body.data as unknown[]).length).toBe(4);
      const verA0 = (await getCacheVersion(buildRosterVersionKey(teamA.teamId))) ?? '0';
      const cachedA0 = await getCachedJson<unknown[]>(buildRosterCacheKey(teamA.teamId, verA0));
      expect(cachedA0).toHaveLength(4);

      // Team B first call misses -> populates roster:<teamB>:v0 cleanly isolated from Team A
      const resB1 = await request(app)
        .get(`/api/v1/teams/${teamB.teamId}/members`)
        .set('Authorization', `Bearer ${teamB.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(resB1.status).toBe(200);
      expect(
        (resB1.body.data as Array<{ userId: string }>).some((m) => m.userId === teamB.owner.userId),
      ).toBe(true);
      expect(
        (resB1.body.data as Array<{ userId: string }>).some((m) => m.userId === teamA.owner.userId),
      ).toBe(false);

      // Second call on Team A is a cache hit (sentinel cached value returned without hitting DB changes)
      await setCachedJson(
        buildRosterCacheKey(teamA.teamId, verA0),
        [{ ...resA1.body.data[0], sentinel: true }, ...resA1.body.data.slice(1)],
        300,
      );
      const resA2 = await request(app)
        .get(`/api/v1/teams/${teamA.teamId}/members`)
        .set('Authorization', `Bearer ${teamA.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(resA2.status).toBe(200);
      expect(resA2.body.data[0].sentinel).toBe(true);

      // Invalidation path 1: Invite accept bumps teamA rosterver (leaving teamB untouched)
      const invIp = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:invite_create:${invIp}`);
      trackedRedisKeys.add(`ratelimit:ip:invite_accept:${invIp}`);
      const inviteRes = await request(app)
        .post(`/api/v1/teams/${teamA.teamId}/invites`)
        .set('Authorization', `Bearer ${teamA.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(invIp))
        .send({ email: newJoiner.email, role: 'STAFF' });
      expect(inviteRes.status).toBe(201);
      const rawToken = queuedEmails[queuedEmails.length - 1].data.token;

      await request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${newJoiner.token}`)
        .set('X-Forwarded-For', forwardedHeader(invIp))
        .send({ token: rawToken })
        .expect(200);

      const verA1 = await getCacheVersion(buildRosterVersionKey(teamA.teamId));
      expect(Number(verA1)).toBeGreaterThan(Number(verA0));
      expect((await getCacheVersion(buildRosterVersionKey(teamB.teamId))) ?? '0').toBe('0');
      const resA3 = await request(app)
        .get(`/api/v1/teams/${teamA.teamId}/members`)
        .set('Authorization', `Bearer ${teamA.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(resA3.status).toBe(200);
      expect(resA3.body.data).toHaveLength(5);
      expect(
        (resA3.body.data as Array<{ userId: string }>).some((m) => m.userId === newJoiner.userId),
      ).toBe(true);

      // Invalidation path 2: Role change bumps teamA rosterver
      await request(app)
        .patch(`/api/v1/teams/${teamA.teamId}/members/${newJoiner.userId}`)
        .set('Authorization', `Bearer ${teamA.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ role: 'MANAGER' })
        .expect(200);

      const verA2 = await getCacheVersion(buildRosterVersionKey(teamA.teamId));
      expect(Number(verA2)).toBeGreaterThan(Number(verA1));
      const resA4 = await request(app)
        .get(`/api/v1/teams/${teamA.teamId}/members`)
        .set('Authorization', `Bearer ${teamA.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(resA4.status).toBe(200);
      const promoted = (resA4.body.data as Array<{ userId: string; role: string }>).find(
        (m) => m.userId === newJoiner.userId,
      );
      expect(promoted?.role).toBe('MANAGER');

      // Invalidation path 3: Member removal bumps teamA rosterver
      await request(app)
        .delete(`/api/v1/teams/${teamA.teamId}/members/${newJoiner.userId}`)
        .set('Authorization', `Bearer ${teamA.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .expect(200);

      const verA3 = await getCacheVersion(buildRosterVersionKey(teamA.teamId));
      expect(Number(verA3)).toBeGreaterThan(Number(verA2));
      const resA5 = await request(app)
        .get(`/api/v1/teams/${teamA.teamId}/members`)
        .set('Authorization', `Bearer ${teamA.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(resA5.status).toBe(200);
      expect(resA5.body.data).toHaveLength(4);
      expect(
        (resA5.body.data as Array<{ userId: string }>).some((m) => m.userId === newJoiner.userId),
      ).toBe(false);

      // Redis down fallback: getTeamMembers still succeeds from PostgreSQL
      const brokenRedis = {
        get: async () => {
          throw new Error('ECONNREFUSED');
        },
        set: async () => {
          throw new Error('ECONNREFUSED');
        },
      } as unknown as typeof redis;
      const fallbackRoster = await getTeamMembers(teamA.teamId, { redisClient: brokenRedis });
      expect(fallbackRoster).toHaveLength(4);

      // CACHE_ENABLED=false parity: reads directly from DB and returns identical roster shape
      const cacheDisabledRoster = await getTeamMembers(teamA.teamId, { enabled: false });
      expect(cacheDisabledRoster).toEqual(fallbackRoster);
    });
  });

  describe('4. Concurrency between member removal and swap approval, and permissions', () => {
    it('serializes concurrent DELETE /members/:userId and POST /swaps/:swapId/approve with no deadlock and no half-applied state across repeated runs', async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const { teamId, shardIndex, owner, manager, targetUser, peerA } =
          await createTeamFixture(attempt % 2 === 0 ? 0 : 1);
        const shardDb = getShardClient(shardIndex, 'read');

        // Even attempts remove targetUser as swap TARGET; odd attempts remove targetUser as swap REQUESTER.
        const removeAsTarget = attempt % 2 === 0;
        const shiftId = await createShiftApi(teamId, manager.token, {
          title: `Race Shift ${attempt}`,
          ...offsetHoursWindow(30 + attempt, 4),
          assigneeUserId: removeAsTarget ? peerA.userId : targetUser.userId,
        });
        const swapId = await createSwapApi(
          teamId,
          removeAsTarget ? peerA.token : targetUser.token,
          shiftId,
          removeAsTarget ? targetUser.userId : peerA.userId,
        );

        await request(app).post(`/api/v1/teams/${teamId}/swaps/${swapId}/accept`)
          .set('Authorization', `Bearer ${removeAsTarget ? targetUser.token : peerA.token}`).expect(200);
        const [removeRes, approveRes] = await Promise.all([
          request(app)
            .delete(`/api/v1/teams/${teamId}/members/${targetUser.userId}`)
            .set('Authorization', `Bearer ${owner.token}`)
            .set('X-Forwarded-For', forwardedHeader(nextTestIp())),
          request(app)
            .post(`/api/v1/teams/${teamId}/swaps/${swapId}/approve`)
            .set('Authorization', `Bearer ${manager.token}`)
            .set('X-Forwarded-For', forwardedHeader(nextTestIp())),
        ]);

        // Neither call may deadlock or 500
        expect(removeRes.status).toBe(200);
        expect([200, 400, 409]).toContain(approveRes.status);
        if (approveRes.status !== 200) {
          expect(PRD_SECTION_11_CODES.has(approveRes.body.error.code)).toBe(true);
        }

        // Membership must be gone
        const membership = await db.membership.findUnique({
          where: { teamId_userId: { teamId, userId: targetUser.userId } },
        });
        expect(membership).toBeNull();

        // Check no half-applied state on shift and swap
        const finalShift = await shardDb.shift.findUnique({ where: { id: shiftId } });
        const finalSwap = await shardDb.swapRequest.findUnique({ where: { id: swapId } });
        expect(finalShift).not.toBeNull();
        expect(finalSwap).not.toBeNull();

        if (approveRes.status === 200) {
          expect(finalSwap?.status).toBe('APPROVED');
          // If removed user was target, cleanup unassigned the future shift; if active peerA was target, peerA keeps it.
          expect(finalShift?.assigneeUserId).toBe(removeAsTarget ? null : peerA.userId);
        } else {
          expect(finalSwap?.status).toBe('CANCELLED');
          // Removed user must never hold a future shift
          expect(finalShift?.assigneeUserId).toBe(removeAsTarget ? peerA.userId : null);
        }
      }
    });

    it('enforces Owner-only permissions (Manager and Staff get 403, Owner self-removal gets 403, non-member gets 404) with PRD section 11 error codes only', async () => {
      const { teamId, owner, manager, targetUser, outsider } = await createTeamFixture(0);

      const mgrRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${targetUser.userId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(mgrRes.status).toBe(403);
      expect(mgrRes.body.error.code).toBe('FORBIDDEN');

      const staffRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${targetUser.userId}`)
        .set('Authorization', `Bearer ${targetUser.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(staffRes.status).toBe(403);
      expect(staffRes.body.error.code).toBe('FORBIDDEN');

      const ownerSelfRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${owner.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(ownerSelfRes.status).toBe(403);
      expect(ownerSelfRes.body.error.code).toBe('FORBIDDEN');

      const nonMemberRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${targetUser.userId}`)
        .set('Authorization', `Bearer ${outsider.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(nonMemberRes.status).toBe(404);
      expect(nonMemberRes.body.error.code).toBe('NOT_FOUND');

      for (const r of [mgrRes, staffRes, ownerSelfRes, nonMemberRes]) {
        expect(PRD_SECTION_11_CODES.has(r.body.error.code)).toBe(true);
      }
    });
  });
});
