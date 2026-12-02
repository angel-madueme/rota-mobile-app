import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { nanoid } from 'nanoid';
import type { Transporter } from 'nodemailer';
import { app } from '../src/app.js';
import { getGlobal } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { signAccessToken } from '../src/lib/tokens.js';
import { config, DEV_JWT_ACCESS_SECRET_PLACEHOLDER } from '../src/config/env.js';
import { defaultEmailQueue, EmailJobData } from '../src/lib/email/queue.js';
import { TEAM_INITIAL_STATUS } from '../src/modules/teams/teams.constants.js';
import type { Role } from '../src/generated/global/index.js';

describe('Phase 17a: Member Role Change & Removal Tests (FR-TEAM-04, FR-PERM-01/02)', () => {
  const db = getGlobal('write');
  const redis = getRedis();
  const secret = config.JWT_ACCESS_SECRET || DEV_JWT_ACCESS_SECRET_PLACEHOLDER;

  const createdUserIds: string[] = [];
  const createdTeamIds: string[] = [];
  const trackedRedisKeys = new Set<string>();
  const originalTransporter = defaultEmailQueue.getTransporter();

  let queuedEmails: Array<{ name: string; data: EmailJobData }> = [];
  let ipCounter = 200;

  function nextTestIp(): string {
    ipCounter += 1;
    const third = Math.floor(ipCounter / 200) + 20;
    const fourth = (ipCounter % 200) + 10;
    const ip = `198.51.${third}.${fourth}`;
    trackedRedisKeys.add(`ratelimit:ip:general:${ip}`);
    return ip;
  }

  function forwardedHeader(ip: string): string {
    return `${ip}, 162.158.1.1, 10.0.1.2`;
  }

  async function createVerifiedUser(emailPrefix = 'p17a-user') {
    const userId = `usr_${nanoid(12)}`;
    const email = `${emailPrefix}-${userId.toLowerCase()}@example.com`;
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
    return { userId, email, sessionId, token };
  }

  async function createTeamWithOwner(name = 'Coastline Kitchen') {
    const owner = await createVerifiedUser('owner');
    const teamId = `team_${nanoid(12)}`;
    const ownerMembershipId = `mem_${nanoid(12)}`;

    await db.team.create({
      data: {
        id: teamId,
        name,
        timeZone: 'Europe/London',
        ownerId: owner.userId,
        status: TEAM_INITIAL_STATUS,
        shardIndex: 0,
      },
    });
    await db.membership.create({
      data: {
        id: ownerMembershipId,
        teamId,
        userId: owner.userId,
        role: 'OWNER',
      },
    });

    createdTeamIds.push(teamId);
    trackedRedisKeys.add(`ratelimit:id:invite_create_team:${teamId.toLowerCase()}`);
    return { teamId, name, owner, ownerMembershipId };
  }

  async function addMemberToTeam(teamId: string, userId: string, role: Role): Promise<string> {
    const membershipId = `mem_${nanoid(12)}`;
    await db.membership.create({
      data: {
        id: membershipId,
        teamId,
        userId,
        role,
      },
    });
    return membershipId;
  }

  function trackInviteKeys(ip: string, userId: string, teamId: string) {
    trackedRedisKeys.add(`ratelimit:ip:invite_create:${ip}`);
    trackedRedisKeys.add(`ratelimit:id:invite_create:${userId.toLowerCase()}`);
    trackedRedisKeys.add(`ratelimit:id:invite_create_team:${teamId.toLowerCase()}`);
    trackedRedisKeys.add(`ratelimit:ip:invite_accept:${ip}`);
    trackedRedisKeys.add(`ratelimit:id:invite_accept:${userId.toLowerCase()}`);
  }

  beforeAll(async () => {
    if (redis.status === 'wait') {
      await redis.connect();
    }
    const fakeTransporter = {
      sendMail: async () => ({ messageId: 'fake-p17a-msg' }),
    } as unknown as Transporter;
    defaultEmailQueue.setTransporter(fakeTransporter);
  });

  beforeEach(() => {
    queuedEmails = [];
    vi.spyOn(defaultEmailQueue, 'add').mockImplementation(async (name: string, data: EmailJobData) => {
      queuedEmails.push({ name, data });
    });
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
    if (createdTeamIds.length > 0) {
      await db.invite.deleteMany({ where: { teamId: { in: createdTeamIds } } });
      await db.membership.deleteMany({ where: { teamId: { in: createdTeamIds } } });
      await db.team.deleteMany({ where: { id: { in: createdTeamIds } } });
    }
    if (createdUserIds.length > 0) {
      await db.authSession.deleteMany({ where: { userId: { in: createdUserIds } } });
      await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  describe('Permission Matrix (FR-PERM-01, R1, R7)', () => {
    it('enforces Owner-only access across PATCH and DELETE member routes', async () => {
      const { teamId, owner } = await createTeamWithOwner('Matrix Bistro');
      const manager = await createVerifiedUser('manager');
      const staff = await createVerifiedUser('staff');
      const target = await createVerifiedUser('target');
      const outsider = await createVerifiedUser('outsider');

      await addMemberToTeam(teamId, manager.userId, 'MANAGER');
      await addMemberToTeam(teamId, staff.userId, 'STAFF');
      await addMemberToTeam(teamId, target.userId, 'STAFF');

      const ip = nextTestIp();

      // 1. Unauthenticated -> 401 UNAUTHENTICATED
      const unauthPatch = await request(app)
        .patch(`/api/v1/teams/${teamId}/members/${target.userId}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ role: 'MANAGER' });
      expect(unauthPatch.status).toBe(401);
      expect(unauthPatch.body.error.code).toBe('UNAUTHENTICATED');

      const unauthDelete = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${target.userId}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(unauthDelete.status).toBe(401);
      expect(unauthDelete.body.error.code).toBe('UNAUTHENTICATED');

      // 2. Non-member -> 404 NOT_FOUND (even with invalid body, auth+context run before body validation)
      const outsiderPatch = await request(app)
        .patch(`/api/v1/teams/${teamId}/members/${target.userId}`)
        .set('Authorization', `Bearer ${outsider.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ role: 'INVALID_ROLE' });
      expect(outsiderPatch.status).toBe(404);
      expect(outsiderPatch.body.error.code).toBe('NOT_FOUND');

      const outsiderDelete = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${target.userId}`)
        .set('Authorization', `Bearer ${outsider.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(outsiderDelete.status).toBe(404);
      expect(outsiderDelete.body.error.code).toBe('NOT_FOUND');

      // 3. Manager & Staff -> 403 FORBIDDEN (side effects do not occur)
      for (const actor of [manager, staff]) {
        const patchForbidden = await request(app)
          .patch(`/api/v1/teams/${teamId}/members/${target.userId}`)
          .set('Authorization', `Bearer ${actor.token}`)
          .set('X-Forwarded-For', forwardedHeader(ip))
          .send({ role: 'MANAGER' });
        expect(patchForbidden.status).toBe(403);
        expect(patchForbidden.body.error.code).toBe('FORBIDDEN');

        const patchInvalidBody = await request(app)
          .patch(`/api/v1/teams/${teamId}/members/${target.userId}`)
          .set('Authorization', `Bearer ${actor.token}`)
          .set('X-Forwarded-For', forwardedHeader(ip))
          .send({ role: 'OWNER', extra: true });
        expect(patchInvalidBody.status).toBe(403);
        expect(patchInvalidBody.body.error.code).toBe('FORBIDDEN');

        const deleteForbidden = await request(app)
          .delete(`/api/v1/teams/${teamId}/members/${target.userId}`)
          .set('Authorization', `Bearer ${actor.token}`)
          .set('X-Forwarded-For', forwardedHeader(ip));
        expect(deleteForbidden.status).toBe(403);
        expect(deleteForbidden.body.error.code).toBe('FORBIDDEN');
      }

      // Target membership still STAFF in DB
      const targetBeforeOwner = await db.membership.findUnique({
        where: { teamId_userId: { teamId, userId: target.userId } },
      });
      expect(targetBeforeOwner?.role).toBe('STAFF');

      // 4. Owner -> 200 OK on both role change and removal
      const ownerPatch = await request(app)
        .patch(`/api/v1/teams/${teamId}/members/${target.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ role: 'MANAGER' });
      expect(ownerPatch.status).toBe(200);
      expect(ownerPatch.body.data.membership.role).toBe('MANAGER');

      const ownerDelete = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${target.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(ownerDelete.status).toBe(200);
      expect(ownerDelete.body.data).toEqual({
        id: targetBeforeOwner!.id,
        userId: target.userId,
        removed: true,
      });
    });
  });

  describe('Cross-Team Isolation (FR-PERM-02, Rule N-05)', () => {
    it('returns 404 when Owner of Team A tries to change or remove Team B members, and when a Team B ID is used on Team A', async () => {
      const teamA = await createTeamWithOwner('Alpha Grill');
      const teamB = await createTeamWithOwner('Beta Cafe');
      const teamBStaff = await createVerifiedUser('beta-staff');
      const teamBStaffMembershipId = await addMemberToTeam(teamB.teamId, teamBStaff.userId, 'STAFF');
      const ip = nextTestIp();

      // Team A Owner calling Team B route directly -> 404 NOT_FOUND
      const crossTeamPatch = await request(app)
        .patch(`/api/v1/teams/${teamB.teamId}/members/${teamBStaff.userId}`)
        .set('Authorization', `Bearer ${teamA.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ role: 'MANAGER' });
      expect(crossTeamPatch.status).toBe(404);
      expect(crossTeamPatch.body.error.code).toBe('NOT_FOUND');

      const crossTeamDelete = await request(app)
        .delete(`/api/v1/teams/${teamB.teamId}/members/${teamBStaff.userId}`)
        .set('Authorization', `Bearer ${teamA.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(crossTeamDelete.status).toBe(404);
      expect(crossTeamDelete.body.error.code).toBe('NOT_FOUND');

      // Team B member userId AND Team B membership id used on Team A route -> 404 NOT_FOUND
      for (const foreignId of [teamBStaff.userId, teamBStaffMembershipId, teamB.owner.userId]) {
        const patchForeign = await request(app)
          .patch(`/api/v1/teams/${teamA.teamId}/members/${foreignId}`)
          .set('Authorization', `Bearer ${teamA.owner.token}`)
          .set('X-Forwarded-For', forwardedHeader(ip))
          .send({ role: 'MANAGER' });
        expect(patchForeign.status).toBe(404);
        expect(patchForeign.body.error.code).toBe('NOT_FOUND');

        const deleteForeign = await request(app)
          .delete(`/api/v1/teams/${teamA.teamId}/members/${foreignId}`)
          .set('Authorization', `Bearer ${teamA.owner.token}`)
          .set('X-Forwarded-For', forwardedHeader(ip));
        expect(deleteForeign.status).toBe(404);
        expect(deleteForeign.body.error.code).toBe('NOT_FOUND');
      }

      // Team B staff membership remains untouched
      const betaRow = await db.membership.findUnique({
        where: { teamId_userId: { teamId: teamB.teamId, userId: teamBStaff.userId } },
      });
      expect(betaRow?.role).toBe('STAFF');
    });
  });

  describe('Role Change Rules (R2, R7, R9)', () => {
    it('promotes Staff to Manager, demotes Manager to Staff, handles same-role no-op, and updates the roster', async () => {
      const { teamId, owner } = await createTeamWithOwner('Harbour Diner');
      const member = await createVerifiedUser('member');
      const memberMembershipId = await addMemberToTeam(teamId, member.userId, 'STAFF');
      const ip = nextTestIp();

      // Staff -> Manager
      const promoteRes = await request(app)
        .patch(`/api/v1/teams/${teamId}/members/${member.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ role: 'MANAGER' });

      expect(promoteRes.status).toBe(200);
      expect(promoteRes.body.data.membership).toEqual({
        id: memberMembershipId,
        teamId,
        userId: member.userId,
        role: 'MANAGER',
        createdAt: expect.any(String),
      });

      const rosterAfterPromote = await request(app)
        .get(`/api/v1/teams/${teamId}/members`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(rosterAfterPromote.status).toBe(200);
      const promotedRow = (rosterAfterPromote.body.data as Array<{ userId: string; role: string }>).find(
        (m) => m.userId === member.userId,
      );
      expect(promotedRow?.role).toBe('MANAGER');

      // Same-role no-op: Manager -> Manager
      const noopRes = await request(app)
        .patch(`/api/v1/teams/${teamId}/members/${member.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ role: 'MANAGER' });
      expect(noopRes.status).toBe(200);
      expect(noopRes.body.data.membership.role).toBe('MANAGER');
      expect(noopRes.body.data.membership.createdAt).toBe(promoteRes.body.data.membership.createdAt);

      // Manager -> Staff
      const demoteRes = await request(app)
        .patch(`/api/v1/teams/${teamId}/members/${member.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ role: 'STAFF' });
      expect(demoteRes.status).toBe(200);
      expect(demoteRes.body.data.membership.role).toBe('STAFF');

      const rosterAfterDemote = await request(app)
        .get(`/api/v1/teams/${teamId}/members`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(rosterAfterDemote.status).toBe(200);
      const demotedRow = (rosterAfterDemote.body.data as Array<{ userId: string; role: string }>).find(
        (m) => m.userId === member.userId,
      );
      expect(demotedRow?.role).toBe('STAFF');
    });

    it('rejects setting OWNER role (400), changing Owner role (403), and invalid bodies (400)', async () => {
      const { teamId, owner } = await createTeamWithOwner('Cedar Bakery');
      const staff = await createVerifiedUser('staff');
      await addMemberToTeam(teamId, staff.userId, 'STAFF');
      const ip = nextTestIp();

      // Setting OWNER is rejected (400 VALIDATION_ERROR matching invite creation schema)
      const setOwnerRes = await request(app)
        .patch(`/api/v1/teams/${teamId}/members/${staff.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ role: 'OWNER' });
      expect(setOwnerRes.status).toBe(400);
      expect(setOwnerRes.body.error.code).toBe('VALIDATION_ERROR');

      // Invalid request bodies -> 400 VALIDATION_ERROR
      for (const badBody of [{}, { role: 'ADMIN' }, { role: 'MANAGER', extra: 'nope' }, { role: '' }]) {
        const badRes = await request(app)
          .patch(`/api/v1/teams/${teamId}/members/${staff.userId}`)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('X-Forwarded-For', forwardedHeader(ip))
          .send(badBody);
        expect(badRes.status).toBe(400);
        expect(badRes.body.error.code).toBe('VALIDATION_ERROR');
      }

      // Changing the Owner's own role -> 403 FORBIDDEN
      const selfDemoteStaff = await request(app)
        .patch(`/api/v1/teams/${teamId}/members/${owner.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ role: 'STAFF' });
      expect(selfDemoteStaff.status).toBe(403);
      expect(selfDemoteStaff.body.error.code).toBe('FORBIDDEN');

      const selfDemoteManager = await request(app)
        .patch(`/api/v1/teams/${teamId}/members/${owner.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ role: 'MANAGER' });
      expect(selfDemoteManager.status).toBe(403);
      expect(selfDemoteManager.body.error.code).toBe('FORBIDDEN');

      // Owner protection violations share a fixed message
      expect(selfDemoteStaff.body.error.message).toBe(selfDemoteManager.body.error.message);

      // DB memberships remained untouched
      const ownerRow = await db.membership.findUnique({
        where: { teamId_userId: { teamId, userId: owner.userId } },
      });
      const staffRow = await db.membership.findUnique({
        where: { teamId_userId: { teamId, userId: staff.userId } },
      });
      expect(ownerRow?.role).toBe('OWNER');
      expect(staffRow?.role).toBe('STAFF');
    });
  });

  describe('Removal, Immediate 404, Other Teams & Double Remove (R3, R5, R9)', () => {
    it('deletes only the target membership, revokes immediate team access (404), preserves user and other-team memberships, protects Owner, and returns 404 on repeat or unknown target', async () => {
      const teamA = await createTeamWithOwner('Oak Team A');
      const teamB = await createTeamWithOwner('Pine Team B');
      const sharedMember = await createVerifiedUser('shared');
      const ghostUser = await createVerifiedUser('ghost');

      const memAId = await addMemberToTeam(teamA.teamId, sharedMember.userId, 'STAFF');
      const memBId = await addMemberToTeam(teamB.teamId, sharedMember.userId, 'MANAGER');
      const ip = nextTestIp();

      // Pre-check: sharedMember can view Team A roster
      const beforeRosterA = await request(app)
        .get(`/api/v1/teams/${teamA.teamId}/members`)
        .set('Authorization', `Bearer ${sharedMember.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(beforeRosterA.status).toBe(200);

      // Owner cannot remove themselves -> 403 FORBIDDEN
      const removeOwnerRes = await request(app)
        .delete(`/api/v1/teams/${teamA.teamId}/members/${teamA.owner.userId}`)
        .set('Authorization', `Bearer ${teamA.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(removeOwnerRes.status).toBe(403);
      expect(removeOwnerRes.body.error.code).toBe('FORBIDDEN');

      // Removing someone who is not a member -> 404 NOT_FOUND
      const removeGhostRes = await request(app)
        .delete(`/api/v1/teams/${teamA.teamId}/members/${ghostUser.userId}`)
        .set('Authorization', `Bearer ${teamA.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(removeGhostRes.status).toBe(404);
      expect(removeGhostRes.body.error.code).toBe('NOT_FOUND');

      // Remove sharedMember from Team A -> 200 OK
      const removeRes = await request(app)
        .delete(`/api/v1/teams/${teamA.teamId}/members/${sharedMember.userId}`)
        .set('Authorization', `Bearer ${teamA.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(removeRes.status).toBe(200);
      expect(removeRes.body.data).toEqual({
        id: memAId,
        userId: sharedMember.userId,
        removed: true,
      });

      // Removed member's very next request to Team A's roster route (and team route) gets 404
      const afterRosterA = await request(app)
        .get(`/api/v1/teams/${teamA.teamId}/members`)
        .set('Authorization', `Bearer ${sharedMember.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(afterRosterA.status).toBe(404);
      expect(afterRosterA.body.error.code).toBe('NOT_FOUND');

      const afterTeamA = await request(app)
        .get(`/api/v1/teams/${teamA.teamId}`)
        .set('Authorization', `Bearer ${sharedMember.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(afterTeamA.status).toBe(404);
      expect(afterTeamA.body.error.code).toBe('NOT_FOUND');

      // Team A Owner roster no longer contains removed member
      const ownerRosterA = await request(app)
        .get(`/api/v1/teams/${teamA.teamId}/members`)
        .set('Authorization', `Bearer ${teamA.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(ownerRosterA.status).toBe(200);
      expect(ownerRosterA.body.data).toHaveLength(1);
      expect(ownerRosterA.body.data[0].userId).toBe(teamA.owner.userId);

      // User account, session, and Team B membership remain completely intact
      const userInDb = await db.user.findUnique({ where: { id: sharedMember.userId } });
      expect(userInDb).not.toBeNull();
      const meRes = await request(app)
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${sharedMember.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(meRes.status).toBe(200);
      expect(meRes.body.data.memberships).toHaveLength(1);
      expect(meRes.body.data.memberships[0].id).toBe(memBId);
      expect(meRes.body.data.memberships[0].teamId).toBe(teamB.teamId);

      const afterRosterB = await request(app)
        .get(`/api/v1/teams/${teamB.teamId}/members`)
        .set('Authorization', `Bearer ${sharedMember.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(afterRosterB.status).toBe(200);

      // Removing the same person twice -> 404 NOT_FOUND
      const doubleRemoveRes = await request(app)
        .delete(`/api/v1/teams/${teamA.teamId}/members/${sharedMember.userId}`)
        .set('Authorization', `Bearer ${teamA.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(doubleRemoveRes.status).toBe(404);
      expect(doubleRemoveRes.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('Seats, Pending Invites, and Re-Invite / Re-Accept (R4, R5)', () => {
    it('frees a seat immediately on removal (5/5 -> remove -> invite succeeds), preserves pending invites, and lets a removed member accept a new invite', async () => {
      const { teamId, owner } = await createTeamWithOwner('Seat & Reinvite Bistro');
      const m1 = await createVerifiedUser('m1');
      const m2 = await createVerifiedUser('m2');
      const m3 = await createVerifiedUser('m3');
      await addMemberToTeam(teamId, m1.userId, 'MANAGER');
      await addMemberToTeam(teamId, m2.userId, 'STAFF');
      await addMemberToTeam(teamId, m3.userId, 'STAFF');

      const ip = nextTestIp();
      trackInviteKeys(ip, owner.userId, teamId);

      // Add 1 pending invite so 5/5 seats are used (Owner + m1 + m2 + m3 + 1 pending)
      const pendingEmail = `pending-${nanoid(8).toLowerCase()}@example.com`;
      const inv1 = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: pendingEmail, role: 'STAFF' });
      expect(inv1.status).toBe(201);

      // Team is full (5/5) -> 6th invite rejected with 409 SEAT_LIMIT_REACHED
      const blockedInvite = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'sixth@example.com', role: 'STAFF' });
      expect(blockedInvite.status).toBe(409);
      expect(blockedInvite.body.error.code).toBe('SEAT_LIMIT_REACHED');

      // Change m1's role -> pending invite stays in place
      const roleRes = await request(app)
        .patch(`/api/v1/teams/${teamId}/members/${m1.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ role: 'STAFF' });
      expect(roleRes.status).toBe(200);

      // Remove m3 -> frees 1 seat immediately and leaves pending invite intact
      const removeM3Res = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${m3.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(removeM3Res.status).toBe(200);

      const pendingAfterChanges = await request(app)
        .get(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(pendingAfterChanges.status).toBe(200);
      expect(pendingAfterChanges.body.data).toHaveLength(1);
      expect(pendingAfterChanges.body.data[0].id).toBe(inv1.body.data.id);
      expect(pendingAfterChanges.body.data[0].email).toBe(pendingEmail);

      // Seat is free: inviting the removed member (m3) again succeeds (201)
      const queueBefore = queuedEmails.length;
      const reinviteRes = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: m3.email, role: 'MANAGER' });
      expect(reinviteRes.status).toBe(201);
      expect(reinviteRes.body.data.role).toBe('MANAGER');
      expect(queuedEmails.length).toBe(queueBefore + 1);
      const rawInviteToken = queuedEmails[queuedEmails.length - 1].data.token;

      // Removed member can accept the new invite and re-enters the team as MANAGER
      trackInviteKeys(ip, m3.userId, teamId);
      const acceptRes = await request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${m3.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ token: rawInviteToken });
      expect(acceptRes.status).toBe(200);
      expect(acceptRes.body.data.membership.userId).toBe(m3.userId);
      expect(acceptRes.body.data.membership.role).toBe('MANAGER');

      const restoredRoster = await request(app)
        .get(`/api/v1/teams/${teamId}/members`)
        .set('Authorization', `Bearer ${m3.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(restoredRoster.status).toBe(200);
    });
  });

  describe('Concurrency and Per-User Rate Limit (R6, R8)', () => {
    it('rejects simultaneous Owner demotion or removal requests consistently across repeated runs', async () => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const { teamId, owner } = await createTeamWithOwner(`OwnerRace-${attempt}`);
        const ip = nextTestIp();

        const [demoteA, demoteB] = await Promise.all([
          request(app)
            .patch(`/api/v1/teams/${teamId}/members/${owner.userId}`)
            .set('Authorization', `Bearer ${owner.token}`)
            .set('X-Forwarded-For', forwardedHeader(ip))
            .send({ role: 'STAFF' }),
          request(app)
            .patch(`/api/v1/teams/${teamId}/members/${owner.userId}`)
            .set('Authorization', `Bearer ${owner.token}`)
            .set('X-Forwarded-For', forwardedHeader(ip))
            .send({ role: 'MANAGER' }),
        ]);

        expect(demoteA.status).toBe(403);
        expect(demoteB.status).toBe(403);
        expect(demoteA.body.error.code).toBe('FORBIDDEN');
        expect(demoteB.body.error.code).toBe('FORBIDDEN');

        const [removeA, removeB] = await Promise.all([
          request(app)
            .delete(`/api/v1/teams/${teamId}/members/${owner.userId}`)
            .set('Authorization', `Bearer ${owner.token}`)
            .set('X-Forwarded-For', forwardedHeader(ip)),
          request(app)
            .delete(`/api/v1/teams/${teamId}/members/${owner.userId}`)
            .set('Authorization', `Bearer ${owner.token}`)
            .set('X-Forwarded-For', forwardedHeader(ip)),
        ]);

        expect(removeA.status).toBe(403);
        expect(removeB.status).toBe(403);
        expect(removeA.body.error.code).toBe('FORBIDDEN');
        expect(removeB.body.error.code).toBe('FORBIDDEN');

        const ownerMemberships = await db.membership.findMany({
          where: { teamId, role: 'OWNER' },
        });
        expect(ownerMemberships).toHaveLength(1);
        expect(ownerMemberships[0].userId).toBe(owner.userId);
      }
    });

    it('serializes simultaneous role changes on the same member to one consistent final role', async () => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const { teamId, owner } = await createTeamWithOwner(`RoleRace-${attempt}`);
        const target = await createVerifiedUser(`role-target-${attempt}`);
        await addMemberToTeam(teamId, target.userId, 'STAFF');
        const ip = nextTestIp();

        const [resToManager, resToStaff] = await Promise.all([
          request(app)
            .patch(`/api/v1/teams/${teamId}/members/${target.userId}`)
            .set('Authorization', `Bearer ${owner.token}`)
            .set('X-Forwarded-For', forwardedHeader(ip))
            .send({ role: 'MANAGER' }),
          request(app)
            .patch(`/api/v1/teams/${teamId}/members/${target.userId}`)
            .set('Authorization', `Bearer ${owner.token}`)
            .set('X-Forwarded-For', forwardedHeader(ip))
            .send({ role: 'STAFF' }),
        ]);

        expect(resToManager.status).toBe(200);
        expect(resToStaff.status).toBe(200);

        const finalRow = await db.membership.findUnique({
          where: { teamId_userId: { teamId, userId: target.userId } },
        });
        expect(finalRow).not.toBeNull();
        expect(['MANAGER', 'STAFF']).toContain(finalRow!.role);

        const rosterRes = await request(app)
          .get(`/api/v1/teams/${teamId}/members`)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('X-Forwarded-For', forwardedHeader(ip));
        expect(rosterRes.status).toBe(200);
        const rosterMember = (rosterRes.body.data as Array<{ userId: string; role: string }>).find(
          (m) => m.userId === target.userId,
        );
        expect(rosterMember?.role).toBe(finalRow!.role);

        const owners = await db.membership.findMany({ where: { teamId, role: 'OWNER' } });
        expect(owners).toHaveLength(1);
      }
    });

    it('serializes simultaneous removals of the same non-owner member into [200, 404]', async () => {
      const { teamId, owner } = await createTeamWithOwner('DoubleRemoveRace');
      const target = await createVerifiedUser('double-target');
      await addMemberToTeam(teamId, target.userId, 'STAFF');
      const ip = nextTestIp();

      const [resA, resB] = await Promise.all([
        request(app)
          .delete(`/api/v1/teams/${teamId}/members/${target.userId}`)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('X-Forwarded-For', forwardedHeader(ip)),
        request(app)
          .delete(`/api/v1/teams/${teamId}/members/${target.userId}`)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('X-Forwarded-For', forwardedHeader(ip)),
      ]);

      expect([resA.status, resB.status].sort((a, b) => a - b)).toEqual([200, 404]);
      const finalRow = await db.membership.findUnique({
        where: { teamId_userId: { teamId, userId: target.userId } },
      });
      expect(finalRow).toBeNull();
    });

    it('applies standard 600/min per-user rate limit on authenticated member mutations', async () => {
      const { teamId, owner } = await createTeamWithOwner('RateLimitMembers');
      const target = await createVerifiedUser('rate-target');
      await addMemberToTeam(teamId, target.userId, 'STAFF');
      const ip = nextTestIp();

      const userKey = `ratelimit:id:user:${owner.userId.toLowerCase()}`;
      await redis.set(userKey, '599', 'EX', 60);

      const allowedRes = await request(app)
        .patch(`/api/v1/teams/${teamId}/members/${target.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ role: 'MANAGER' });
      expect(allowedRes.status).toBe(200);

      const blockedRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${target.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip));
      expect(blockedRes.status).toBe(429);
      expect(blockedRes.body.error.code).toBe('RATE_LIMITED');
      expect(Number(blockedRes.headers['retry-after'])).toBeGreaterThan(0);
    });
  });
});
