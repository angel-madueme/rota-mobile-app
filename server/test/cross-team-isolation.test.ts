import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { nanoid } from 'nanoid';
import type { Transporter } from 'nodemailer';
import { app } from '../src/app.js';
import { getGlobal, getShardClient } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { assignShardIndex } from '../src/lib/shard-routing.js';
import { signAccessToken } from '../src/lib/tokens.js';
import { config, DEV_JWT_ACCESS_SECRET_PLACEHOLDER } from '../src/config/env.js';
import { defaultEmailQueue, EmailJobData } from '../src/lib/email/queue.js';
import { TEAM_INITIAL_STATUS } from '../src/modules/teams/teams.constants.js';
import { TEAM_ENTRY_PLAN_SEAT_LIMIT } from '../src/modules/invites/invites.constants.js';

/**
 * Phase 18b (Milestone 2 Exit — Part 2): Cross-Team & Cross-Shard Isolation Tests
 *
 * Proves Rule N-05 (team isolation), FR-PERM-01, FR-PERM-02 (404 for non-members),
 * FR-TEAM-04 (removed person gets 404), D-10 (two shard DBs routed by team_id hash),
 * and D-20 (per-team seat limits).
 */
describe('Phase 18b: Cross-Team & Cross-Shard Isolation Tests', () => {
  const db = getGlobal('write');
  const globalRead = getGlobal('read');
  const redis = getRedis();
  const secret = config.JWT_ACCESS_SECRET || DEV_JWT_ACCESS_SECRET_PLACEHOLDER;

  const createdUserIds: string[] = [];
  const createdTeamIds: string[] = [];
  const createdShiftRefs: Array<{ id: string; shardIndex: number }> = [];
  const trackedRedisKeys = new Set<string>();
  const originalTransporter = defaultEmailQueue.getTransporter();

  let ipCounter = 10;

  function nextTestIp(): string {
    ipCounter += 1;
    const fourth = (ipCounter % 200) + 10;
    const ip = `192.0.2.${fourth}`;
    trackedRedisKeys.add(`ratelimit:ip:general:${ip}`);
    trackedRedisKeys.add(`ratelimit:ip:invite_create:${ip}`);
    return ip;
  }

  function forwardedHeader(ip: string): string {
    return `${ip}, 162.158.1.1, 10.0.1.2`;
  }

  function generateTeamIdForShard(targetShard: 0 | 1): string {
    let candidate = `team_${nanoid(12)}`;
    while (assignShardIndex(candidate, 2) !== targetShard) {
      candidate = `team_${nanoid(12)}`;
    }
    return candidate;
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
    trackedRedisKeys.add(`ratelimit:id:invite_create:${userId.toLowerCase()}`);
    const token = signAccessToken({ sub: userId, sid: sessionId }, secret);
    return { userId, email, token };
  }

  async function createTeam(options: {
    name: string;
    ownerId: string;
    shardIndex?: 0 | 1;
  }) {
    const shardIndex = options.shardIndex ?? 0;
    const teamId = generateTeamIdForShard(shardIndex);

    await db.team.create({
      data: {
        id: teamId,
        name: options.name,
        timeZone: 'Europe/London',
        ownerId: options.ownerId,
        status: TEAM_INITIAL_STATUS,
        shardIndex,
      },
    });
    await db.membership.create({
      data: {
        id: `mem_${nanoid(12)}`,
        teamId,
        userId: options.ownerId,
        role: 'OWNER',
      },
    });

    createdTeamIds.push(teamId);
    trackedRedisKeys.add(`ratelimit:id:invite_create_team:${teamId.toLowerCase()}`);
    return { teamId, shardIndex };
  }

  async function addMember(teamId: string, userId: string, role: 'MANAGER' | 'STAFF') {
    await db.membership.create({
      data: {
        id: `mem_${nanoid(12)}`,
        teamId,
        userId,
        role,
      },
    });
  }

  beforeAll(async () => {
    if (redis.status === 'wait') {
      await redis.connect();
    }
    const fakeTransporter = {
      sendMail: async () => ({ messageId: 'fake-p18b-iso-msg' }),
    } as unknown as Transporter;
    defaultEmailQueue.setTransporter(fakeTransporter);
  });

  beforeEach(() => {
    vi.spyOn(defaultEmailQueue, 'add').mockImplementation(async (_name: string, _data: EmailJobData) => {});
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await defaultEmailQueue.drain();
  });

  afterAll(async () => {
    defaultEmailQueue.setTransporter(originalTransporter);
    if (trackedRedisKeys.size > 0) {
      await redis.del(...Array.from(trackedRedisKeys));
    }
    for (const shiftRef of createdShiftRefs) {
      await getShardClient(shiftRef.shardIndex, 'write').shift.deleteMany({
        where: { id: shiftRef.id },
      });
    }
    if (createdTeamIds.length > 0) {
      for (const shardIndex of [0, 1]) {
        const shardDb = getShardClient(shardIndex, 'write');
        await shardDb.activityEvent.deleteMany({ where: { teamId: { in: createdTeamIds } } });
        await shardDb.swapRequest.deleteMany({ where: { teamId: { in: createdTeamIds } } });
        await shardDb.shift.deleteMany({ where: { teamId: { in: createdTeamIds } } });
      }
      for (const teamId of createdTeamIds) {
        const calKeys = await redis.keys(`cal:${teamId}:*`);
        if (calKeys.length > 0) {
          await redis.del(...calKeys);
        }
        await redis.del(`calver:${teamId}`);
      }
      await db.invite.deleteMany({ where: { teamId: { in: createdTeamIds } } });
      await db.membership.deleteMany({ where: { teamId: { in: createdTeamIds } } });
      await db.team.deleteMany({ where: { id: { in: createdTeamIds } } });
    }
    if (createdUserIds.length > 0) {
      await db.authSession.deleteMany({ where: { userId: { in: createdUserIds } } });
      await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it('denies Team A Owner any admin power in Team B (STAFF -> 403) and returns 404 in unjoined Team C, across shard 0 and shard 1', async () => {
    const userX = await createVerifiedUser('iso-x');
    const userY = await createVerifiedUser('iso-y');
    const userBStaff = await createVerifiedUser('iso-b-staff');
    const userCOwner = await createVerifiedUser('iso-c-owner');

    // Place Team A on shard 0 and Team B on shard 1
    const teamA = await createTeam({ name: 'Alpha Roastery', ownerId: userX.userId, shardIndex: 0 });
    const teamB = await createTeam({ name: 'Beta Bakery', ownerId: userY.userId, shardIndex: 1 });
    const teamC = await createTeam({ name: 'Gamma Cafe', ownerId: userCOwner.userId, shardIndex: 1 });

    await addMember(teamB.teamId, userX.userId, 'STAFF');
    await addMember(teamB.teamId, userBStaff.userId, 'STAFF');

    // Seed an invite in Team B so DELETE can be targeted
    const createInviteB = await request(app)
      .post(`/api/v1/teams/${teamB.teamId}/invites`)
      .set('Authorization', `Bearer ${userY.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ email: `b-invitee-${nanoid(6)}@example.com`, role: 'STAFF' });
    expect(createInviteB.status).toBe(201);
    const inviteBId = createInviteB.body.data.id as string;

    // Verify shard placement & strict shard DB separation alongside API checks
    const [teamARow, teamBRow] = await Promise.all([
      globalRead.team.findUnique({ where: { id: teamA.teamId } }),
      globalRead.team.findUnique({ where: { id: teamB.teamId } }),
    ]);
    expect(teamARow?.shardIndex).toBe(0);
    expect(teamBRow?.shardIndex).toBe(1);

    const shiftAId = `shift_a_${nanoid(8)}`;
    const shiftBId = `shift_b_${nanoid(8)}`;
    createdShiftRefs.push({ id: shiftAId, shardIndex: 0 }, { id: shiftBId, shardIndex: 1 });

    await getShardClient(0, 'write').shift.create({
      data: {
        id: shiftAId,
        teamId: teamA.teamId,
        title: 'Shard 0 Morning',
        startsAt: new Date('2026-12-01T09:00:00Z'),
        endsAt: new Date('2026-12-01T17:00:00Z'),
        createdBy: userX.userId,
      },
    });
    await getShardClient(1, 'write').shift.create({
      data: {
        id: shiftBId,
        teamId: teamB.teamId,
        title: 'Shard 1 Closing',
        startsAt: new Date('2026-12-01T14:00:00Z'),
        endsAt: new Date('2026-12-01T22:00:00Z'),
        createdBy: userY.userId,
      },
    });

    expect(await getShardClient(0, 'read').shift.findFirst({ where: { teamId: teamB.teamId } })).toBeNull();
    expect(await getShardClient(1, 'read').shift.findFirst({ where: { teamId: teamA.teamId } })).toBeNull();

    // User X is OWNER of Team A, but only STAFF in Team B -> all admin routes on Team B return 403 FORBIDDEN
    const bPatchRes = await request(app)
      .patch(`/api/v1/teams/${teamB.teamId}`)
      .set('Authorization', `Bearer ${userX.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ name: 'Hijacked Bakery' });
    expect(bPatchRes.status).toBe(403);
    expect(bPatchRes.body.error.code).toBe('FORBIDDEN');

    const bInvitePostRes = await request(app)
      .post(`/api/v1/teams/${teamB.teamId}/invites`)
      .set('Authorization', `Bearer ${userX.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ email: `unauth-b-${nanoid(6)}@example.com`, role: 'STAFF' });
    expect(bInvitePostRes.status).toBe(403);
    expect(bInvitePostRes.body.error.code).toBe('FORBIDDEN');

    const bInviteListRes = await request(app)
      .get(`/api/v1/teams/${teamB.teamId}/invites`)
      .set('Authorization', `Bearer ${userX.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(bInviteListRes.status).toBe(403);
    expect(bInviteListRes.body.error.code).toBe('FORBIDDEN');

    const bInviteDeleteRes = await request(app)
      .delete(`/api/v1/teams/${teamB.teamId}/invites/${inviteBId}`)
      .set('Authorization', `Bearer ${userX.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(bInviteDeleteRes.status).toBe(403);
    expect(bInviteDeleteRes.body.error.code).toBe('FORBIDDEN');

    const bMemberPatchRes = await request(app)
      .patch(`/api/v1/teams/${teamB.teamId}/members/${userBStaff.userId}`)
      .set('Authorization', `Bearer ${userX.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ role: 'MANAGER' });
    expect(bMemberPatchRes.status).toBe(403);
    expect(bMemberPatchRes.body.error.code).toBe('FORBIDDEN');

    const bMemberDeleteRes = await request(app)
      .delete(`/api/v1/teams/${teamB.teamId}/members/${userBStaff.userId}`)
      .set('Authorization', `Bearer ${userX.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(bMemberDeleteRes.status).toBe(403);
    expect(bMemberDeleteRes.body.error.code).toBe('FORBIDDEN');

    // Confirm zero side effects on Team B
    const unchangedTeamB = await db.team.findUnique({ where: { id: teamB.teamId } });
    expect(unchangedTeamB?.name).toBe('Beta Bakery');
    const unchangedInviteB = await db.invite.findUnique({ where: { id: inviteBId } });
    expect(unchangedInviteB?.revokedAt).toBeNull();
    const unchangedStaffB = await db.membership.findUnique({
      where: { teamId_userId: { teamId: teamB.teamId, userId: userBStaff.userId } },
    });
    expect(unchangedStaffB?.role).toBe('STAFF');

    // User X has no membership in Team C -> 404 NOT_FOUND on every team route (never 403)
    const cGetRes = await request(app)
      .get(`/api/v1/teams/${teamC.teamId}`)
      .set('Authorization', `Bearer ${userX.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(cGetRes.status).toBe(404);
    expect(cGetRes.body.error.code).toBe('NOT_FOUND');

    const cPatchRes = await request(app)
      .patch(`/api/v1/teams/${teamC.teamId}`)
      .set('Authorization', `Bearer ${userX.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ name: 'Hijacked Gamma' });
    expect(cPatchRes.status).toBe(404);
    expect(cPatchRes.body.error.code).toBe('NOT_FOUND');

    const cMembersRes = await request(app)
      .get(`/api/v1/teams/${teamC.teamId}/members`)
      .set('Authorization', `Bearer ${userX.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(cMembersRes.status).toBe(404);
    expect(cMembersRes.body.error.code).toBe('NOT_FOUND');
  });

  it('rejects cross-team resource IDs under Team A path (member userId or inviteId from Team B -> 404 NOT_FOUND)', async () => {
    const userX = await createVerifiedUser('cross-owner-a');
    const userY = await createVerifiedUser('cross-owner-b');
    const userBOnly = await createVerifiedUser('cross-b-only');

    const teamA = await createTeam({ name: 'Team A Kitchen', ownerId: userX.userId, shardIndex: 0 });
    const teamB = await createTeam({ name: 'Team B Kitchen', ownerId: userY.userId, shardIndex: 1 });
    await addMember(teamB.teamId, userBOnly.userId, 'STAFF');

    const createInviteB = await request(app)
      .post(`/api/v1/teams/${teamB.teamId}/invites`)
      .set('Authorization', `Bearer ${userY.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ email: `target-b-${nanoid(6)}@example.com`, role: 'STAFF' });
    expect(createInviteB.status).toBe(201);
    const inviteBId = createInviteB.body.data.id as string;

    // Owner of Team A passes Team B member userId under Team A URL -> 404 NOT_FOUND
    const patchCrossMember = await request(app)
      .patch(`/api/v1/teams/${teamA.teamId}/members/${userBOnly.userId}`)
      .set('Authorization', `Bearer ${userX.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ role: 'MANAGER' });
    expect(patchCrossMember.status).toBe(404);
    expect(patchCrossMember.body.error.code).toBe('NOT_FOUND');

    const deleteCrossMember = await request(app)
      .delete(`/api/v1/teams/${teamA.teamId}/members/${userBOnly.userId}`)
      .set('Authorization', `Bearer ${userX.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(deleteCrossMember.status).toBe(404);
    expect(deleteCrossMember.body.error.code).toBe('NOT_FOUND');

    // Owner of Team A passes Team B inviteId under Team A URL -> 404 NOT_FOUND
    const deleteCrossInvite = await request(app)
      .delete(`/api/v1/teams/${teamA.teamId}/invites/${inviteBId}`)
      .set('Authorization', `Bearer ${userX.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(deleteCrossInvite.status).toBe(404);
    expect(deleteCrossInvite.body.error.code).toBe('NOT_FOUND');

    // Team B member and invite remain completely untouched
    const bMember = await db.membership.findUnique({
      where: { teamId_userId: { teamId: teamB.teamId, userId: userBOnly.userId } },
    });
    expect(bMember?.role).toBe('STAFF');

    const bInvite = await db.invite.findUnique({ where: { id: inviteBId } });
    expect(bInvite?.revokedAt).toBeNull();
    expect(bInvite?.acceptedAt).toBeNull();
  });

  it('returns 404 NOT_FOUND to non-member User Z on team details, members list, and invites list', async () => {
    const ownerA = await createVerifiedUser('nonmem-owner-a');
    const ownerB = await createVerifiedUser('nonmem-owner-b');
    const userZ = await createVerifiedUser('nonmem-z');

    const teamA = await createTeam({ name: 'Private A', ownerId: ownerA.userId, shardIndex: 0 });
    const teamB = await createTeam({ name: 'Private B', ownerId: ownerB.userId, shardIndex: 1 });

    for (const targetTeamId of [teamA.teamId, teamB.teamId]) {
      const teamRes = await request(app)
        .get(`/api/v1/teams/${targetTeamId}`)
        .set('Authorization', `Bearer ${userZ.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(teamRes.status).toBe(404);
      expect(teamRes.body.error.code).toBe('NOT_FOUND');

      const membersRes = await request(app)
        .get(`/api/v1/teams/${targetTeamId}/members`)
        .set('Authorization', `Bearer ${userZ.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(membersRes.status).toBe(404);
      expect(membersRes.body.error.code).toBe('NOT_FOUND');

      const invitesRes = await request(app)
        .get(`/api/v1/teams/${targetTeamId}/invites`)
        .set('Authorization', `Bearer ${userZ.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(invitesRes.status).toBe(404);
      expect(invitesRes.body.error.code).toBe('NOT_FOUND');
    }
  });

  it('returns 404 NOT_FOUND immediately after removal from Team B while preserving User X access to Team A', async () => {
    const userX = await createVerifiedUser('rem-x');
    const userY = await createVerifiedUser('rem-y');

    const teamA = await createTeam({ name: 'Stay Team A', ownerId: userX.userId, shardIndex: 0 });
    const teamB = await createTeam({ name: 'Leave Team B', ownerId: userY.userId, shardIndex: 1 });
    await addMember(teamB.teamId, userX.userId, 'MANAGER');

    // Before removal: User X can read Team B and /me lists both teams
    const beforeB = await request(app)
      .get(`/api/v1/teams/${teamB.teamId}`)
      .set('Authorization', `Bearer ${userX.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(beforeB.status).toBe(200);

    // Owner Y removes User X from Team B
    const removeRes = await request(app)
      .delete(`/api/v1/teams/${teamB.teamId}/members/${userX.userId}`)
      .set('Authorization', `Bearer ${userY.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(removeRes.status).toBe(200);

    // Next requests from User X to Team B immediately return 404 NOT_FOUND
    const afterTeamB = await request(app)
      .get(`/api/v1/teams/${teamB.teamId}`)
      .set('Authorization', `Bearer ${userX.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(afterTeamB.status).toBe(404);
    expect(afterTeamB.body.error.code).toBe('NOT_FOUND');

    const afterMembersB = await request(app)
      .get(`/api/v1/teams/${teamB.teamId}/members`)
      .set('Authorization', `Bearer ${userX.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(afterMembersB.status).toBe(404);
    expect(afterMembersB.body.error.code).toBe('NOT_FOUND');

    // User X retains /me entry and full Owner control of Team A
    const meRes = await request(app)
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${userX.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(meRes.status).toBe(200);
    const membershipTeamIds = (meRes.body.data.memberships as Array<{ teamId: string }>).map(
      (m) => m.teamId,
    );
    expect(membershipTeamIds).toEqual([teamA.teamId]);

    const patchTeamARes = await request(app)
      .patch(`/api/v1/teams/${teamA.teamId}`)
      .set('Authorization', `Bearer ${userX.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ name: 'Stay Team A Renamed' });
    expect(patchTeamARes.status).toBe(200);
    expect(patchTeamARes.body.data.name).toBe('Stay Team A Renamed');
  });

  it('tracks seat counts strictly per team (Team A full at 5 seats leaves Team B capacity unaffected)', async () => {
    const ownerA = await createVerifiedUser('seats-owner-a');
    const ownerB = await createVerifiedUser('seats-owner-b');

    const teamA = await createTeam({ name: 'Full Team A', ownerId: ownerA.userId, shardIndex: 0 });
    const teamB = await createTeam({ name: 'Empty Team B', ownerId: ownerB.userId, shardIndex: 1 });

    // Fill Team A with 4 extra seats (Owner + 2 active members + 2 pending invites = 5)
    const extraA1 = await createVerifiedUser('seats-a1');
    const extraA2 = await createVerifiedUser('seats-a2');
    await addMember(teamA.teamId, extraA1.userId, 'STAFF');
    await addMember(teamA.teamId, extraA2.userId, 'MANAGER');

    for (let i = 1; i <= 2; i += 1) {
      const invRes = await request(app)
        .post(`/api/v1/teams/${teamA.teamId}/invites`)
        .set('Authorization', `Bearer ${ownerA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ email: `team-a-seat-${i}-${nanoid(6)}@example.com`, role: 'STAFF' });
      expect(invRes.status).toBe(201);
    }

    // Team A rejects a 6th seat
    const fullARes = await request(app)
      .post(`/api/v1/teams/${teamA.teamId}/invites`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ email: `team-a-overflow-${nanoid(6)}@example.com`, role: 'STAFF' });
    expect(fullARes.status).toBe(409);
    expect(fullARes.body.error.code).toBe('SEAT_LIMIT_REACHED');

    // Team B still has 1 of 5 seats used (Owner B only) and accepts 4 invites cleanly
    for (let i = 1; i <= TEAM_ENTRY_PLAN_SEAT_LIMIT - 1; i += 1) {
      const invBRes = await request(app)
        .post(`/api/v1/teams/${teamB.teamId}/invites`)
        .set('Authorization', `Bearer ${ownerB.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ email: `team-b-seat-${i}-${nanoid(6)}@example.com`, role: 'STAFF' });
      expect(invBRes.status).toBe(201);
    }

    // Only on Team B's own 6th seat does Team B hit SEAT_LIMIT_REACHED
    const fullBRes = await request(app)
      .post(`/api/v1/teams/${teamB.teamId}/invites`)
      .set('Authorization', `Bearer ${ownerB.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ email: `team-b-overflow-${nanoid(6)}@example.com`, role: 'STAFF' });
    expect(fullBRes.status).toBe(409);
    expect(fullBRes.body.error.code).toBe('SEAT_LIMIT_REACHED');
  });

  it('isolates shifts across teams on different shards (PATCH/DELETE cross-team shiftId -> 404, GET never leaks other team shifts)', async () => {
    const ownerA = await createVerifiedUser('iso-shift-owner-a');
    const ownerB = await createVerifiedUser('iso-shift-owner-b');

    const teamA = await createTeam({ name: 'Shift Shard0 Cafe', ownerId: ownerA.userId, shardIndex: 0 });
    const teamB = await createTeam({ name: 'Shift Shard1 Bakery', ownerId: ownerB.userId, shardIndex: 1 });
    // Even when ownerA is also a member of Team B, queries on Team A never expose Team B shifts
    await addMember(teamB.teamId, ownerA.userId, 'MANAGER');

    const createARes = await request(app)
      .post(`/api/v1/teams/${teamA.teamId}/shifts`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({
        title: 'Team A Barista',
        startsAt: '2026-12-08T08:00:00.000Z',
        endsAt: '2026-12-08T16:00:00.000Z',
      });
    expect(createARes.status).toBe(201);

    const createBRes = await request(app)
      .post(`/api/v1/teams/${teamB.teamId}/shifts`)
      .set('Authorization', `Bearer ${ownerB.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({
        title: 'Team B Baker',
        startsAt: '2026-12-08T06:00:00.000Z',
        endsAt: '2026-12-08T14:00:00.000Z',
      });
    expect(createBRes.status).toBe(201);
    const shiftBId = createBRes.body.data.id as string;

    // PATCH with Team B shiftId under Team A path -> 404 NOT_FOUND and Team B shift untouched
    const crossPatchRes = await request(app)
      .patch(`/api/v1/teams/${teamA.teamId}/shifts/${shiftBId}`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ title: 'Tampered Baker' });
    expect(crossPatchRes.status).toBe(404);
    expect(crossPatchRes.body.error.code).toBe('NOT_FOUND');

    // DELETE with Team B shiftId under Team A path -> 404 NOT_FOUND and Team B shift untouched
    const crossDeleteRes = await request(app)
      .delete(`/api/v1/teams/${teamA.teamId}/shifts/${shiftBId}`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(crossDeleteRes.status).toBe(404);
    expect(crossDeleteRes.body.error.code).toBe('NOT_FOUND');

    const persistedShiftB = await getShardClient(1, 'read').shift.findUnique({
      where: { id: shiftBId },
    });
    expect(persistedShiftB).not.toBeNull();
    expect(persistedShiftB?.title).toBe('Team B Baker');

    // GET /teams/:teamAId/shifts?from&to returns only Team A shifts, never Team B shifts
    const getARes = await request(app)
      .get(`/api/v1/teams/${teamA.teamId}/shifts`)
      .query({ from: '2026-12-07T00:00:00.000Z', to: '2026-12-14T00:00:00.000Z' })
      .set('Authorization', `Bearer ${ownerA.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(getARes.status).toBe(200);
    const idsA = (getARes.body.data as Array<{ id: string }>).map((s) => s.id);
    expect(idsA).toEqual([createARes.body.data.id]);
    expect(idsA).not.toContain(shiftBId);
  });

  it('isolates swap requests across teams on different shards (cross-team swapId/shiftId -> 404, Team B untouched)', async () => {
    const ownerA = await createVerifiedUser('iso-swap-owner-a');
    const ownerB = await createVerifiedUser('iso-swap-owner-b');
    const staffB = await createVerifiedUser('iso-swap-staff-b');

    const teamA = await createTeam({ name: 'Swap Shard0 Cafe', ownerId: ownerA.userId, shardIndex: 0 });
    const teamB = await createTeam({ name: 'Swap Shard1 Bakery', ownerId: ownerB.userId, shardIndex: 1 });
    await addMember(teamB.teamId, staffB.userId, 'STAFF');
    // ownerA is a Manager of Team B too, so only teamId path isolation prevents cross-team swap access
    await addMember(teamB.teamId, ownerA.userId, 'MANAGER');

    const startsAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    const endsAt = new Date(Date.now() + 56 * 60 * 60 * 1000).toISOString();

    const shiftBRes = await request(app)
      .post(`/api/v1/teams/${teamB.teamId}/shifts`)
      .set('Authorization', `Bearer ${ownerB.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({
        title: 'Team B Closing',
        startsAt,
        endsAt,
        assigneeUserId: staffB.userId,
      });
    expect(shiftBRes.status).toBe(201);
    const shiftBId = shiftBRes.body.data.id as string;

    const swapBRes = await request(app)
      .post(`/api/v1/teams/${teamB.teamId}/swaps`)
      .set('Authorization', `Bearer ${staffB.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({
        shiftId: shiftBId,
        targetUserId: ownerB.userId,
      });
    expect(swapBRes.status).toBe(201);
    const swapBId = swapBRes.body.data.id as string;

    // Cross-team POST /swaps using Team B shiftId under Team A path -> 404
    const crossCreateRes = await request(app)
      .post(`/api/v1/teams/${teamA.teamId}/swaps`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ shiftId: shiftBId, targetUserId: ownerA.userId });
    expect(crossCreateRes.status).toBe(404);
    expect(crossCreateRes.body.error.code).toBe('NOT_FOUND');

    // Cross-team approve, reject, cancel using Team B swapId under Team A path -> 404
    for (const action of ['approve', 'reject', 'cancel'] as const) {
      const actionRes = await request(app)
        .post(`/api/v1/teams/${teamA.teamId}/swaps/${swapBId}/${action}`)
        .set('Authorization', `Bearer ${ownerA.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(actionRes.status).toBe(404);
      expect(actionRes.body.error.code).toBe('NOT_FOUND');
    }

    // GET swaps on Team A never exposes Team B swaps
    const listARes = await request(app)
      .get(`/api/v1/teams/${teamA.teamId}/swaps`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(listARes.status).toBe(200);
    expect(listARes.body.data).toEqual([]);

    // Team B's swap and shift remain untouched in Shard 1
    const persistedSwapB = await getShardClient(1, 'write').swapRequest.findUnique({
      where: { id: swapBId },
    });
    expect(persistedSwapB?.status).toBe('PENDING');
    const persistedShiftB = await getShardClient(1, 'write').shift.findUnique({
      where: { id: shiftBId },
    });
    expect(persistedShiftB?.assigneeUserId).toBe(staffB.userId);
  });
});
