import { describe, it, expect, beforeAll, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { nanoid } from 'nanoid';
import { app } from '../src/app.js';
import { config, DEV_JWT_ACCESS_SECRET_PLACEHOLDER } from '../src/config/env.js';
import { buildCalendarCacheKey, buildCalendarVersionKey, buildRosterVersionKey } from '../src/lib/cache.js';
import { getGlobal, getShardClient } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { assignShardIndex } from '../src/lib/shard-routing.js';
import { signAccessToken } from '../src/lib/tokens.js';
import { ACTIVITY_EVENT_TYPES } from '../src/modules/activity/activity.types.js';
import { MAX_COVER_OFFERS_LIST_LIMIT } from '../src/modules/cover/cover.constants.js';
import { CoverRepository } from '../src/modules/cover/cover.repository.js';
import { MembersService } from '../src/modules/members/members.service.js';
import { MembersRepository } from '../src/modules/members/members.repository.js';
import { ShiftsRepository } from '../src/modules/shifts/shifts.repository.js';
import { TEAM_INITIAL_STATUS } from '../src/modules/teams/teams.constants.js';
import type { Role } from '../src/generated/global/index.js';

describe('Shift Cover Part A: Migration, Permissions, Rules, Concurrency, Cleanup & Activity', () => {
  const db = getGlobal('write');
  const redis = getRedis();
  const secret = config.JWT_ACCESS_SECRET || DEV_JWT_ACCESS_SECRET_PLACEHOLDER;

  const createdUserIds: string[] = [];
  const createdTeamIds: Array<{ id: string; shardIndex: number }> = [];
  const trackedRedisKeys = new Set<string>();
  let ipCounter = 120;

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

  function futureWindow(offsetHours: number, durationHours = 4): { startsAt: string; endsAt: string } {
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
    return { userId, sessionId, email, token };
  }

  async function createTeamFixture(preferredShard: 0 | 1 = 0) {
    const owner = await createVerifiedUser('cov-owner');
    const manager = await createVerifiedUser('cov-mgr');
    const manager2 = await createVerifiedUser('cov-mgr2');
    const staffA = await createVerifiedUser('cov-staff-a');
    const staffB = await createVerifiedUser('cov-staff-b');
    const staffC = await createVerifiedUser('cov-staff-c');

    let teamId = `team_${nanoid(12)}`;
    while (assignShardIndex(teamId, 2) !== preferredShard) {
      teamId = `team_${nanoid(12)}`;
    }

    await db.team.create({
      data: {
        id: teamId,
        name: `Cover Bistro S${preferredShard}`,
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

  async function createShiftApi(
    teamId: string,
    token: string,
    body: { title: string; startsAt: string; endsAt: string; assigneeUserId?: string | null; note?: string | null },
  ) {
    const res = await request(app)
      .post(`/api/v1/teams/${teamId}/shifts`)
      .set('Authorization', `Bearer ${token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send(body);
    expect(res.status).toBe(201);
    return res.body.data as {
      id: string;
      teamId: string;
      title: string;
      startsAt: string;
      endsAt: string;
      assigneeUserId: string | null;
      needsCover: boolean;
      pendingCoverOffer: { id: string; offererUserId: string; offererEmail: string; status: string } | null;
    };
  }

  beforeAll(async () => {
    if (redis.status === 'wait') {
      await redis.connect();
    }
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (trackedRedisKeys.size > 0) {
      await redis.del(...Array.from(trackedRedisKeys));
      trackedRedisKeys.clear();
    }
  });

  afterAll(async () => {
    for (const team of createdTeamIds) {
      const shardDb = getShardClient(team.shardIndex, 'write');
      await shardDb.coverOffer.deleteMany({ where: { teamId: team.id } });
      await shardDb.swapRequest.deleteMany({ where: { teamId: team.id } });
      await shardDb.activityEvent.deleteMany({ where: { teamId: team.id } });
      await shardDb.shift.deleteMany({ where: { teamId: team.id } });
      await redis.del(buildCalendarVersionKey(team.id), buildRosterVersionKey(team.id));
    }

    if (createdTeamIds.length > 0) {
      await db.team.deleteMany({ where: { id: { in: createdTeamIds.map((t) => t.id) } } });
    }
    if (createdUserIds.length > 0) {
      await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  describe('1. Shard migration schema & partial unique index on both shards', () => {
    it('applied 20261216000000_shift_cover with cover_requested_at, cover_offers, and pending partial unique index on shard 0 and shard 1', async () => {
      for (const shardIdx of [0, 1] as const) {
        const shardDb = getShardClient(shardIdx, 'read');
        const cols = await shardDb.$queryRaw<Array<{ column_name: string }>>`
          SELECT column_name
          FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'shifts' AND column_name = 'cover_requested_at'
        `;
        expect(cols).toHaveLength(1);

        const indexes = await shardDb.$queryRaw<Array<{ indexname: string; indexdef: string }>>`
          SELECT indexname, indexdef
          FROM pg_indexes
          WHERE schemaname = 'public' AND tablename = 'cover_offers'
        `;
        const pendingKey = indexes.find((i) => i.indexname === 'cover_offers_shift_id_pending_key');
        expect(pendingKey).toBeDefined();
        expect(pendingKey?.indexdef).toContain("WHERE (status = 'PENDING'");
        expect(indexes.some((i) => i.indexname === 'cover_offers_team_id_status_created_at_idx')).toBe(true);
      }
    });
  });

  describe('2. Authorization matrix across all cover endpoints (including outsider and removed member 404)', () => {
    it('enforces assignee, other staff, manager, owner, outsider, and removed-member permissions on every endpoint', async () => {
      const { teamId, owner, manager, staffA, staffB, staffC } = await createTeamFixture(0);
      const otherOwner = await createVerifiedUser('cov-other-owner');
      const otherTeamId = `team_${nanoid(12)}`;
      const otherShardIndex = assignShardIndex(otherTeamId, 2);
      await db.team.create({
        data: {
          id: otherTeamId,
          name: 'Other Team',
          timeZone: 'Europe/London',
          ownerId: otherOwner.userId,
          status: TEAM_INITIAL_STATUS,
          shardIndex: otherShardIndex,
        },
      });
      await db.membership.create({
        data: {
          id: `mem_${nanoid(12)}`,
          teamId: otherTeamId,
          userId: otherOwner.userId,
          role: 'OWNER' as Role,
        },
      });
      createdTeamIds.push({ id: otherTeamId, shardIndex: otherShardIndex });
      const otherTeam = { owner: otherOwner };
      const outsider = await createVerifiedUser('cov-outsider');

      // Remove staffC via real API so we verify removed-member 404 across all endpoints
      const removeRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${staffC.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(removeRes.status).toBe(200);

      const shift = await createShiftApi(teamId, manager.token, {
        title: 'Dinner Service',
        ...futureWindow(2, 4),
        assigneeUserId: staffA.userId,
      });

      // --- POST /shifts/:shiftId/cover (assignee only) ---
      for (const unauthorized of [staffB, manager, owner]) {
        const res = await request(app)
          .post(`/api/v1/teams/${teamId}/shifts/${shift.id}/cover`)
          .set('Authorization', `Bearer ${unauthorized.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({});
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('FORBIDDEN');
      }
      for (const nonMember of [outsider, staffC, otherTeam.owner]) {
        const res = await request(app)
          .post(`/api/v1/teams/${teamId}/shifts/${shift.id}/cover`)
          .set('Authorization', `Bearer ${nonMember.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({});
        expect(res.status).toBe(404);
      }
      const reqCoverRes = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift.id}/cover`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(reqCoverRes.status).toBe(200);
      expect(reqCoverRes.body.data.needsCover).toBe(true);

      // --- DELETE /shifts/:shiftId/cover permission check before cancelling ---
      for (const unauthorized of [staffB, manager, owner]) {
        const res = await request(app)
          .delete(`/api/v1/teams/${teamId}/shifts/${shift.id}/cover`)
          .set('Authorization', `Bearer ${unauthorized.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
        expect(res.status).toBe(403);
      }
      for (const nonMember of [outsider, staffC, otherTeam.owner]) {
        const res = await request(app)
          .delete(`/api/v1/teams/${teamId}/shifts/${shift.id}/cover`)
          .set('Authorization', `Bearer ${nonMember.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
        expect(res.status).toBe(404);
      }

      // --- POST /shifts/:shiftId/cover-offers ---
      const ownOffer = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(ownOffer.status).toBe(403);

      for (const nonMember of [outsider, staffC, otherTeam.owner]) {
        const res = await request(app)
          .post(`/api/v1/teams/${teamId}/shifts/${shift.id}/cover-offers`)
          .set('Authorization', `Bearer ${nonMember.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({});
        expect(res.status).toBe(404);
      }

      const offerRes = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(offerRes.status).toBe(201);
      const offerId = offerRes.body.data.id as string;

      // --- GET /cover-offers visibility + cross-team 404 ---
      for (const nonMember of [outsider, staffC, otherTeam.owner]) {
        const res = await request(app)
          .get(`/api/v1/teams/${teamId}/cover-offers`)
          .set('Authorization', `Bearer ${nonMember.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
        expect(res.status).toBe(404);
      }
      const staffAOfferList = await request(app)
        .get(`/api/v1/teams/${teamId}/cover-offers`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(staffAOfferList.status).toBe(200);
      expect(staffAOfferList.body.data).toHaveLength(0);

      const staffBOfferList = await request(app)
        .get(`/api/v1/teams/${teamId}/cover-offers`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(staffBOfferList.status).toBe(200);
      expect(staffBOfferList.body.data).toHaveLength(1);

      const mgrOfferList = await request(app)
        .get(`/api/v1/teams/${teamId}/cover-offers`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(mgrOfferList.status).toBe(200);
      expect(mgrOfferList.body.data).toHaveLength(1);

      // --- POST /cover-offers/:offerId/withdraw (offerer only) ---
      for (const unauthorized of [staffA, manager, owner]) {
        const res = await request(app)
          .post(`/api/v1/teams/${teamId}/cover-offers/${offerId}/withdraw`)
          .set('Authorization', `Bearer ${unauthorized.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({});
        expect(res.status).toBe(403);
      }
      for (const nonMember of [outsider, staffC, otherTeam.owner]) {
        const res = await request(app)
          .post(`/api/v1/teams/${teamId}/cover-offers/${offerId}/withdraw`)
          .set('Authorization', `Bearer ${nonMember.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({});
        expect(res.status).toBe(404);
      }

      // --- POST /cover-offers/:offerId/approve & /decline (Owner/Manager only) ---
      for (const staffUser of [staffA, staffB]) {
        const appRes = await request(app)
          .post(`/api/v1/teams/${teamId}/cover-offers/${offerId}/approve`)
          .set('Authorization', `Bearer ${staffUser.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({});
        expect(appRes.status).toBe(403);

        const decRes = await request(app)
          .post(`/api/v1/teams/${teamId}/cover-offers/${offerId}/decline`)
          .set('Authorization', `Bearer ${staffUser.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({});
        expect(decRes.status).toBe(403);
      }
      for (const nonMember of [outsider, staffC, otherTeam.owner]) {
        const appRes = await request(app)
          .post(`/api/v1/teams/${teamId}/cover-offers/${offerId}/approve`)
          .set('Authorization', `Bearer ${nonMember.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({});
        expect(appRes.status).toBe(404);

        const decRes = await request(app)
          .post(`/api/v1/teams/${teamId}/cover-offers/${offerId}/decline`)
          .set('Authorization', `Bearer ${nonMember.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({});
        expect(decRes.status).toBe(404);
      }

      // --- GET /shifts/:shiftId detail visibility & cross-team 404 ---
      for (const nonMember of [outsider, staffC, otherTeam.owner]) {
        const detailRes = await request(app)
          .get(`/api/v1/teams/${teamId}/shifts/${shift.id}`)
          .set('Authorization', `Bearer ${nonMember.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
        expect(detailRes.status).toBe(404);
      }

      // Unknown body fields rejected with 400 VALIDATION_ERROR
      const extraBody = await request(app)
        .post(`/api/v1/teams/${teamId}/cover-offers/${offerId}/approve`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ extra: 'nope' });
      expect(extraBody.status).toBe(400);
      expect(extraBody.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('3. Rules 1-5 & 7, 1-hour cut-off (59m vs 61m fake timers), and open unassigned shifts', () => {
    it('enforces exact 1-hour cover-request cut-off at 59 and 61 minutes while allowing offers right up to shift start', async () => {
      const { teamId, owner, staffA, staffB } = await createTeamFixture(1);
      const fixedNow = new Date();
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(fixedNow);

      const shift59 = await createShiftApi(teamId, owner.token, {
        title: '59 Min Shift',
        startsAt: new Date(fixedNow.getTime() + 59 * 60 * 1000).toISOString(),
        endsAt: new Date(fixedNow.getTime() + 299 * 60 * 1000).toISOString(),
        assigneeUserId: staffA.userId,
      });

      const shift61 = await createShiftApi(teamId, owner.token, {
        title: '61 Min Shift',
        startsAt: new Date(fixedNow.getTime() + 61 * 60 * 1000).toISOString(),
        endsAt: new Date(fixedNow.getTime() + 301 * 60 * 1000).toISOString(),
        assigneeUserId: staffB.userId,
      });

      // Open unassigned shift starting in 5 minutes: offer is allowed right up until start
      const openNearStart = await createShiftApi(teamId, owner.token, {
        title: 'Near Start Open',
        startsAt: new Date(fixedNow.getTime() + 5 * 60 * 1000).toISOString(),
        endsAt: new Date(fixedNow.getTime() + 45 * 60 * 1000).toISOString(),
        assigneeUserId: null,
      });

      // 59 minutes before start -> rejected
      const res59 = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift59.id}/cover`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(res59.status).toBe(400);
      expect(res59.body.error.code).toBe('VALIDATION_ERROR');

      // 61 minutes before start -> succeeds, shift stays assigned to staffB
      const res61 = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift61.id}/cover`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(res61.status).toBe(200);
      expect(res61.body.data.assigneeUserId).toBe(staffB.userId);
      expect(res61.body.data.needsCover).toBe(true);

      // Offer 5 minutes before shift starts -> succeeds
      const lateOffer = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${openNearStart.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(lateOffer.status).toBe(201);

      // Advance clock by 6 minutes (openNearStart has now started, JWTs still within 15m validity)
      vi.setSystemTime(new Date(fixedNow.getTime() + 6 * 60 * 1000));
      const approveStarted = await request(app)
        .post(`/api/v1/teams/${teamId}/cover-offers/${lateOffer.body.data.id}/approve`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(approveStarted.status).toBe(400);
      expect(approveStarted.body.error.code).toBe('VALIDATION_ERROR');

      const offerStarted = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${openNearStart.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(offerStarted.status).toBe(400);

      // Advance past shift61 start too and verify shift61 stays with original assignee cleanly
      vi.setSystemTime(new Date(fixedNow.getTime() + 65 * 60 * 1000));
      const freshOwnerToken = signAccessToken(
        { sub: owner.userId, sid: owner.sessionId },
        secret,
        Math.floor((fixedNow.getTime() + 65 * 60 * 1000) / 1000),
      );
      const freshStaffBToken = signAccessToken(
        { sub: staffB.userId, sid: staffB.sessionId },
        secret,
        Math.floor((fixedNow.getTime() + 65 * 60 * 1000) / 1000),
      );

      const cancelStarted = await request(app)
        .delete(`/api/v1/teams/${teamId}/shifts/${shift61.id}/cover`)
        .set('Authorization', `Bearer ${freshStaffBToken}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(cancelStarted.status).toBe(200);
      expect(cancelStarted.body.data.needsCover).toBe(false);
      expect(cancelStarted.body.data.pendingCoverOffer).toBeNull();

      const detailAfterStart = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts/${shift61.id}`)
        .set('Authorization', `Bearer ${freshOwnerToken}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(detailAfterStart.status).toBe(200);
      expect(detailAfterStart.body.data.assigneeUserId).toBe(staffB.userId);
      expect(detailAfterStart.body.data.needsCover).toBe(false);
    });

    it('supports open unassigned shifts, withdraw reopening, decline reopening, and manager self-cover approval with calver bump only', async () => {
      const { teamId, shardIndex, owner, manager, staffA, staffB } = await createTeamFixture(0);
      const shardDb = getShardClient(shardIndex, 'read');

      // 1. Unassigned open shift
      const openShift = await createShiftApi(teamId, owner.token, {
        title: 'Open Host',
        ...futureWindow(10, 4),
        assigneeUserId: null,
      });
      expect(openShift.needsCover).toBe(false);
      expect(openShift.pendingCoverOffer).toBeNull();

      // 2. StaffA offers, withdraws -> reopen -> StaffB offers, Manager declines -> reopen -> StaffA offers, Manager approves
      const offer1 = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${openShift.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(offer1.status).toBe(201);

      // Second teammate blocked while pending
      const blockedOffer = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${openShift.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(blockedOffer.status).toBe(409);
      expect(blockedOffer.body.error.code).toBe('COVER_OFFER_PENDING');

      const withdrawRes = await request(app)
        .post(`/api/v1/teams/${teamId}/cover-offers/${offer1.body.data.id}/withdraw`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(withdrawRes.status).toBe(200);
      expect(withdrawRes.body.data.status).toBe('CANCELLED');

      const offer2 = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${openShift.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(offer2.status).toBe(201);

      const declineRes = await request(app)
        .post(`/api/v1/teams/${teamId}/cover-offers/${offer2.body.data.id}/decline`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(declineRes.status).toBe(200);
      expect(declineRes.body.data.status).toBe('DECLINED');

      // Repeating decline -> 409 ALREADY_RESOLVED
      const declineAgain = await request(app)
        .post(`/api/v1/teams/${teamId}/cover-offers/${offer2.body.data.id}/decline`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(declineAgain.status).toBe(409);
      expect(declineAgain.body.error.code).toBe('ALREADY_RESOLVED');

      // Now offer3 succeeds and manager approves unassigned open shift -> moves to staffA
      const offer3 = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${openShift.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(offer3.status).toBe(201);
      const approveOpen = await request(app)
        .post(`/api/v1/teams/${teamId}/cover-offers/${offer3.body.data.id}/approve`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(approveOpen.status).toBe(200);
      expect(approveOpen.body.data.shift.assigneeUserId).toBe(staffA.userId);

      // 3. Manager shift put out for cover -> Owner offers -> Manager approves their OWN shift's offer!
      const mgrShift = await createShiftApi(teamId, manager.token, {
        title: 'Manager Lead',
        ...futureWindow(20, 4),
        assigneeUserId: manager.userId,
      });
      await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${mgrShift.id}/cover`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(200);

      // Duplicate cover request -> 409 COVER_ALREADY_REQUESTED
      const dupCover = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${mgrShift.id}/cover`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(dupCover.status).toBe(409);
      expect(dupCover.body.error.code).toBe('COVER_ALREADY_REQUESTED');

      const ownerOffer = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${mgrShift.id}/cover-offers`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(ownerOffer.status).toBe(201);

      const calBefore = await redis.get(buildCalendarVersionKey(teamId));
      const rosterBefore = await redis.get(buildRosterVersionKey(teamId));

      const mgrApprove = await request(app)
        .post(`/api/v1/teams/${teamId}/cover-offers/${ownerOffer.body.data.id}/approve`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(mgrApprove.status).toBe(200);
      expect(mgrApprove.body.data.status).toBe('APPROVED');
      expect(mgrApprove.body.data.shift.assigneeUserId).toBe(owner.userId);
      expect(mgrApprove.body.data.shift.needsCover).toBe(false);

      // Repeat approve -> 409 ALREADY_RESOLVED
      const repeatApprove = await request(app)
        .post(`/api/v1/teams/${teamId}/cover-offers/${ownerOffer.body.data.id}/approve`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(repeatApprove.status).toBe(409);
      expect(repeatApprove.body.error.code).toBe('ALREADY_RESOLVED');

      // calver bumped, rosterver unchanged
      const calAfter = await redis.get(buildCalendarVersionKey(teamId));
      const rosterAfter = await redis.get(buildRosterVersionKey(teamId));
      expect(Number(calAfter)).toBeGreaterThan(Number(calBefore ?? '0'));
      expect(rosterAfter).toBe(rosterBefore);

      // Verify closed shift rejects cover offer with 409 SHIFT_NOT_OPEN
      const offerClosed = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${mgrShift.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(offerClosed.status).toBe(409);
      expect(offerClosed.body.error.code).toBe('SHIFT_NOT_OPEN');

      // Verify ?status= filtering and invalid status 400
      const approvedList = await request(app)
        .get(`/api/v1/teams/${teamId}/cover-offers?status=APPROVED`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(approvedList.status).toBe(200);
      expect(approvedList.body.data.length).toBeGreaterThanOrEqual(2);
      expect(approvedList.body.data.every((o: { status: string }) => o.status === 'APPROVED')).toBe(true);

      const declinedList = await request(app)
        .get(`/api/v1/teams/${teamId}/cover-offers?status=DECLINED`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(declinedList.status).toBe(200);
      expect(declinedList.body.data).toHaveLength(1);

      const badStatus = await request(app)
        .get(`/api/v1/teams/${teamId}/cover-offers?status=UNKNOWN`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(badStatus.status).toBe(400);
      expect(badStatus.body.error.code).toBe('VALIDATION_ERROR');

      // Verify all 5 activity event types recorded once per transition with expected payloads
      const allEvents = await shardDb.activityEvent.findMany({
        where: { teamId },
        orderBy: { createdAt: 'asc' },
      });
      const countByType = (t: string) => allEvents.filter((e) => e.type === t).length;
      expect(countByType(ACTIVITY_EVENT_TYPES.COVER_REQUESTED)).toBe(1);
      expect(countByType(ACTIVITY_EVENT_TYPES.COVER_OFFERED)).toBe(4);
      expect(countByType(ACTIVITY_EVENT_TYPES.COVER_APPROVED)).toBe(2);
      expect(countByType(ACTIVITY_EVENT_TYPES.COVER_DECLINED)).toBe(1);
      expect(countByType(ACTIVITY_EVENT_TYPES.COVER_CANCELLED)).toBe(1);

      const reqEvt = allEvents.find((e) => e.type === ACTIVITY_EVENT_TYPES.COVER_REQUESTED);
      expect(reqEvt?.payload).toMatchObject({
        shiftId: mgrShift.id,
        shiftTitle: 'Manager Lead',
        ownerEmail: manager.email,
        offererEmail: null,
        actorEmail: manager.email,
      });

      const offEvt = allEvents.find((e) => e.type === ACTIVITY_EVENT_TYPES.COVER_OFFERED);
      expect(offEvt?.payload).toMatchObject({
        offerId: offer1.body.data.id,
        shiftId: openShift.id,
        shiftTitle: 'Open Host',
        ownerEmail: null,
        offererEmail: staffA.email,
        actorEmail: staffA.email,
      });

      const decEvt = allEvents.find((e) => e.type === ACTIVITY_EVENT_TYPES.COVER_DECLINED);
      expect(decEvt?.payload).toMatchObject({
        offerId: offer2.body.data.id,
        shiftId: openShift.id,
        shiftTitle: 'Open Host',
        ownerEmail: null,
        offererEmail: staffB.email,
        actorEmail: manager.email,
      });

      const canEvt = allEvents.find((e) => e.type === ACTIVITY_EVENT_TYPES.COVER_CANCELLED);
      expect(canEvt?.payload).toMatchObject({
        offerId: offer1.body.data.id,
        shiftId: openShift.id,
        ownerEmail: null,
        offererEmail: staffA.email,
        actorEmail: staffA.email,
        cause: 'OFFERER',
      });

      const appEvt = allEvents.find(
        (e) =>
          e.type === ACTIVITY_EVENT_TYPES.COVER_APPROVED &&
          (e.payload as { shiftId?: string }).shiftId === mgrShift.id,
      );
      expect(appEvt?.payload).toMatchObject({
        offerId: ownerOffer.body.data.id,
        shiftId: mgrShift.id,
        shiftTitle: 'Manager Lead',
        ownerEmail: manager.email,
        offererEmail: owner.email,
        actorEmail: manager.email,
      });
    });
  });

  describe('4. Rule 6: Swap and cover mutual exclusion in both directions', () => {
    it('prevents creating a cover request when a swap is PENDING, and prevents creating a swap when cover is active', async () => {
      const { teamId, owner, staffA, staffB } = await createTeamFixture(0);

      // Shift A (hour 30..34): swap created first -> cover request returns 409 SHIFT_HAS_PENDING_SWAP
      const shiftSwapFirst = await createShiftApi(teamId, owner.token, {
        title: 'Swap First',
        ...futureWindow(30, 4),
        assigneeUserId: staffA.userId,
      });
      await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: shiftSwapFirst.id, targetUserId: staffB.userId })
        .expect(201);

      const coverBlocked = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shiftSwapFirst.id}/cover`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(coverBlocked.status).toBe(409);
      expect(coverBlocked.body.error.code).toBe('SHIFT_HAS_PENDING_SWAP');

      // Shift B (hour 40..44): cover requested first -> swap request returns 409 SHIFT_HAS_PENDING_COVER
      const shiftCoverFirst = await createShiftApi(teamId, owner.token, {
        title: 'Cover First',
        ...futureWindow(40, 4),
        assigneeUserId: staffA.userId,
      });
      await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shiftCoverFirst.id}/cover`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(200);

      const swapBlocked = await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: shiftCoverFirst.id, targetUserId: staffB.userId });
      expect(swapBlocked.status).toBe(409);
      expect(swapBlocked.body.error.code).toBe('SHIFT_HAS_PENDING_COVER');

      // After cancelling cover, swap succeeds
      await request(app)
        .delete(`/api/v1/teams/${teamId}/shifts/${shiftCoverFirst.id}/cover`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .expect(200);

      await request(app)
        .post(`/api/v1/teams/${teamId}/swaps`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ shiftId: shiftCoverFirst.id, targetUserId: staffB.userId })
        .expect(201);
    });
  });

  describe('5. Concurrency races, approval overlap check, shift list/detail DTO & calendar cache', () => {
    it('enforces single winner under simultaneous offers, approve vs withdraw, approve overlap, and calendar list/detail enrichment', async () => {
      const { teamId, shardIndex, owner, manager, staffA, staffB, staffC } = await createTeamFixture(1);
      const windowA = futureWindow(50, 4);
      const shift = await createShiftApi(teamId, owner.token, {
        title: 'Concurrency Grill',
        ...windowA,
        assigneeUserId: staffA.userId,
      });

      await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift.id}/cover`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(200);

      // Simultaneous offers -> 1 wins (201), other gets 409 COVER_OFFER_PENDING
      const [offerResB, offerResC] = await Promise.all([
        request(app)
          .post(`/api/v1/teams/${teamId}/shifts/${shift.id}/cover-offers`)
          .set('Authorization', `Bearer ${staffB.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({}),
        request(app)
          .post(`/api/v1/teams/${teamId}/shifts/${shift.id}/cover-offers`)
          .set('Authorization', `Bearer ${staffC.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({}),
      ]);
      const statuses = [offerResB.status, offerResC.status].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409]);
      const winner = offerResB.status === 201 ? staffB : staffC;
      const winningOfferId = (offerResB.status === 201 ? offerResB : offerResC).body.data.id as string;

      // Verify GET /shifts & GET /shifts/:shiftId show needsCover + pendingCoverOffer
      const fromUtc = new Date(new Date(windowA.startsAt).getTime() - 3600_000).toISOString();
      const toUtc = new Date(new Date(windowA.endsAt).getTime() + 3600_000).toISOString();
      const listRes = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts`)
        .query({ from: fromUtc, to: toUtc })
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(listRes.status).toBe(200);
      const found = (listRes.body.data as Array<{ id: string; needsCover: boolean; pendingCoverOffer: unknown }>).find(
        (s) => s.id === shift.id,
      );
      expect(found).toMatchObject({
        id: shift.id,
        needsCover: true,
        pendingCoverOffer: {
          id: winningOfferId,
          offererUserId: winner.userId,
          offererEmail: winner.email,
          status: 'PENDING',
        },
      });
      const calKey = buildCalendarCacheKey(
        teamId,
        (await redis.get(buildCalendarVersionKey(teamId))) ?? '0',
        new Date(fromUtc),
        new Date(toUtc),
      );
      expect(calKey).toBeTruthy();

      const detailRes = await request(app)
        .get(`/api/v1/teams/${teamId}/shifts/${shift.id}`)
        .set('Authorization', `Bearer ${staffC.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(detailRes.status).toBe(200);
      expect(detailRes.body.data.pendingCoverOffer).toEqual(found?.pendingCoverOffer);

      // Assign winner an overlapping shift -> approve returns 409 SHIFT_OVERLAP while keeping offer PENDING
      const overlapShift = await createShiftApi(teamId, owner.token, {
        title: 'Winner Clash',
        startsAt: windowA.startsAt,
        endsAt: windowA.endsAt,
        assigneeUserId: winner.userId,
      });
      const clashApprove = await request(app)
        .post(`/api/v1/teams/${teamId}/cover-offers/${winningOfferId}/approve`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(clashApprove.status).toBe(409);
      expect(clashApprove.body.error.code).toBe('SHIFT_OVERLAP');

      // Delete conflicting shift, then race approve vs withdraw -> exactly [200, 409]
      await request(app)
        .delete(`/api/v1/teams/${teamId}/shifts/${overlapShift.id}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .expect(200);

      const [appRace, withRace] = await Promise.all([
        request(app)
          .post(`/api/v1/teams/${teamId}/cover-offers/${winningOfferId}/approve`)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({}),
        request(app)
          .post(`/api/v1/teams/${teamId}/cover-offers/${winningOfferId}/withdraw`)
          .set('Authorization', `Bearer ${winner.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({}),
      ]);
      expect([appRace.status, withRace.status].sort((a, b) => a - b)).toEqual([200, 409]);

      // Verify real DB partial unique index rejects a duplicate PENDING offer + repository maps P2002 cleanly
      const repo = new CoverRepository();
      const shardDb = getShardClient(shardIndex, 'write');
      const openUnassigned = await createShiftApi(teamId, owner.token, {
        title: 'Unique Guard Shift',
        ...futureWindow(60, 4),
        assigneeUserId: null,
      });
      await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${openUnassigned.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(201);
      await expect(
        shardDb.coverOffer.create({
          data: {
            id: `cov_dup_${nanoid(8)}`,
            teamId,
            shiftId: openUnassigned.id,
            offererUserId: staffC.userId,
            status: 'PENDING',
          },
        }),
      ).rejects.toThrow();

      vi.spyOn(ShiftsRepository.prototype, 'lockShiftForUpdate').mockRejectedValueOnce({
        code: 'P2002',
        meta: { target: 'cover_offers_shift_id_pending_key' },
      });
      const dupHandled = await repo.createCoverOfferWithActivity({
        scope: { teamId, shardIndex },
        offerId: `cov_${nanoid(10)}`,
        eventId: `evt_${nanoid(10)}`,
        shiftId: openUnassigned.id,
        offererUserId: staffC.userId,
        offererEmail: staffC.email,
        ownerEmail: null,
        now: new Date(),
      });
      expect(dupHandled).toEqual({ kind: 'COVER_OFFER_PENDING' });
    });
  });

  describe('6. Rule 8: Shift edit/delete cleanup, assignee cover cancel, and member removal cleanup', () => {
    it('auto-cancels cover offers/marks on shift edit/delete (preserving on title/note edits) and cleans up both offerers and holders on member removal', async () => {
      const { teamId, shardIndex, owner, manager, staffA, staffB, staffC } = await createTeamFixture(0);
      const shardDb = getShardClient(shardIndex, 'read');

      // Shift 1 (hour 70..74): title/note edit keeps Needs cover + pending offer; startsAt edit cancels both
      const shift1 = await createShiftApi(teamId, owner.token, {
        title: 'Shift Edit Cleanup',
        ...futureWindow(70, 4),
        assigneeUserId: staffA.userId,
      });
      await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift1.id}/cover`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(200);
      const offer1 = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift1.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(201);

      const titleOnlyPatch = await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${shift1.id}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ title: 'Renamed Title' });
      expect(titleOnlyPatch.status).toBe(200);
      expect(titleOnlyPatch.body.data.needsCover).toBe(true);
      expect(titleOnlyPatch.body.data.pendingCoverOffer?.id).toBe(offer1.body.data.id);

      const timePatch = await request(app)
        .patch(`/api/v1/teams/${teamId}/shifts/${shift1.id}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send(futureWindow(72, 4));
      expect(timePatch.status).toBe(200);
      expect(timePatch.body.data.needsCover).toBe(false);
      expect(timePatch.body.data.pendingCoverOffer).toBeNull();
      expect((await shardDb.coverOffer.findUnique({ where: { id: offer1.body.data.id } }))?.status).toBe(
        'CANCELLED',
      );

      // Shift 2 (hour 80..84): shift DELETE cancels pending offer and emits COVER_CANCELLED (SHIFT_DELETED)
      const shift2 = await createShiftApi(teamId, owner.token, {
        title: 'Shift Delete Cleanup',
        ...futureWindow(80, 4),
        assigneeUserId: staffA.userId,
      });
      await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift2.id}/cover`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(200);
      const offer2 = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift2.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(201);
      await request(app)
        .delete(`/api/v1/teams/${teamId}/shifts/${shift2.id}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .expect(200);
      expect((await shardDb.coverOffer.findUnique({ where: { id: offer2.body.data.id } }))?.status).toBe(
        'CANCELLED',
      );

      // Shift 3 (hour 90..94, held by staffA, Needs cover + pending offer by staffC)
      // Shift 4 (hour 100..104, held by staffB, offered on by staffA)
      const shift3 = await createShiftApi(teamId, owner.token, {
        title: 'Removed Holder Shift',
        ...futureWindow(90, 4),
        assigneeUserId: staffA.userId,
      });
      await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift3.id}/cover`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(200);
      const offerOnShift3 = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift3.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffC.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(201);

      const shift4 = await createShiftApi(teamId, owner.token, {
        title: 'Removed Offerer Shift',
        ...futureWindow(100, 4),
        assigneeUserId: staffB.userId,
      });
      await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift4.id}/cover`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(200);
      const offerByStaffA = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift4.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(201);

      // Remove staffA!
      await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${staffA.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .expect(200);

      // shift3 was held by staffA -> unassigned, Needs cover cleared, offerOnShift3 cancelled
      const shift3Row = await shardDb.shift.findUnique({ where: { id: shift3.id } });
      expect(shift3Row?.assigneeUserId).toBeNull();
      expect(shift3Row?.coverRequestedAt).toBeNull();
      expect((await shardDb.coverOffer.findUnique({ where: { id: offerOnShift3.body.data.id } }))?.status).toBe(
        'CANCELLED',
      );

      // shift4 had offer by staffA -> offer cancelled, shift4 keeps staffB + Needs cover!
      const shift4Row = await shardDb.shift.findUnique({ where: { id: shift4.id } });
      expect(shift4Row?.assigneeUserId).toBe(staffB.userId);
      expect(shift4Row?.coverRequestedAt).not.toBeNull();
      expect((await shardDb.coverOffer.findUnique({ where: { id: offerByStaffA.body.data.id } }))?.status).toBe(
        'CANCELLED',
      );

      // Assignee cancelling active cover before approval cancels pending offer cleanly
      const offerOnShift4 = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift4.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffC.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(201);
      const cancelCover = await request(app)
        .delete(`/api/v1/teams/${teamId}/shifts/${shift4.id}/cover`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(cancelCover.status).toBe(200);
      expect(cancelCover.body.data.needsCover).toBe(false);
      expect(cancelCover.body.data.pendingCoverOffer).toBeNull();
      expect((await shardDb.coverOffer.findUnique({ where: { id: offerOnShift4.body.data.id } }))?.status).toBe(
        'CANCELLED',
      );

      // Verify idempotent retry runner when only cover state exists
      const svc = new MembersService(new MembersRepository());
      const noopCleanup = await svc.cleanupRemovedMemberWithRetry(
        { teamId, shardIndex },
        owner.userId,
        staffA.userId,
        { bumpCalverOnlyIfChanged: true },
      );
      expect(noopCleanup).toEqual({ unassignedShiftCount: 0, cancelledSwapCount: 0 });
      expect(MAX_COVER_OFFERS_LIST_LIMIT).toBe(100);

      // Verify exact COVER_CANCELLED payload causes recorded by edit/delete/removal/requester cleanup
      const teamEvents = await shardDb.activityEvent.findMany({
        where: { teamId, type: ACTIVITY_EVENT_TYPES.COVER_CANCELLED },
        orderBy: { createdAt: 'asc' },
      });
      const causes = teamEvents.map((e) => (e.payload as { cause?: string }).cause);
      expect(causes).toEqual(
        expect.arrayContaining(['SHIFT_CHANGED', 'SHIFT_DELETED', 'MEMBER_REMOVED', 'REQUESTER']),
      );
    });
  });

  describe('7. Gap coverage: full role matrix cells, offer overlap, approval rollback & per-user rate limits', () => {
    it('completes all role matrix cells: member shift detail, owner list, manager offer/decline, owner approve, assignee cancel, and uninvolved staff 403s', async () => {
      const { teamId, owner, manager, staffA, staffB, staffC } = await createTeamFixture(0);

      const shift = await createShiftApi(teamId, owner.token, {
        title: 'Matrix Complete',
        ...futureWindow(110, 4),
        assigneeUserId: staffA.userId,
      });

      // Every member (staffA, staffB, staffC, manager, owner) sees GET /shifts/:shiftId
      for (const member of [staffA, staffB, staffC, manager, owner]) {
        const res = await request(app)
          .get(`/api/v1/teams/${teamId}/shifts/${shift.id}`)
          .set('Authorization', `Bearer ${member.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
        expect(res.status).toBe(200);
      }

      // Assignee puts out for cover and cancels via DELETE /cover (200), then re-opens
      await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift.id}/cover`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(200);

      const assigneeCancel = await request(app)
        .delete(`/api/v1/teams/${teamId}/shifts/${shift.id}/cover`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(assigneeCancel.status).toBe(200);
      expect(assigneeCancel.body.data.needsCover).toBe(false);

      await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift.id}/cover`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(200);

      // Manager creates a cover offer (201)
      const mgrOffer = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift.id}/cover-offers`)
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(mgrOffer.status).toBe(201);
      const mgrOfferId = mgrOffer.body.data.id as string;

      // Owner sees all offers on GET /cover-offers; uninvolved staffC sees 0
      const ownerList = await request(app)
        .get(`/api/v1/teams/${teamId}/cover-offers`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(ownerList.status).toBe(200);
      expect(ownerList.body.data).toHaveLength(1);

      const uninvolvedList = await request(app)
        .get(`/api/v1/teams/${teamId}/cover-offers`)
        .set('Authorization', `Bearer ${staffC.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(uninvolvedList.status).toBe(200);
      expect(uninvolvedList.body.data).toHaveLength(0);

      // Uninvolved other staff gets 403 on withdraw, decline, and approve
      for (const pathSuffix of ['withdraw', 'decline', 'approve']) {
        const res = await request(app)
          .post(`/api/v1/teams/${teamId}/cover-offers/${mgrOfferId}/${pathSuffix}`)
          .set('Authorization', `Bearer ${staffC.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({});
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('FORBIDDEN');
      }

      // Owner declines -> reopen -> staffB offers -> owner approves (200)
      await request(app)
        .post(`/api/v1/teams/${teamId}/cover-offers/${mgrOfferId}/decline`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(200);

      const staffBOffer = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(201);

      const ownerApprove = await request(app)
        .post(`/api/v1/teams/${teamId}/cover-offers/${staffBOffer.body.data.id}/approve`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(ownerApprove.status).toBe(200);
      expect(ownerApprove.body.data.status).toBe('APPROVED');
      expect(ownerApprove.body.data.shift.assigneeUserId).toBe(staffB.userId);
    });

    it('rejects POST /cover-offers with 409 SHIFT_OVERLAP when offerer already holds an overlapping shift and rolls back approve on activity write failure', async () => {
      const { teamId, shardIndex, owner, staffA, staffB } = await createTeamFixture(1);
      const shardDb = getShardClient(shardIndex, 'write');
      const win = futureWindow(120, 4);

      const openShift = await createShiftApi(teamId, owner.token, {
        title: 'Overlap Offer Test',
        ...win,
        assigneeUserId: staffA.userId,
      });
      await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${openShift.id}/cover`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(200);

      // Give staffB an overlapping shift before they try to offer
      await createShiftApi(teamId, owner.token, {
        title: 'Existing StaffB Shift',
        ...win,
        assigneeUserId: staffB.userId,
      });

      const clashOffer = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${openShift.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(clashOffer.status).toBe(409);
      expect(clashOffer.body.error.code).toBe('SHIFT_OVERLAP');
      expect(await shardDb.coverOffer.count({ where: { teamId, shiftId: openShift.id } })).toBe(0);

      // Clean offer on second shift -> simulate activity write failure during approve -> rollback
      const cleanShift = await createShiftApi(teamId, owner.token, {
        title: 'Rollback Shift',
        ...futureWindow(130, 4),
        assigneeUserId: null,
      });
      const validOffer = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${cleanShift.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(201);

      vi.spyOn(ShiftsRepository.prototype, 'insertActivityEvent').mockRejectedValueOnce(
        new Error('simulated activity insert failure'),
      );
      const failedApprove = await request(app)
        .post(`/api/v1/teams/${teamId}/cover-offers/${validOffer.body.data.id}/approve`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(failedApprove.status).toBe(500);

      const shiftAfter = await shardDb.shift.findUnique({ where: { id: cleanShift.id } });
      const offerAfter = await shardDb.coverOffer.findUnique({
        where: { id: validOffer.body.data.id },
      });
      expect(shiftAfter?.assigneeUserId).toBeNull();
      expect(offerAfter?.status).toBe('PENDING');
      expect(offerAfter?.version).toBe(1);
    });

    it('enforces perUserRateLimit (429 RATE_LIMITED with Retry-After) across all six cover write endpoints', async () => {
      const { teamId, owner, staffA } = await createTeamFixture(0);

      for (const actor of [staffA, owner]) {
        const key = `ratelimit:id:user:${actor.userId.toLowerCase()}`;
        trackedRedisKeys.add(key);
        await redis.set(key, '600', 'EX', 60);
      }

      const writeRequests = [
        request(app)
          .post(`/api/v1/teams/${teamId}/shifts/shf_any/cover`)
          .set('Authorization', `Bearer ${staffA.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({}),
        request(app)
          .delete(`/api/v1/teams/${teamId}/shifts/shf_any/cover`)
          .set('Authorization', `Bearer ${staffA.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp())),
        request(app)
          .post(`/api/v1/teams/${teamId}/shifts/shf_any/cover-offers`)
          .set('Authorization', `Bearer ${staffA.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({}),
        request(app)
          .post(`/api/v1/teams/${teamId}/cover-offers/cov_any/withdraw`)
          .set('Authorization', `Bearer ${staffA.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({}),
        request(app)
          .post(`/api/v1/teams/${teamId}/cover-offers/cov_any/approve`)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({}),
        request(app)
          .post(`/api/v1/teams/${teamId}/cover-offers/cov_any/decline`)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
          .send({}),
      ];

      for (const reqPromise of writeRequests) {
        const res = await reqPromise;
        expect(res.status).toBe(429);
        expect(res.body.error.code).toBe('RATE_LIMITED');
        expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
      }
    });

    it('allows cover withdraw, decline, and cancel cover request after shift start and end while keeping cover approve blocked from startsAt', async () => {
      const { teamId, shardIndex, owner, manager, staffA, staffB } = await createTeamFixture(0);
      const shardDb = getShardClient(shardIndex, 'read');
      const fixedNow = new Date();
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(fixedNow);

      // Shift 1 (+2h..+4h): withdraw & cancel-cover-after-end checks
      const shift1 = await createShiftApi(teamId, owner.token, {
        title: 'Withdraw & Cancel Cover',
        startsAt: new Date(fixedNow.getTime() + 2 * 60 * 60 * 1000).toISOString(),
        endsAt: new Date(fixedNow.getTime() + 4 * 60 * 60 * 1000).toISOString(),
        assigneeUserId: staffA.userId,
      });
      await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift1.id}/cover`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(200);
      const offerW1 = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift1.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(201);

      // Shift 2 (+6h..+8h): decline & approve-blocked-when-started checks (no overlap with shift1)
      const shift2 = await createShiftApi(teamId, owner.token, {
        title: 'Decline Started',
        startsAt: new Date(fixedNow.getTime() + 6 * 60 * 60 * 1000).toISOString(),
        endsAt: new Date(fixedNow.getTime() + 8 * 60 * 60 * 1000).toISOString(),
        assigneeUserId: staffA.userId,
      });
      await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift2.id}/cover`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(200);
      const offerD1 = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift2.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(201);

      // Shift 3 (+10h..+12h): decline and cancel cover after end (no overlap with shift1 or shift2)
      const shift3 = await createShiftApi(teamId, owner.token, {
        title: 'Decline & Cancel Ended',
        startsAt: new Date(fixedNow.getTime() + 10 * 60 * 60 * 1000).toISOString(),
        endsAt: new Date(fixedNow.getTime() + 12 * 60 * 60 * 1000).toISOString(),
        assigneeUserId: staffA.userId,
      });
      await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift3.id}/cover`)
        .set('Authorization', `Bearer ${staffA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(200);
      const offerD2 = await request(app)
        .post(`/api/v1/teams/${teamId}/shifts/${shift3.id}/cover-offers`)
        .set('Authorization', `Bearer ${staffB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({})
        .expect(201);

      // Advance clock to +6h30m (shift2 is in-progress: startsAt <= now < endsAt; shift1 is ended)
      const inProgressTime = fixedNow.getTime() + 390 * 60 * 1000;
      vi.setSystemTime(new Date(inProgressTime));
      const signInProg = (u: { userId: string; sessionId: string }) =>
        signAccessToken({ sub: u.userId, sid: u.sessionId }, secret, Math.floor(inProgressTime / 1000));

      // Approve remains blocked from startsAt with "Shift has already started"
      const approveInProg = await request(app)
        .post(`/api/v1/teams/${teamId}/cover-offers/${offerD1.body.data.id}/approve`)
        .set('Authorization', `Bearer ${signInProg(manager)}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(approveInProg.status).toBe(400);
      expect(approveInProg.body.error.code).toBe('VALIDATION_ERROR');
      expect(approveInProg.body.error.message).toBe('Shift has already started');

      // Withdraw & decline both succeed after start
      const withdrawInProg = await request(app)
        .post(`/api/v1/teams/${teamId}/cover-offers/${offerW1.body.data.id}/withdraw`)
        .set('Authorization', `Bearer ${signInProg(staffB)}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(withdrawInProg.status).toBe(200);
      expect(withdrawInProg.body.data.status).toBe('CANCELLED');

      const declineInProg = await request(app)
        .post(`/api/v1/teams/${teamId}/cover-offers/${offerD1.body.data.id}/decline`)
        .set('Authorization', `Bearer ${signInProg(manager)}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(declineInProg.status).toBe(200);
      expect(declineInProg.body.data.status).toBe('DECLINED');

      // Advance clock past all endsAt (+13h)
      const endedTime = fixedNow.getTime() + 13 * 60 * 60 * 1000;
      vi.setSystemTime(new Date(endedTime));
      const signEnded = (u: { userId: string; sessionId: string }) =>
        signAccessToken({ sub: u.userId, sid: u.sessionId }, secret, Math.floor(endedTime / 1000));

      // Cancel cover request on shift1 (which had its offer withdrawn earlier) clears needsCover
      const cancelEndedShift1 = await request(app)
        .delete(`/api/v1/teams/${teamId}/shifts/${shift1.id}/cover`)
        .set('Authorization', `Bearer ${signEnded(staffA)}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(cancelEndedShift1.status).toBe(200);
      expect(cancelEndedShift1.body.data.needsCover).toBe(false);
      expect(cancelEndedShift1.body.data.pendingCoverOffer).toBeNull();

      // Re-create offer on ended shift3 impossible, so test withdraw & decline on ended shift3 offerD2:
      // Approve still blocked from startsAt with "Shift has already started"
      const approveEnded = await request(app)
        .post(`/api/v1/teams/${teamId}/cover-offers/${offerD2.body.data.id}/approve`)
        .set('Authorization', `Bearer ${signEnded(owner)}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(approveEnded.status).toBe(400);
      expect(approveEnded.body.error.message).toBe('Shift has already started');

      // Decline after endsAt succeeds
      const declineEnded = await request(app)
        .post(`/api/v1/teams/${teamId}/cover-offers/${offerD2.body.data.id}/decline`)
        .set('Authorization', `Bearer ${signEnded(owner)}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(declineEnded.status).toBe(200);
      expect(declineEnded.body.data.status).toBe('DECLINED');

      // Cancel cover request on shift3 after endsAt clears needsCover too
      const cancelEndedShift3 = await request(app)
        .delete(`/api/v1/teams/${teamId}/shifts/${shift3.id}/cover`)
        .set('Authorization', `Bearer ${signEnded(staffA)}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(cancelEndedShift3.status).toBe(200);
      expect(cancelEndedShift3.body.data.needsCover).toBe(false);

      // Withdraw on ended shift directly
      const shift4 = await createShiftApi(teamId, signEnded(owner), {
        title: 'Withdraw Ended',
        startsAt: new Date(endedTime - 2 * 60 * 60 * 1000).toISOString(),
        endsAt: new Date(endedTime - 30 * 60 * 1000).toISOString(),
        assigneeUserId: null,
      });
      const offerEnded = await shardDb.coverOffer.create({
        data: {
          id: `cov_${nanoid(12)}`,
          teamId,
          shiftId: shift4.id,
          offererUserId: staffB.userId,
          status: 'PENDING',
        },
      });
      const withdrawEnded = await request(app)
        .post(`/api/v1/teams/${teamId}/cover-offers/${offerEnded.id}/withdraw`)
        .set('Authorization', `Bearer ${signEnded(staffB)}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(withdrawEnded.status).toBe(200);
      expect(withdrawEnded.body.data.status).toBe('CANCELLED');
    });
  });
});
