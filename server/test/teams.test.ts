import { describe, it, expect, afterAll, vi } from 'vitest';
import request from 'supertest';
import { nanoid } from 'nanoid';
import { app } from '../src/app.js';
import { getGlobal, getShardClient } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { signAccessToken } from '../src/lib/tokens.js';
import { config, DEV_JWT_ACCESS_SECRET_PLACEHOLDER } from '../src/config/env.js';
import { TEAM_INITIAL_STATUS } from '../src/modules/teams/teams.constants.js';

describe('Milestone 2 Server Core: Teams, Roles, and Isolation Tests', () => {
  const db = getGlobal('write');
  const redis = getRedis();
  const secret = config.JWT_ACCESS_SECRET || DEV_JWT_ACCESS_SECRET_PLACEHOLDER;

  const testUserIds: string[] = [];
  const testTeamIds: string[] = [];

  async function createTestUser(options: { emailVerified?: boolean } = {}) {
    const userId = `usr_${nanoid(12)}`;
    const email = `test-${userId}@example.com`;
    const sessionId = `ses_${nanoid(12)}`;
    const familyId = `fam_${nanoid(12)}`;

    await db.user.create({
      data: {
        id: userId,
        email,
        emailVerifiedAt: options.emailVerified !== false ? new Date() : null,
      },
    });

    await db.authSession.create({
      data: {
        id: sessionId,
        userId,
        familyId,
      },
    });

    testUserIds.push(userId);
    const token = signAccessToken({ sub: userId, sid: sessionId }, secret);
    return { userId, email, sessionId, token };
  }

  afterAll(async () => {
    // Clean up created test data
    if (testTeamIds.length > 0) {
      await db.membership.deleteMany({ where: { teamId: { in: testTeamIds } } });
      await db.team.deleteMany({ where: { id: { in: testTeamIds } } });
    }
    if (testUserIds.length > 0) {
      await redis.del(...testUserIds.map((id) => `ratelimit:id:user:${id.toLowerCase()}`));
      await db.authSession.deleteMany({ where: { userId: { in: testUserIds } } });
      await db.user.deleteMany({ where: { id: { in: testUserIds } } });
    }
  });

  describe('Team Creation (FR-TEAM-01, FR-AUTH-07, Decision 1)', () => {
    it('creates team and OWNER membership atomically, stores shard index and ACTIVE status, and writes nothing to shards', async () => {
      const user = await createTestUser({ emailVerified: true });

      const res = await request(app)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${user.token}`)
        .send({
          name: 'Harbour Street Café',
          timeZone: 'Europe/London',
        });

      expect(res.status).toBe(201);
      expect(res.body.data).toBeDefined();
      expect(res.body.data.name).toBe('Harbour Street Café');
      expect(res.body.data.timeZone).toBe('Europe/London');
      expect(res.body.data.role).toBe('OWNER');
      expect(res.body.data.status).toBe(TEAM_INITIAL_STATUS);
      expect(res.body.data.status).toBe('ACTIVE');

      const teamId = res.body.data.id;
      testTeamIds.push(teamId);

      // Verify global DB state
      const teamInDb = await db.team.findUnique({ where: { id: teamId } });
      expect(teamInDb).not.toBeNull();
      expect(teamInDb?.ownerId).toBe(user.userId);
      expect(teamInDb?.status).toBe(TEAM_INITIAL_STATUS);
      expect([0, 1]).toContain(teamInDb?.shardIndex);

      const membership = await db.membership.findUnique({
        where: { teamId_userId: { teamId, userId: user.userId } },
      });
      expect(membership).not.toBeNull();
      expect(membership?.role).toBe('OWNER');

      // Verify zero shard writes occurred
      const shard0 = getShardClient(0, 'write');
      const shard1 = getShardClient(1, 'write');
      const shiftsShard0 = await shard0.shift.count({ where: { teamId } });
      const shiftsShard1 = await shard1.shift.count({ where: { teamId } });
      expect(shiftsShard0).toBe(0);
      expect(shiftsShard1).toBe(0);
    });

    it('rejects team creation from an unverified user with 403 EMAIL_NOT_VERIFIED', async () => {
      const unverifiedUser = await createTestUser({ emailVerified: false });

      const res = await request(app)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${unverifiedUser.token}`)
        .send({
          name: 'Unverified Team',
          timeZone: 'Africa/Lagos',
        });

      expect(res.status).toBe(403);
      expect(res.body.error).toBeDefined();
      expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    });

    it('validates team input with Zod and rejects invalid inputs with 400 VALIDATION_ERROR', async () => {
      const user = await createTestUser({ emailVerified: true });

      // Name too short (< 2 characters)
      const resShort = await request(app)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${user.token}`)
        .send({ name: 'A', timeZone: 'UTC' });
      expect(resShort.status).toBe(400);
      expect(resShort.body.error.code).toBe('VALIDATION_ERROR');

      // Name too long (> 60 characters)
      const resLong = await request(app)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${user.token}`)
        .send({ name: 'A'.repeat(61), timeZone: 'UTC' });
      expect(resLong.status).toBe(400);
      expect(resLong.body.error.code).toBe('VALIDATION_ERROR');

      // Invalid IANA time zone
      const resBadTz = await request(app)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${user.token}`)
        .send({ name: 'Valid Team', timeZone: 'Mars/Phobos' });
      expect(resBadTz.status).toBe(400);
      expect(resBadTz.body.error.code).toBe('VALIDATION_ERROR');

      // Unknown fields rejected (.strict())
      const resExtra = await request(app)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${user.token}`)
        .send({ name: 'Valid Team', timeZone: 'UTC', extraField: 'malicious' });
      expect(resExtra.status).toBe(400);
      expect(resExtra.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('User Profile and Memberships (GET /api/v1/me)', () => {
    it('returns user profile and all team memberships with team details', async () => {
      const user = await createTestUser({ emailVerified: true });

      // Create two teams for this user
      const res1 = await request(app)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${user.token}`)
        .send({ name: 'Team One', timeZone: 'UTC' });
      testTeamIds.push(res1.body.data.id);

      const res2 = await request(app)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${user.token}`)
        .send({ name: 'Team Two', timeZone: 'America/New_York' });
      testTeamIds.push(res2.body.data.id);

      const meRes = await request(app)
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${user.token}`);

      expect(meRes.status).toBe(200);
      expect(meRes.body.data).toBeDefined();
      expect(meRes.body.data.user.id).toBe(user.userId);
      expect(meRes.body.data.user.email).toBe(user.email);
      expect(meRes.body.data.memberships).toHaveLength(2);

      const teamNames = meRes.body.data.memberships.map(
        (m: { team: { name: string } }) => m.team.name,
      );
      expect(teamNames).toContain('Team One');
      expect(teamNames).toContain('Team Two');
    });

    it('rejects unauthenticated requests with 401 UNAUTHENTICATED', async () => {
      const res = await request(app).get('/api/v1/me');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });

    it('enforces perUserRateLimit (600/min, 601st returns 429 RATE_LIMITED with Retry-After) on GET /api/v1/me', async () => {
      const user = await createTestUser({ emailVerified: true });
      const key = `ratelimit:id:user:${user.userId.toLowerCase()}`;

      await redis.set(key, '599', 'EX', 60);

      const okRes = await request(app)
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${user.token}`);
      expect(okRes.status).toBe(200);
      expect(await redis.get(key)).toBe('600');

      const limitedRes = await request(app)
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${user.token}`);
      expect(limitedRes.status).toBe(429);
      expect(limitedRes.body).toEqual({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests for this account. Please try again later.',
        },
      });
      expect(Number(limitedRes.headers['retry-after'])).toBeGreaterThan(0);
    });

    it('fails open on GET /api/v1/me when Redis is unavailable', async () => {
      const user = await createTestUser({ emailVerified: true });
      const evalSpy = vi.spyOn(redis, 'eval').mockRejectedValue(new Error('Redis unavailable'));

      try {
        const res = await request(app)
          .get('/api/v1/me')
          .set('Authorization', `Bearer ${user.token}`);
        expect(res.status).toBe(200);
        expect(res.body.data.user.id).toBe(user.userId);
      } finally {
        evalSpy.mockRestore();
      }
    });
  });

  describe('Two-Team Isolation (FR-PERM-02, Rule N-05)', () => {
    it('returns 404 NOT_FOUND across boundary when user A requests team B routes', async () => {
      const userA = await createTestUser({ emailVerified: true });
      const userB = await createTestUser({ emailVerified: true });

      const teamARes = await request(app)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${userA.token}`)
        .send({ name: 'Team A', timeZone: 'UTC' });
      const teamAId = teamARes.body.data.id;
      testTeamIds.push(teamAId);

      const teamBRes = await request(app)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${userB.token}`)
        .send({ name: 'Team B', timeZone: 'UTC' });
      const teamBId = teamBRes.body.data.id;
      testTeamIds.push(teamBId);

      // User A attempts to view Team B: 404 NOT_FOUND
      const getRes = await request(app)
        .get(`/api/v1/teams/${teamBId}`)
        .set('Authorization', `Bearer ${userA.token}`);
      expect(getRes.status).toBe(404);
      expect(getRes.body.error.code).toBe('NOT_FOUND');

      // User A attempts to edit Team B: 404 NOT_FOUND
      const patchRes = await request(app)
        .patch(`/api/v1/teams/${teamBId}`)
        .set('Authorization', `Bearer ${userA.token}`)
        .send({ name: 'Renamed by A' });
      expect(patchRes.status).toBe(404);
      expect(patchRes.body.error.code).toBe('NOT_FOUND');

      // User A attempts to view Team B members: 404 NOT_FOUND
      const membersRes = await request(app)
        .get(`/api/v1/teams/${teamBId}/members`)
        .set('Authorization', `Bearer ${userA.token}`);
      expect(membersRes.status).toBe(404);
      expect(membersRes.body.error.code).toBe('NOT_FOUND');
    });

    it('returns 404 NOT_FOUND on all team routes for non-members', async () => {
      const owner = await createTestUser({ emailVerified: true });
      const nonMember = await createTestUser({ emailVerified: true });

      const teamRes = await request(app)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ name: 'Private Team', timeZone: 'UTC' });
      const teamId = teamRes.body.data.id;
      testTeamIds.push(teamId);

      const r1 = await request(app)
        .get(`/api/v1/teams/${teamId}`)
        .set('Authorization', `Bearer ${nonMember.token}`);
      expect(r1.status).toBe(404);
      expect(r1.body.error.code).toBe('NOT_FOUND');

      const r2 = await request(app)
        .patch(`/api/v1/teams/${teamId}`)
        .set('Authorization', `Bearer ${nonMember.token}`)
        .send({ name: 'Attack' });
      expect(r2.status).toBe(404);
      expect(r2.body.error.code).toBe('NOT_FOUND');

      const r3 = await request(app)
        .get(`/api/v1/teams/${teamId}/members`)
        .set('Authorization', `Bearer ${nonMember.token}`);
      expect(r3.status).toBe(404);
      expect(r3.body.error.code).toBe('NOT_FOUND');
    });

    it('returns 404 NOT_FOUND on member role change and removal routes across teams and for non-members', async () => {
      const ownerA = await createTestUser({ emailVerified: true });
      const ownerB = await createTestUser({ emailVerified: true });
      const memberB = await createTestUser({ emailVerified: true });
      const nonMember = await createTestUser({ emailVerified: true });

      const teamARes = await request(app)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${ownerA.token}`)
        .send({ name: 'Iso Team A', timeZone: 'UTC' });
      const teamAId = teamARes.body.data.id;
      testTeamIds.push(teamAId);

      const teamBRes = await request(app)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${ownerB.token}`)
        .send({ name: 'Iso Team B', timeZone: 'UTC' });
      const teamBId = teamBRes.body.data.id;
      testTeamIds.push(teamBId);

      await db.membership.create({
        data: { id: nanoid(), teamId: teamBId, userId: memberB.userId, role: 'STAFF' },
      });

      const crossPatch = await request(app)
        .patch(`/api/v1/teams/${teamBId}/members/${memberB.userId}`)
        .set('Authorization', `Bearer ${ownerA.token}`)
        .send({ role: 'MANAGER' });
      expect(crossPatch.status).toBe(404);
      expect(crossPatch.body.error.code).toBe('NOT_FOUND');

      const crossDelete = await request(app)
        .delete(`/api/v1/teams/${teamBId}/members/${memberB.userId}`)
        .set('Authorization', `Bearer ${ownerA.token}`);
      expect(crossDelete.status).toBe(404);
      expect(crossDelete.body.error.code).toBe('NOT_FOUND');

      const foreignTargetPatch = await request(app)
        .patch(`/api/v1/teams/${teamAId}/members/${memberB.userId}`)
        .set('Authorization', `Bearer ${ownerA.token}`)
        .send({ role: 'MANAGER' });
      expect(foreignTargetPatch.status).toBe(404);
      expect(foreignTargetPatch.body.error.code).toBe('NOT_FOUND');

      const nonMemberPatch = await request(app)
        .patch(`/api/v1/teams/${teamBId}/members/${memberB.userId}`)
        .set('Authorization', `Bearer ${nonMember.token}`)
        .send({ role: 'MANAGER' });
      expect(nonMemberPatch.status).toBe(404);
      expect(nonMemberPatch.body.error.code).toBe('NOT_FOUND');

      const nonMemberDelete = await request(app)
        .delete(`/api/v1/teams/${teamBId}/members/${memberB.userId}`)
        .set('Authorization', `Bearer ${nonMember.token}`);
      expect(nonMemberDelete.status).toBe(404);
      expect(nonMemberDelete.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('Role Hierarchy & Permissions (FR-PERM-01, FR-SEC-01)', () => {
    it('enforces role matrix: Owner can edit team, Manager and Staff get 403 FORBIDDEN', async () => {
      const owner = await createTestUser({ emailVerified: true });
      const manager = await createTestUser({ emailVerified: true });
      const staff = await createTestUser({ emailVerified: true });

      const teamRes = await request(app)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ name: 'Role Team', timeZone: 'Europe/Paris' });
      const teamId = teamRes.body.data.id;
      testTeamIds.push(teamId);

      // Add manager and staff memberships directly in db
      await db.membership.createMany({
        data: [
          { id: nanoid(), teamId, userId: manager.userId, role: 'MANAGER' },
          { id: nanoid(), teamId, userId: staff.userId, role: 'STAFF' },
        ],
      });

      // 1. GET team details: all roles allowed
      const oGet = await request(app)
        .get(`/api/v1/teams/${teamId}`)
        .set('Authorization', `Bearer ${owner.token}`);
      expect(oGet.status).toBe(200);

      const mGet = await request(app)
        .get(`/api/v1/teams/${teamId}`)
        .set('Authorization', `Bearer ${manager.token}`);
      expect(mGet.status).toBe(200);

      const sGet = await request(app)
        .get(`/api/v1/teams/${teamId}`)
        .set('Authorization', `Bearer ${staff.token}`);
      expect(sGet.status).toBe(200);

      // 2. GET members roster: all roles allowed
      const oRoster = await request(app)
        .get(`/api/v1/teams/${teamId}/members`)
        .set('Authorization', `Bearer ${owner.token}`);
      expect(oRoster.status).toBe(200);
      expect(oRoster.body.data).toHaveLength(3);

      const mRoster = await request(app)
        .get(`/api/v1/teams/${teamId}/members`)
        .set('Authorization', `Bearer ${manager.token}`);
      expect(mRoster.status).toBe(200);

      const sRoster = await request(app)
        .get(`/api/v1/teams/${teamId}/members`)
        .set('Authorization', `Bearer ${staff.token}`);
      expect(sRoster.status).toBe(200);

      // 3. PATCH team: Owner allowed, Manager and Staff get 403 FORBIDDEN
      const sPatch = await request(app)
        .patch(`/api/v1/teams/${teamId}`)
        .set('Authorization', `Bearer ${staff.token}`)
        .send({ name: 'Staff Rename' });
      expect(sPatch.status).toBe(403);
      expect(sPatch.body.error.code).toBe('FORBIDDEN');

      const mPatch = await request(app)
        .patch(`/api/v1/teams/${teamId}`)
        .set('Authorization', `Bearer ${manager.token}`)
        .send({ name: 'Manager Rename' });
      expect(mPatch.status).toBe(403);
      expect(mPatch.body.error.code).toBe('FORBIDDEN');

      const oPatch = await request(app)
        .patch(`/api/v1/teams/${teamId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ name: 'Owner Updated Name', timeZone: 'Asia/Tokyo' });
      expect(oPatch.status).toBe(200);
      expect(oPatch.body.data.name).toBe('Owner Updated Name');
      expect(oPatch.body.data.timeZone).toBe('Asia/Tokyo');
    });

    it('enforces Owner-only permission matrix on member role change and removal routes', async () => {
      const owner = await createTestUser({ emailVerified: true });
      const manager = await createTestUser({ emailVerified: true });
      const staff = await createTestUser({ emailVerified: true });
      const target = await createTestUser({ emailVerified: true });

      const teamRes = await request(app)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ name: 'Member Matrix Team', timeZone: 'Europe/London' });
      const teamId = teamRes.body.data.id;
      testTeamIds.push(teamId);

      await db.membership.createMany({
        data: [
          { id: nanoid(), teamId, userId: manager.userId, role: 'MANAGER' },
          { id: nanoid(), teamId, userId: staff.userId, role: 'STAFF' },
          { id: nanoid(), teamId, userId: target.userId, role: 'STAFF' },
        ],
      });

      for (const actor of [manager, staff]) {
        const denyPatch = await request(app)
          .patch(`/api/v1/teams/${teamId}/members/${target.userId}`)
          .set('Authorization', `Bearer ${actor.token}`)
          .send({ role: 'MANAGER' });
        expect(denyPatch.status).toBe(403);
        expect(denyPatch.body.error.code).toBe('FORBIDDEN');

        const denyDelete = await request(app)
          .delete(`/api/v1/teams/${teamId}/members/${target.userId}`)
          .set('Authorization', `Bearer ${actor.token}`);
        expect(denyDelete.status).toBe(403);
        expect(denyDelete.body.error.code).toBe('FORBIDDEN');
      }

      const allowPatch = await request(app)
        .patch(`/api/v1/teams/${teamId}/members/${target.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ role: 'MANAGER' });
      expect(allowPatch.status).toBe(200);
      expect(allowPatch.body.data.membership.role).toBe('MANAGER');

      const allowDelete = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${target.userId}`)
        .set('Authorization', `Bearer ${owner.token}`);
      expect(allowDelete.status).toBe(200);
      expect(allowDelete.body.data.removed).toBe(true);
    });
  });

  describe('Primary Database Fresh Loading (FR-PERM-02, Rule N-13)', () => {
    it('re-loads membership on every request: deleting membership mid-session returns 404', async () => {
      const user = await createTestUser({ emailVerified: true });

      const teamRes = await request(app)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${user.token}`)
        .send({ name: 'Dynamic Access Team', timeZone: 'UTC' });
      const teamId = teamRes.body.data.id;
      testTeamIds.push(teamId);

      // Request 1: succeeds
      const req1 = await request(app)
        .get(`/api/v1/teams/${teamId}`)
        .set('Authorization', `Bearer ${user.token}`);
      expect(req1.status).toBe(200);

      // Remove membership directly from global DB
      await db.membership.delete({
        where: { teamId_userId: { teamId, userId: user.userId } },
      });

      // Request 2 with same token immediately gets 404 NOT_FOUND
      const req2 = await request(app)
        .get(`/api/v1/teams/${teamId}`)
        .set('Authorization', `Bearer ${user.token}`);
      expect(req2.status).toBe(404);
      expect(req2.body.error.code).toBe('NOT_FOUND');
    });
  });
});
