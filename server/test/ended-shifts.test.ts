import { describe, it, expect, beforeAll, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { nanoid } from 'nanoid';
import { app } from '../src/app.js';
import { config, DEV_JWT_ACCESS_SECRET_PLACEHOLDER } from '../src/config/env.js';
import { systemClock } from '../src/lib/clock.js';
import { getGlobal, getShardClient } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { assignShardIndex } from '../src/lib/shard-routing.js';
import { signAccessToken } from '../src/lib/tokens.js';
import { SHIFT_ENDED_MESSAGE } from '../src/modules/shifts/shifts.constants.js';
import { ShiftsRepository } from '../src/modules/shifts/shifts.repository.js';
import { TEAM_INITIAL_STATUS } from '../src/modules/teams/teams.constants.js';
import type { Role } from '../src/generated/global/index.js';

describe('Ended shifts read-only enforcement (Decision 0061)', () => {
  const db = getGlobal('write');
  const redis = getRedis();
  const secret = config.JWT_ACCESS_SECRET || DEV_JWT_ACCESS_SECRET_PLACEHOLDER;

  const createdUserIds: string[] = [];
  const createdTeamIds: Array<{ id: string; shardIndex: number }> = [];
  const trackedRedisKeys = new Set<string>();
  let ipCounter = 180;

  function nextTestIp(): string {
    ipCounter += 1;
    const third = Math.floor(ipCounter / 200) + 195;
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
    const owner = await createVerifiedUser('es-owner');
    const manager = await createVerifiedUser('es-mgr');
    const staffA = await createVerifiedUser('es-staff-a');
    const staffB = await createVerifiedUser('es-staff-b');

    let teamId = `team_${nanoid(12)}`;
    while (assignShardIndex(teamId, 2) !== preferredShard) {
      teamId = `team_${nanoid(12)}`;
    }

    await db.team.create({
      data: {
        id: teamId,
        name: `Ended Shifts S${preferredShard}`,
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

  async function createShiftViaApi(params: {
    teamId: string;
    token: string;
    title: string;
    startsAt: string;
    endsAt: string;
    assigneeUserId: string | null;
  }) {
    const res = await request(app)
      .post(`/api/v1/teams/${params.teamId}/shifts`)
      .set('Authorization', `Bearer ${params.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({
        title: params.title,
        startsAt: params.startsAt,
        endsAt: params.endsAt,
        assigneeUserId: params.assigneeUserId,
      });
    expect(res.status).toBe(201);
    return res.body.data as { id: string; startsAt: string; endsAt: string };
  }

  beforeAll(async () => {
    if (redis.status === 'wait') {
      await redis.connect();
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    for (const team of createdTeamIds) {
      const shardDb = getShardClient(team.shardIndex, 'write');
      await shardDb.activityEvent.deleteMany({ where: { teamId: team.id } });
      await shardDb.coverOffer.deleteMany({ where: { teamId: team.id } });
      await shardDb.swapRequest.deleteMany({ where: { teamId: team.id } });
      await shardDb.shift.deleteMany({ where: { teamId: team.id } });
    }
    if (createdTeamIds.length > 0) {
      await db.team.deleteMany({
        where: { id: { in: createdTeamIds.map((t) => t.id) } },
      });
    }
    if (createdUserIds.length > 0) {
      await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    for (const key of trackedRedisKeys) {
      await redis.del(key);
    }
  });

  it('blocks shift PATCH, shift DELETE, swap accept, and swap approve once ended (400 VALIDATION_ERROR) and allows them while in progress', async () => {
    const { teamId, shardIndex, owner, manager, staffA, staffB } = await createTeamFixture(0);
    const shardDb = getShardClient(shardIndex, 'read');
    const clockSpy = vi.spyOn(systemClock, 'now');

    const startsAt = '2030-05-10T09:00:00.000Z';
    const endsAt = '2030-05-10T17:00:00.000Z';
    const beforeStart = new Date('2030-05-10T07:00:00.000Z');
    const inProgress = new Date('2030-05-10T12:00:00.000Z');

    clockSpy.mockReturnValue(beforeStart);

    // Shifts & swaps created before start
    const endedEditShift = await createShiftViaApi({
      teamId,
      token: owner.token,
      title: 'Ended Edit',
      startsAt,
      endsAt,
      assigneeUserId: staffA.userId,
    });
    const endedDeleteShift = await createShiftViaApi({
      teamId,
      token: owner.token,
      title: 'Ended Delete',
      startsAt: '2030-05-11T09:00:00.000Z',
      endsAt: '2030-05-11T17:00:00.000Z',
      assigneeUserId: staffA.userId,
    });
    const endedAcceptShift = await createShiftViaApi({
      teamId,
      token: owner.token,
      title: 'Ended Swap Accept',
      startsAt: '2030-05-12T09:00:00.000Z',
      endsAt: '2030-05-12T17:00:00.000Z',
      assigneeUserId: staffA.userId,
    });
    const endedApproveShift = await createShiftViaApi({
      teamId,
      token: owner.token,
      title: 'Ended Swap Approve',
      startsAt: '2030-05-13T09:00:00.000Z',
      endsAt: '2030-05-13T17:00:00.000Z',
      assigneeUserId: staffA.userId,
    });

    const swapForAcceptEnded = await request(app)
      .post(`/api/v1/teams/${teamId}/swaps`)
      .set('Authorization', `Bearer ${staffA.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ shiftId: endedAcceptShift.id, targetUserId: staffB.userId })
      .expect(201);

    const swapForApproveEnded = await request(app)
      .post(`/api/v1/teams/${teamId}/swaps`)
      .set('Authorization', `Bearer ${staffA.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ shiftId: endedApproveShift.id, targetUserId: staffB.userId })
      .expect(201);
    await request(app)
      .post(`/api/v1/teams/${teamId}/swaps/${swapForApproveEnded.body.data.id}/accept`)
      .set('Authorization', `Bearer ${staffB.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({})
      .expect(200);

    // 1. In-progress shifts & swaps (startsAt <= now < endsAt) SUCCEED
    clockSpy.mockReturnValue(inProgress);
    const inProgEdit = await request(app)
      .patch(`/api/v1/teams/${teamId}/shifts/${endedEditShift.id}`)
      .set('Authorization', `Bearer ${manager.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ title: 'Edited In Progress' });
    expect(inProgEdit.status).toBe(200);

    const inProgDelShift = await createShiftViaApi({
      teamId,
      token: owner.token,
      title: 'In Progress Del',
      startsAt,
      endsAt,
      assigneeUserId: null,
    });
    const inProgDel = await request(app)
      .delete(`/api/v1/teams/${teamId}/shifts/${inProgDelShift.id}`)
      .set('Authorization', `Bearer ${manager.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(inProgDel.status).toBe(200);

    clockSpy.mockReturnValue(new Date('2030-05-14T07:00:00.000Z'));
    const inProgSwapShift = await createShiftViaApi({
      teamId,
      token: owner.token,
      title: 'In Progress Swap',
      startsAt: '2030-05-14T09:00:00.000Z',
      endsAt: '2030-05-14T17:00:00.000Z',
      assigneeUserId: staffA.userId,
    });
    const inProgSwap = await request(app)
      .post(`/api/v1/teams/${teamId}/swaps`)
      .set('Authorization', `Bearer ${staffA.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ shiftId: inProgSwapShift.id, targetUserId: staffB.userId })
      .expect(201);

    clockSpy.mockReturnValue(new Date('2030-05-14T12:00:00.000Z'));
    const inProgAccept = await request(app)
      .post(`/api/v1/teams/${teamId}/swaps/${inProgSwap.body.data.id}/accept`)
      .set('Authorization', `Bearer ${staffB.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({});
    expect(inProgAccept.status).toBe(200);

    const inProgApprove = await request(app)
      .post(`/api/v1/teams/${teamId}/swaps/${inProgSwap.body.data.id}/approve`)
      .set('Authorization', `Bearer ${manager.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({});
    expect(inProgApprove.status).toBe(200);
    expect(inProgApprove.body.data.status).toBe('APPROVED');

    // 2. After endsAt (now > endsAt): all four blocked actions return 400 VALIDATION_ERROR "This shift has ended."
    clockSpy.mockReturnValue(new Date('2030-05-15T00:00:00.000Z'));

    // Edit any field (title, note, time, assignee)
    for (const patchBody of [
      { title: 'Blocked Title' },
      { note: 'Blocked Note' },
      { endsAt: '2030-05-10T18:00:00.000Z' },
      { assigneeUserId: staffB.userId },
    ]) {
      const res = await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${endedEditShift.id}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send(patchBody);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.message).toBe(SHIFT_ENDED_MESSAGE);
    }

    const delEnded = await request(app)
      .delete(`/api/v1/teams/${teamId}/shifts/${endedDeleteShift.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(delEnded.status).toBe(400);
    expect(delEnded.body.error.code).toBe('VALIDATION_ERROR');
    expect(delEnded.body.error.message).toBe(SHIFT_ENDED_MESSAGE);
    expect(await shardDb.shift.findUnique({ where: { id: endedDeleteShift.id } })).not.toBeNull();

    const acceptEnded = await request(app)
      .post(`/api/v1/teams/${teamId}/swaps/${swapForAcceptEnded.body.data.id}/accept`)
      .set('Authorization', `Bearer ${staffB.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({});
    expect(acceptEnded.status).toBe(400);
    expect(acceptEnded.body.error.code).toBe('VALIDATION_ERROR');
    expect(acceptEnded.body.error.message).toBe(SHIFT_ENDED_MESSAGE);
    const acceptRow = await shardDb.swapRequest.findUnique({
      where: { id: swapForAcceptEnded.body.data.id },
    });
    expect(acceptRow?.targetAcceptedAt).toBeNull();

    const approveEnded = await request(app)
      .post(`/api/v1/teams/${teamId}/swaps/${swapForApproveEnded.body.data.id}/approve`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({});
    expect(approveEnded.status).toBe(400);
    expect(approveEnded.body.error.code).toBe('VALIDATION_ERROR');
    expect(approveEnded.body.error.message).toBe(SHIFT_ENDED_MESSAGE);
    const approveRow = await shardDb.swapRequest.findUnique({
      where: { id: swapForApproveEnded.body.data.id },
    });
    expect(approveRow?.status).toBe('PENDING');
  });

  it('enforces exact endsAt === now boundary (ended) vs endsAt - 1s (not ended)', async () => {
    const { teamId, owner, manager, staffA, staffB } = await createTeamFixture(1);
    const clockSpy = vi.spyOn(systemClock, 'now');

    const endsAtIso = '2030-06-01T17:00:00.000Z';
    const endsAtMs = Date.parse(endsAtIso);
    const oneSecBefore = new Date(endsAtMs - 1000);
    const exactEnd = new Date(endsAtMs);

    clockSpy.mockReturnValue(new Date('2030-06-01T08:00:00.000Z'));
    const shiftA = await createShiftViaApi({
      teamId,
      token: owner.token,
      title: 'Boundary A',
      startsAt: '2030-06-01T09:00:00.000Z',
      endsAt: endsAtIso,
      assigneeUserId: staffA.userId,
    });
    const shiftB = await createShiftViaApi({
      teamId,
      token: owner.token,
      title: 'Boundary B',
      startsAt: '2030-06-01T10:00:00.000Z',
      endsAt: endsAtIso,
      assigneeUserId: null,
    });
    const shiftSwapBoundary = await createShiftViaApi({
      teamId,
      token: owner.token,
      title: 'Boundary Swap',
      startsAt: '2030-06-01T10:00:00.000Z',
      endsAt: endsAtIso,
      assigneeUserId: staffB.userId,
    });
    const swap = await request(app)
      .post(`/api/v1/teams/${teamId}/swaps`)
      .set('Authorization', `Bearer ${staffB.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ shiftId: shiftSwapBoundary.id, targetUserId: manager.userId })
      .expect(201);

    // Unused shiftB just remove time mismatch
    expect(shiftB.id).toBeDefined();

    // 1 second before endsAt -> allowed
    clockSpy.mockReturnValue(oneSecBefore);
    await request(app)
      .patch(`/api/v1/teams/${teamId}/shifts/${shiftA.id}`)
      .set('Authorization', `Bearer ${manager.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ title: '1s Before End' })
      .expect(200);

    await request(app)
      .post(`/api/v1/teams/${teamId}/swaps/${swap.body.data.id}/accept`)
      .set('Authorization', `Bearer ${manager.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({})
      .expect(200);

    // Exactly at endsAt -> blocked with 400 "This shift has ended."
    clockSpy.mockReturnValue(exactEnd);
    for (const reqPromise of [
      request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${shiftA.id}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ title: 'At Exact End' }),
      request(app)
        .delete(`/api/v1/teams/${teamId}/shifts/${shiftA.id}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp())),
      request(app)
        .post(`/api/v1/teams/${teamId}/swaps/${swap.body.data.id}/approve`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({}),
    ]) {
      const res = await reqPromise;
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.message).toBe(SHIFT_ENDED_MESSAGE);
    }

    // Create fresh swap for exact-end accept boundary check (owner -> manager avoids overlap with staffA/staffB shifts)
    clockSpy.mockReturnValue(new Date('2030-06-01T08:00:00.000Z'));
    const shiftSwapBoundary2 = await createShiftViaApi({
      teamId,
      token: owner.token,
      title: 'Boundary Accept Exact',
      startsAt: '2030-06-01T11:00:00.000Z',
      endsAt: endsAtIso,
      assigneeUserId: owner.userId,
    });
    const swap2 = await request(app)
      .post(`/api/v1/teams/${teamId}/swaps`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ shiftId: shiftSwapBoundary2.id, targetUserId: manager.userId })
      .expect(201);

    clockSpy.mockReturnValue(exactEnd);
    const acceptExactEnd = await request(app)
      .post(`/api/v1/teams/${teamId}/swaps/${swap2.body.data.id}/accept`)
      .set('Authorization', `Bearer ${manager.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({});
    expect(acceptExactEnd.status).toBe(400);
    expect(acceptExactEnd.body.error.message).toBe(SHIFT_ENDED_MESSAGE);
  });

  it('keeps swap decline, swap reject, swap cancel, and member removal cleanup working on ended shifts while preserving 404/403 precedence', async () => {
    const teamA = await createTeamFixture(0);
    const teamB = await createTeamFixture(1);
    const shardDbA = getShardClient(teamA.shardIndex, 'write');
    const clockSpy = vi.spyOn(systemClock, 'now');

    clockSpy.mockReturnValue(new Date('2030-07-01T08:00:00.000Z'));
    const sh1 = await createShiftViaApi({
      teamId: teamA.teamId,
      token: teamA.owner.token,
      title: 'Decline Ended Swap',
      startsAt: '2030-07-01T09:00:00.000Z',
      endsAt: '2030-07-01T17:00:00.000Z',
      assigneeUserId: teamA.staffA.userId,
    });
    const sh2 = await createShiftViaApi({
      teamId: teamA.teamId,
      token: teamA.owner.token,
      title: 'Reject Ended Swap',
      startsAt: '2030-07-02T09:00:00.000Z',
      endsAt: '2030-07-02T17:00:00.000Z',
      assigneeUserId: teamA.staffB.userId,
    });
    const sh3 = await createShiftViaApi({
      teamId: teamA.teamId,
      token: teamA.owner.token,
      title: 'Cancel Ended Swap',
      startsAt: '2030-07-03T09:00:00.000Z',
      endsAt: '2030-07-03T17:00:00.000Z',
      assigneeUserId: teamA.owner.userId,
    });
    const shRemoval = await createShiftViaApi({
      teamId: teamA.teamId,
      token: teamA.owner.token,
      title: 'Removal Ended Swap + Cover',
      startsAt: '2030-07-04T09:00:00.000Z',
      endsAt: '2030-07-04T17:00:00.000Z',
      assigneeUserId: teamA.manager.userId,
    });

    const swDecline = await request(app)
      .post(`/api/v1/teams/${teamA.teamId}/swaps`)
      .set('Authorization', `Bearer ${teamA.staffA.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ shiftId: sh1.id, targetUserId: teamA.staffB.userId })
      .expect(201);
    const swReject = await request(app)
      .post(`/api/v1/teams/${teamA.teamId}/swaps`)
      .set('Authorization', `Bearer ${teamA.staffB.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ shiftId: sh2.id, targetUserId: teamA.staffA.userId })
      .expect(201);
    const swCancel = await request(app)
      .post(`/api/v1/teams/${teamA.teamId}/swaps`)
      .set('Authorization', `Bearer ${teamA.owner.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ shiftId: sh3.id, targetUserId: teamA.manager.userId })
      .expect(201);

    // Put shRemoval out for cover + offer, and create pending swap on sh3 vs cover on shRemoval
    await request(app)
      .post(`/api/v1/teams/${teamA.teamId}/shifts/${shRemoval.id}/cover`)
      .set('Authorization', `Bearer ${teamA.manager.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({})
      .expect(200);
    const offerRemoval = await request(app)
      .post(`/api/v1/teams/${teamA.teamId}/shifts/${shRemoval.id}/cover-offers`)
      .set('Authorization', `Bearer ${teamA.staffA.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({})
      .expect(201);

    // Move clock past endsAt (2030-07-05)
    clockSpy.mockReturnValue(new Date('2030-07-05T00:00:00.000Z'));

    // Permission / isolation checks run before ended check (403 & 404 preserved)
    await request(app)
      .patch(`/api/v1/teams/${teamA.teamId}/shifts/${sh1.id}`)
      .set('Authorization', `Bearer ${teamA.staffA.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ title: 'Staff Denied' })
      .expect(403);
    await request(app)
      .delete(`/api/v1/teams/${teamA.teamId}/shifts/${sh1.id}`)
      .set('Authorization', `Bearer ${teamA.staffA.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .expect(403);
    await request(app)
      .post(`/api/v1/teams/${teamA.teamId}/swaps/${swDecline.body.data.id}/accept`)
      .set('Authorization', `Bearer ${teamA.staffA.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({})
      .expect(403);
    await request(app)
      .post(`/api/v1/teams/${teamA.teamId}/swaps/${swReject.body.data.id}/approve`)
      .set('Authorization', `Bearer ${teamA.staffA.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({})
      .expect(403);
    await request(app)
      .patch(`/api/v1/teams/${teamB.teamId}/shifts/${sh1.id}`)
      .set('Authorization', `Bearer ${teamB.owner.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ title: 'Wrong Team' })
      .expect(404);
    await request(app)
      .post(`/api/v1/teams/${teamB.teamId}/swaps/${swDecline.body.data.id}/accept`)
      .set('Authorization', `Bearer ${teamB.owner.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({})
      .expect(404);

    // Swap decline, reject, cancel succeed on ended shifts
    const declineRes = await request(app)
      .post(`/api/v1/teams/${teamA.teamId}/swaps/${swDecline.body.data.id}/decline`)
      .set('Authorization', `Bearer ${teamA.staffB.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({});
    expect(declineRes.status).toBe(200);
    expect(declineRes.body.data.status).toBe('REJECTED');

    const rejectRes = await request(app)
      .post(`/api/v1/teams/${teamA.teamId}/swaps/${swReject.body.data.id}/reject`)
      .set('Authorization', `Bearer ${teamA.manager.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({});
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.status).toBe('REJECTED');

    const cancelRes = await request(app)
      .post(`/api/v1/teams/${teamA.teamId}/swaps/${swCancel.body.data.id}/cancel`)
      .set('Authorization', `Bearer ${teamA.owner.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({});
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe('CANCELLED');

    // Re-add a pending swap targeting staffA on sh1 (now ended via direct DB seed) to test removal cleanup on ended shift
    const removalSwap = await shardDbA.swapRequest.create({
      data: {
        id: `swp_${nanoid(12)}`,
        teamId: teamA.teamId,
        shiftId: sh1.id,
        requesterId: teamA.owner.userId,
        targetUserId: teamA.staffA.userId,
        status: 'PENDING',
      },
    });

    await request(app)
      .delete(`/api/v1/teams/${teamA.teamId}/members/${teamA.staffA.userId}`)
      .set('Authorization', `Bearer ${teamA.owner.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .expect(200);

    const swapAfterRemoval = await shardDbA.swapRequest.findUnique({ where: { id: removalSwap.id } });
    expect(swapAfterRemoval?.status).toBe('CANCELLED');
    const offerAfterRemoval = await shardDbA.coverOffer.findUnique({
      where: { id: offerRemoval.body.data.id },
    });
    expect(offerAfterRemoval?.status).toBe('CANCELLED');

    // Also remove manager whose ended shift still had coverRequestedAt set -> coverRequestedAt cleared
    await request(app)
      .delete(`/api/v1/teams/${teamA.teamId}/members/${teamA.manager.userId}`)
      .set('Authorization', `Bearer ${teamA.owner.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .expect(200);
    const removalShiftAfter = await shardDbA.shift.findUnique({ where: { id: shRemoval.id } });
    expect(removalShiftAfter?.coverRequestedAt).toBeNull();
    expect(removalShiftAfter?.assigneeUserId).toBe(teamA.manager.userId);
  });

  it('evaluates hasShiftEnded inside the transaction using the locked shift row after lockShiftForUpdate', async () => {
    const { teamId, owner, manager, staffA, staffB } = await createTeamFixture(0);
    const clockSpy = vi.spyOn(systemClock, 'now');

    const nowTime = new Date('2030-08-01T10:00:00.000Z');
    clockSpy.mockReturnValue(nowTime);

    const shift = await createShiftViaApi({
      teamId,
      token: owner.token,
      title: 'Lock Row Shift',
      startsAt: '2030-08-01T12:00:00.000Z',
      endsAt: '2030-08-01T18:00:00.000Z',
      assigneeUserId: staffA.userId,
    });

    const swapUnaccepted = await request(app)
      .post(`/api/v1/teams/${teamId}/swaps`)
      .set('Authorization', `Bearer ${staffA.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ shiftId: shift.id, targetUserId: staffB.userId })
      .expect(201);

    // Override locked row returned by lockShiftForUpdate so ONLY locked row has past endsAt
    // (pre-lock findShiftById still reads endsAt = 18:00 > 10:00!)
    const origLock = ShiftsRepository.prototype.lockShiftForUpdate;
    const lockSpy = vi.spyOn(ShiftsRepository.prototype, 'lockShiftForUpdate').mockImplementation(
      async function (this: ShiftsRepository, tx, tId, sId) {
        const locked = await origLock.call(this, tx, tId, sId);
        if (!locked) return null;
        return { ...locked, endsAt: new Date('2030-08-01T09:59:59.000Z') };
      },
    );

    const patchRes = await request(app)
      .patch(`/api/v1/teams/${teamId}/shifts/${shift.id}`)
      .set('Authorization', `Bearer ${manager.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ title: 'Locked Ended Edit' });
    expect(patchRes.status).toBe(400);
    expect(patchRes.body.error.message).toBe(SHIFT_ENDED_MESSAGE);

    const deleteRes = await request(app)
      .delete(`/api/v1/teams/${teamId}/shifts/${shift.id}`)
      .set('Authorization', `Bearer ${manager.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(deleteRes.status).toBe(400);
    expect(deleteRes.body.error.message).toBe(SHIFT_ENDED_MESSAGE);

    const acceptRes = await request(app)
      .post(`/api/v1/teams/${teamId}/swaps/${swapUnaccepted.body.data.id}/accept`)
      .set('Authorization', `Bearer ${staffB.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({});
    expect(acceptRes.status).toBe(400);
    expect(acceptRes.body.error.message).toBe(SHIFT_ENDED_MESSAGE);

    const approveRes = await request(app)
      .post(`/api/v1/teams/${teamId}/swaps/${swapUnaccepted.body.data.id}/approve`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({});
    expect(approveRes.status).toBe(400);
    expect(approveRes.body.error.message).toBe(SHIFT_ENDED_MESSAGE);

    expect(lockSpy).toHaveBeenCalledTimes(4);
  });
});
