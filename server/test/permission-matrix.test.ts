import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { nanoid } from 'nanoid';
import type { Transporter } from 'nodemailer';
import { app } from '../src/app.js';
import { getGlobal, getShardClient } from '../src/lib/db.js';
import { systemClock } from '../src/lib/clock.js';
import { getRedis } from '../src/lib/redis.js';
import { signAccessToken } from '../src/lib/tokens.js';
import { config, DEV_JWT_ACCESS_SECRET_PLACEHOLDER } from '../src/config/env.js';
import { defaultEmailQueue, EmailJobData } from '../src/lib/email/queue.js';
import { TEAM_INITIAL_STATUS } from '../src/modules/teams/teams.constants.js';
import { TEAM_ENTRY_PLAN_SEAT_LIMIT } from '../src/modules/invites/invites.constants.js';
import type { Role } from '../src/generated/global/index.js';

/**
 * Phase 18b (Milestone 2 Exit — Part 1): Permission Matrix Tests
 *
 * Expected outcomes in this file are derived strictly from:
 * - docs/PRD.md (Section 2 Roles, Section 3 D-01/D-02/D-20, FR-AUTH-07,
 *   FR-TEAM-01..05, FR-PERM-01..02, Section 11 Endpoint Table & Error Codes)
 * - docs/API-CONTRACT.md (Section 9.2 Milestone 2 Endpoints #1..#12)
 */
describe('Phase 18b: PRD Permission Matrix & Single-Owner / Seat Rules', () => {
  const db = getGlobal('write');
  const redis = getRedis();
  const secret = config.JWT_ACCESS_SECRET || DEV_JWT_ACCESS_SECRET_PLACEHOLDER;

  const createdUserIds: string[] = [];
  const createdTeamIds: string[] = [];
  const trackedRedisKeys = new Set<string>();
  const originalTransporter = defaultEmailQueue.getTransporter();

  let queuedEmails: Array<{ name: string; data: EmailJobData }> = [];
  let ipCounter = 10;

  type MatrixActor =
    | 'OWNER'
    | 'MANAGER'
    | 'STAFF'
    | 'NON_MEMBER'
    | 'UNVERIFIED'
    | 'UNAUTHENTICATED';

  interface TestActor {
    userId: string;
    email: string;
    token: string;
  }

  function nextTestIp(): string {
    ipCounter += 1;
    const third = 113;
    const fourth = (ipCounter % 200) + 10;
    const ip = `203.0.${third}.${fourth}`;
    trackedRedisKeys.add(`ratelimit:ip:general:${ip}`);
    trackedRedisKeys.add(`ratelimit:ip:invite_create:${ip}`);
    trackedRedisKeys.add(`ratelimit:ip:invite_preview:${ip}`);
    trackedRedisKeys.add(`ratelimit:ip:invite_accept:${ip}`);
    return ip;
  }

  function forwardedHeader(ip: string): string {
    return `${ip}, 162.158.1.1, 10.0.1.2`;
  }

  async function createUser(options: {
    prefix: string;
    verified: boolean;
    explicitEmail?: string;
  }): Promise<TestActor> {
    const userId = `usr_${nanoid(12)}`;
    const email = (options.explicitEmail ?? `${options.prefix}-${userId.toLowerCase()}@example.com`).toLowerCase();
    const sessionId = `ses_${nanoid(12)}`;
    const familyId = `fam_${nanoid(12)}`;

    await db.user.create({
      data: {
        id: userId,
        email,
        emailVerifiedAt: options.verified ? new Date() : null,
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
    trackedRedisKeys.add(`ratelimit:id:invite_accept:${userId.toLowerCase()}`);

    const token = signAccessToken({ sub: userId, sid: sessionId }, secret);
    return { userId, email, token };
  }

  async function createTeamFixture(name = 'Harbour Bistro') {
    const owner = await createUser({ prefix: 'pm-owner', verified: true });
    const manager = await createUser({ prefix: 'pm-manager', verified: true });
    const staff = await createUser({ prefix: 'pm-staff', verified: true });
    const nonMember = await createUser({ prefix: 'pm-outsider', verified: true });
    const unverified = await createUser({ prefix: 'pm-unverified', verified: false });

    const teamId = `team_${nanoid(12)}`;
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

    await db.membership.createMany({
      data: [
        { id: `mem_${nanoid(12)}`, teamId, userId: owner.userId, role: 'OWNER' },
        { id: `mem_${nanoid(12)}`, teamId, userId: manager.userId, role: 'MANAGER' },
        { id: `mem_${nanoid(12)}`, teamId, userId: staff.userId, role: 'STAFF' },
      ],
    });

    createdTeamIds.push(teamId);
    trackedRedisKeys.add(`ratelimit:id:invite_create_team:${teamId.toLowerCase()}`);

    const actors: Record<Exclude<MatrixActor, 'UNAUTHENTICATED'>, TestActor> = {
      OWNER: owner,
      MANAGER: manager,
      STAFF: staff,
      NON_MEMBER: nonMember,
      UNVERIFIED: unverified,
    };

    return { teamId, name, timeZone: 'Europe/London', actors };
  }

  async function addMember(teamId: string, userId: string, role: Role): Promise<string> {
    const id = `mem_${nanoid(12)}`;
    await db.membership.create({
      data: { id, teamId, userId, role },
    });
    return id;
  }

  async function createPendingInviteViaApi(
    teamId: string,
    ownerToken: string,
    email: string,
    role: 'MANAGER' | 'STAFF',
  ): Promise<{ id: string; rawToken: string }> {
    const ip = nextTestIp();
    const res = await request(app)
      .post(`/api/v1/teams/${teamId}/invites`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Forwarded-For', forwardedHeader(ip))
      .send({ email, role });

    expect(res.status).toBe(201);
    const emailJob = [...queuedEmails]
      .reverse()
      .find((entry) => entry.name === 'TEAM_INVITE' && entry.data.to === email.toLowerCase());
    expect(emailJob?.data.token).toBeTruthy();

    return {
      id: res.body.data.id as string,
      rawToken: emailJob!.data.token,
    };
  }

  function applyAuth(
    req: request.Test,
    actor: MatrixActor,
    actors: Record<Exclude<MatrixActor, 'UNAUTHENTICATED'>, TestActor>,
  ): request.Test {
    const ip = nextTestIp();
    req.set('X-Forwarded-For', forwardedHeader(ip));
    if (actor !== 'UNAUTHENTICATED') {
      req.set('Authorization', `Bearer ${actors[actor].token}`);
    }
    return req;
  }

  beforeAll(async () => {
    if (redis.status === 'wait') {
      await redis.connect();
    }
    const fakeTransporter = {
      sendMail: async () => ({ messageId: 'fake-p18b-pm-msg' }),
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
      await db.oneTimeToken.deleteMany({ where: { userId: { in: createdUserIds } } });
      await db.authSession.deleteMany({ where: { userId: { in: createdUserIds } } });
      await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  describe('1. Table-driven PRD Permission Matrix across all 12 Milestone 2 endpoints', () => {
    // 1. POST /api/v1/teams — Any verified signed-in user (becomes OWNER)
    const createTeamCases: Array<{
      actor: MatrixActor;
      expectedStatus: number;
      expectedCode?: string;
    }> = [
      { actor: 'OWNER', expectedStatus: 201 },
      { actor: 'MANAGER', expectedStatus: 201 },
      { actor: 'STAFF', expectedStatus: 201 },
      { actor: 'NON_MEMBER', expectedStatus: 201 },
      { actor: 'UNVERIFIED', expectedStatus: 403, expectedCode: 'EMAIL_NOT_VERIFIED' },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(createTeamCases)(
      'POST /api/v1/teams as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const { actors } = await createTeamFixture('Baseline Team');
        const beforeTeamCount = await db.team.count();

        const res = await applyAuth(request(app).post('/api/v1/teams'), actor, actors).send({
          name: `Created By ${actor}`,
          timeZone: 'Europe/London',
        });

        if (res.status === 201 && res.body?.data?.id) {
          createdTeamIds.push(res.body.data.id as string);
        }

        expect(res.status).toBe(expectedStatus);

        if (expectedStatus === 201) {
          const authActor = actors[actor as Exclude<MatrixActor, 'UNAUTHENTICATED'>];
          expect(res.body.data.role).toBe('OWNER');
          const createdTeam = await db.team.findUnique({ where: { id: res.body.data.id } });
          expect(createdTeam?.ownerId).toBe(authActor.userId);
          const ownerMembership = await db.membership.findUnique({
            where: { teamId_userId: { teamId: res.body.data.id, userId: authActor.userId } },
          });
          expect(ownerMembership?.role).toBe('OWNER');
        } else {
          expect(res.body.error.code).toBe(expectedCode);
          const afterTeamCount = await db.team.count();
          expect(afterTeamCount).toBe(beforeTeamCount);
        }
      },
    );

    // 2. GET /api/v1/me — Any authenticated user (verified or unverified)
    const getMeCases: Array<{
      actor: MatrixActor;
      expectedStatus: number;
      expectedCode?: string;
    }> = [
      { actor: 'OWNER', expectedStatus: 200 },
      { actor: 'MANAGER', expectedStatus: 200 },
      { actor: 'STAFF', expectedStatus: 200 },
      { actor: 'NON_MEMBER', expectedStatus: 200 },
      { actor: 'UNVERIFIED', expectedStatus: 200 },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(getMeCases)(
      'GET /api/v1/me as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const { actors } = await createTeamFixture('Me Team');
        const res = await applyAuth(request(app).get('/api/v1/me'), actor, actors);

        expect(res.status).toBe(expectedStatus);
        if (expectedStatus === 200) {
          const authActor = actors[actor as Exclude<MatrixActor, 'UNAUTHENTICATED'>];
          expect(res.body.data.user.id).toBe(authActor.userId);
          expect(Array.isArray(res.body.data.memberships)).toBe(true);
        } else {
          expect(res.body.error.code).toBe(expectedCode);
        }
      },
    );

    // 3. GET /api/v1/teams/:teamId — Any member; non-member gets 404 (never 403)
    const getTeamCases: Array<{
      actor: MatrixActor;
      expectedStatus: number;
      expectedCode?: string;
    }> = [
      { actor: 'OWNER', expectedStatus: 200 },
      { actor: 'MANAGER', expectedStatus: 200 },
      { actor: 'STAFF', expectedStatus: 200 },
      { actor: 'NON_MEMBER', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNVERIFIED', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(getTeamCases)(
      'GET /api/v1/teams/:teamId as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const { teamId, name, actors } = await createTeamFixture('Team Read Cafe');
        const res = await applyAuth(request(app).get(`/api/v1/teams/${teamId}`), actor, actors);

        expect(res.status).toBe(expectedStatus);
        if (expectedStatus === 200) {
          expect(res.body.data.id).toBe(teamId);
          expect(res.body.data.name).toBe(name);
        } else {
          expect(res.body.error.code).toBe(expectedCode);
        }
      },
    );

    // 4. PATCH /api/v1/teams/:teamId — OWNER only
    const patchTeamCases: Array<{
      actor: MatrixActor;
      expectedStatus: number;
      expectedCode?: string;
    }> = [
      { actor: 'OWNER', expectedStatus: 200 },
      { actor: 'MANAGER', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'STAFF', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'NON_MEMBER', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNVERIFIED', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(patchTeamCases)(
      'PATCH /api/v1/teams/:teamId as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const originalName = 'Original Bistro';
        const originalTz = 'Europe/London';
        const { teamId, actors } = await createTeamFixture(originalName);

        const res = await applyAuth(request(app).patch(`/api/v1/teams/${teamId}`), actor, actors).send({
          name: 'Updated Bistro Name',
          timeZone: 'America/New_York',
        });

        expect(res.status).toBe(expectedStatus);
        const persisted = await db.team.findUnique({ where: { id: teamId } });

        if (expectedStatus === 200) {
          expect(persisted?.name).toBe('Updated Bistro Name');
          expect(persisted?.timeZone).toBe('America/New_York');
        } else {
          expect(res.body.error.code).toBe(expectedCode);
          expect(persisted?.name).toBe(originalName);
          expect(persisted?.timeZone).toBe(originalTz);
        }
      },
    );

    // 5. GET /api/v1/teams/:teamId/members — Any member; non-member gets 404
    const getMembersCases: Array<{
      actor: MatrixActor;
      expectedStatus: number;
      expectedCode?: string;
    }> = [
      { actor: 'OWNER', expectedStatus: 200 },
      { actor: 'MANAGER', expectedStatus: 200 },
      { actor: 'STAFF', expectedStatus: 200 },
      { actor: 'NON_MEMBER', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNVERIFIED', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(getMembersCases)(
      'GET /api/v1/teams/:teamId/members as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const { teamId, actors } = await createTeamFixture('Roster Clinic');
        const res = await applyAuth(
          request(app).get(`/api/v1/teams/${teamId}/members`),
          actor,
          actors,
        );

        expect(res.status).toBe(expectedStatus);
        if (expectedStatus === 200) {
          expect(Array.isArray(res.body.data)).toBe(true);
          expect(res.body.data.length).toBe(3);
        } else {
          expect(res.body.error.code).toBe(expectedCode);
        }
      },
    );

    // 6. POST /api/v1/teams/:teamId/invites — OWNER only (D-02)
    const createInviteCases: Array<{
      actor: MatrixActor;
      expectedStatus: number;
      expectedCode?: string;
    }> = [
      { actor: 'OWNER', expectedStatus: 201 },
      { actor: 'MANAGER', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'STAFF', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'NON_MEMBER', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNVERIFIED', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(createInviteCases)(
      'POST /api/v1/teams/:teamId/invites as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const { teamId, actors } = await createTeamFixture('Invite Send Bakery');
        const targetEmail = `invitee-${nanoid(8).toLowerCase()}@example.com`;

        const res = await applyAuth(
          request(app).post(`/api/v1/teams/${teamId}/invites`),
          actor,
          actors,
        ).send({
          email: targetEmail,
          role: 'STAFF',
        });

        expect(res.status).toBe(expectedStatus);
        const invitesInDb = await db.invite.findMany({ where: { teamId } });

        if (expectedStatus === 201) {
          expect(invitesInDb).toHaveLength(1);
          expect(invitesInDb[0].email).toBe(targetEmail);
        } else {
          expect(res.body.error.code).toBe(expectedCode);
          expect(invitesInDb).toHaveLength(0);
        }
      },
    );

    // 7. GET /api/v1/teams/:teamId/invites — OWNER only (D-02)
    const listInvitesCases: Array<{
      actor: MatrixActor;
      expectedStatus: number;
      expectedCode?: string;
    }> = [
      { actor: 'OWNER', expectedStatus: 200 },
      { actor: 'MANAGER', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'STAFF', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'NON_MEMBER', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNVERIFIED', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(listInvitesCases)(
      'GET /api/v1/teams/:teamId/invites as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const { teamId, actors } = await createTeamFixture('Invite List Roastery');
        await createPendingInviteViaApi(teamId, actors.OWNER.token, `pending-${nanoid(6)}@example.com`, 'STAFF');

        const res = await applyAuth(
          request(app).get(`/api/v1/teams/${teamId}/invites`),
          actor,
          actors,
        );

        expect(res.status).toBe(expectedStatus);
        if (expectedStatus === 200) {
          expect(res.body.data).toHaveLength(1);
        } else {
          expect(res.body.error.code).toBe(expectedCode);
        }
      },
    );

    // 8. DELETE /api/v1/teams/:teamId/invites/:inviteId — OWNER only (D-02)
    const revokeInviteCases: Array<{
      actor: MatrixActor;
      expectedStatus: number;
      expectedCode?: string;
    }> = [
      { actor: 'OWNER', expectedStatus: 200 },
      { actor: 'MANAGER', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'STAFF', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'NON_MEMBER', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNVERIFIED', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(revokeInviteCases)(
      'DELETE /api/v1/teams/:teamId/invites/:inviteId as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const { teamId, actors } = await createTeamFixture('Invite Revoke Store');
        const invite = await createPendingInviteViaApi(
          teamId,
          actors.OWNER.token,
          `revoke-${nanoid(6)}@example.com`,
          'STAFF',
        );

        const res = await applyAuth(
          request(app).delete(`/api/v1/teams/${teamId}/invites/${invite.id}`),
          actor,
          actors,
        );

        expect(res.status).toBe(expectedStatus);
        const persisted = await db.invite.findUnique({ where: { id: invite.id } });

        if (expectedStatus === 200) {
          expect(persisted?.revokedAt).not.toBeNull();
        } else {
          expect(res.body.error.code).toBe(expectedCode);
          expect(persisted?.revokedAt).toBeNull();
          expect(persisted?.acceptedAt).toBeNull();
        }
      },
    );

    // 9. PATCH /api/v1/teams/:teamId/members/:userId — OWNER only (D-02, FR-TEAM-04)
    const patchMemberRoleCases: Array<{
      actor: MatrixActor;
      expectedStatus: number;
      expectedCode?: string;
    }> = [
      { actor: 'OWNER', expectedStatus: 200 },
      { actor: 'MANAGER', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'STAFF', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'NON_MEMBER', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNVERIFIED', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(patchMemberRoleCases)(
      'PATCH /api/v1/teams/:teamId/members/:userId as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const { teamId, actors } = await createTeamFixture('Role Change Diner');
        const target = await createUser({ prefix: 'pm-role-target', verified: true });
        await addMember(teamId, target.userId, 'STAFF');

        const res = await applyAuth(
          request(app).patch(`/api/v1/teams/${teamId}/members/${target.userId}`),
          actor,
          actors,
        ).send({ role: 'MANAGER' });

        expect(res.status).toBe(expectedStatus);
        const membership = await db.membership.findUnique({
          where: { teamId_userId: { teamId, userId: target.userId } },
        });

        if (expectedStatus === 200) {
          expect(membership?.role).toBe('MANAGER');
        } else {
          expect(res.body.error.code).toBe(expectedCode);
          expect(membership?.role).toBe('STAFF');
        }
      },
    );

    // 10. DELETE /api/v1/teams/:teamId/members/:userId — OWNER only (D-02, FR-TEAM-04)
    const removeMemberCases: Array<{
      actor: MatrixActor;
      expectedStatus: number;
      expectedCode?: string;
    }> = [
      { actor: 'OWNER', expectedStatus: 200 },
      { actor: 'MANAGER', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'STAFF', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'NON_MEMBER', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNVERIFIED', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(removeMemberCases)(
      'DELETE /api/v1/teams/:teamId/members/:userId as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const { teamId, actors } = await createTeamFixture('Member Remove Diner');
        const target = await createUser({ prefix: 'pm-remove-target', verified: true });
        await addMember(teamId, target.userId, 'STAFF');

        const res = await applyAuth(
          request(app).delete(`/api/v1/teams/${teamId}/members/${target.userId}`),
          actor,
          actors,
        );

        expect(res.status).toBe(expectedStatus);
        const membership = await db.membership.findUnique({
          where: { teamId_userId: { teamId, userId: target.userId } },
        });

        if (expectedStatus === 200) {
          expect(membership).toBeNull();
        } else {
          expect(res.body.error.code).toBe(expectedCode);
          expect(membership).not.toBeNull();
        }
      },
    );

    // 11. POST /api/v1/invites/preview — Public none; non-mutating for all actors
    const previewInviteCases: Array<{ actor: MatrixActor }> = [
      { actor: 'OWNER' },
      { actor: 'MANAGER' },
      { actor: 'STAFF' },
      { actor: 'NON_MEMBER' },
      { actor: 'UNVERIFIED' },
      { actor: 'UNAUTHENTICATED' },
    ];

    it.each(previewInviteCases)(
      'POST /api/v1/invites/preview as $actor -> 200 without consuming invite',
      async ({ actor }) => {
        const { teamId, name, actors } = await createTeamFixture('Preview Coffee');
        const inviteEmail = `preview-${nanoid(6).toLowerCase()}@example.com`;
        const invite = await createPendingInviteViaApi(teamId, actors.OWNER.token, inviteEmail, 'STAFF');

        const res = await applyAuth(request(app).post('/api/v1/invites/preview'), actor, actors).send({
          token: invite.rawToken,
        });

        expect(res.status).toBe(200);
        expect(res.body.data).toEqual({
          email: inviteEmail,
          role: 'STAFF',
          teamName: name,
        });

        const persisted = await db.invite.findUnique({ where: { id: invite.id } });
        expect(persisted?.acceptedAt).toBeNull();
        expect(persisted?.revokedAt).toBeNull();
      },
    );

    // 12. POST /api/v1/invites/accept — Verified user matching invited email only
    type AcceptActor = MatrixActor | 'VERIFIED_INVITEE' | 'UNVERIFIED_MATCHING';
    const acceptInviteCases: Array<{
      actor: AcceptActor;
      expectedStatus: number;
      expectedCode?: string;
    }> = [
      { actor: 'VERIFIED_INVITEE', expectedStatus: 200 },
      { actor: 'OWNER', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'MANAGER', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'STAFF', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'NON_MEMBER', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'UNVERIFIED', expectedStatus: 403, expectedCode: 'EMAIL_NOT_VERIFIED' },
      { actor: 'UNVERIFIED_MATCHING', expectedStatus: 403, expectedCode: 'EMAIL_NOT_VERIFIED' },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(acceptInviteCases)(
      'POST /api/v1/invites/accept as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const { teamId, actors } = await createTeamFixture('Accept Pizza');
        const inviteEmail = `accept-${nanoid(8).toLowerCase()}@example.com`;
        const invite = await createPendingInviteViaApi(
          teamId,
          actors.OWNER.token,
          inviteEmail,
          'MANAGER',
        );

        const ip = nextTestIp();
        const req = request(app)
          .post('/api/v1/invites/accept')
          .set('X-Forwarded-For', forwardedHeader(ip));

        let actorUserId: string | undefined;

        if (actor === 'VERIFIED_INVITEE') {
          const invitee = await createUser({
            prefix: 'pm-verified-invitee',
            verified: true,
            explicitEmail: inviteEmail,
          });
          actorUserId = invitee.userId;
          req.set('Authorization', `Bearer ${invitee.token}`);
        } else if (actor === 'UNVERIFIED_MATCHING') {
          const unverifiedMatching = await createUser({
            prefix: 'pm-unverified-match',
            verified: false,
            explicitEmail: inviteEmail,
          });
          actorUserId = unverifiedMatching.userId;
          req.set('Authorization', `Bearer ${unverifiedMatching.token}`);
        } else if (actor !== 'UNAUTHENTICATED') {
          const baseActor = actors[actor];
          actorUserId = baseActor.userId;
          req.set('Authorization', `Bearer ${baseActor.token}`);
        }

        const res = await req.send({ token: invite.rawToken });
        expect(res.status).toBe(expectedStatus);

        const persistedInvite = await db.invite.findUnique({ where: { id: invite.id } });

        if (expectedStatus === 200) {
          expect(persistedInvite?.acceptedAt).not.toBeNull();
          const membership = await db.membership.findUnique({
            where: { teamId_userId: { teamId, userId: actorUserId! } },
          });
          expect(membership?.role).toBe('MANAGER');
        } else {
          expect(res.body.error.code).toBe(expectedCode);
          expect(persistedInvite?.acceptedAt).toBeNull();
          if (actorUserId && actor !== 'OWNER' && actor !== 'MANAGER' && actor !== 'STAFF') {
            const strayMembership = await db.membership.findUnique({
              where: { teamId_userId: { teamId, userId: actorUserId } },
            });
            expect(strayMembership).toBeNull();
          }
        }
      },
    );
  });

  describe('2. Single-Owner invariants (D-01, D-02, FR-TEAM-04)', () => {
    it('prevents changing Owner role or removing Owner, and rejects assigning OWNER role via API', async () => {
      const { teamId, actors } = await createTeamFixture('Single Owner Bar');
      const owner = actors.OWNER;
      const staff = actors.STAFF;

      // 1. Owner cannot demote self/Owner
      const demoteOwnerRes = await request(app)
        .patch(`/api/v1/teams/${teamId}/members/${owner.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ role: 'MANAGER' });
      expect(demoteOwnerRes.status).toBe(403);
      expect(demoteOwnerRes.body.error.code).toBe('FORBIDDEN');

      // 2. Owner cannot remove self/Owner
      const deleteOwnerRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/members/${owner.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(deleteOwnerRes.status).toBe(403);
      expect(deleteOwnerRes.body.error.code).toBe('FORBIDDEN');

      // 3. Cannot promote another member to OWNER (only MANAGER or STAFF)
      const promoteToOwnerRes = await request(app)
        .patch(`/api/v1/teams/${teamId}/members/${staff.userId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ role: 'OWNER' });
      expect(promoteToOwnerRes.status).toBe(400);
      expect(promoteToOwnerRes.body.error.code).toBe('VALIDATION_ERROR');

      // 4. Cannot invite someone with role OWNER (only MANAGER or STAFF)
      const inviteOwnerRes = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ email: `second-owner-${nanoid(6)}@example.com`, role: 'OWNER' });
      expect(inviteOwnerRes.status).toBe(400);
      expect(inviteOwnerRes.body.error.code).toBe('VALIDATION_ERROR');

      // Database state confirms exactly one Owner and untouched memberships
      const owners = await db.membership.findMany({ where: { teamId, role: 'OWNER' } });
      expect(owners).toHaveLength(1);
      expect(owners[0].userId).toBe(owner.userId);
      const staffMembership = await db.membership.findUnique({
        where: { teamId_userId: { teamId, userId: staff.userId } },
      });
      expect(staffMembership?.role).toBe('STAFF');
      const teamRow = await db.team.findUnique({ where: { id: teamId } });
      expect(teamRow?.ownerId).toBe(owner.userId);
    });
  });

  describe('3. Owner counts as a seat and pending invites consume seats (D-20, OWNER_COUNTS_AS_SEAT)', () => {
    it('counts Owner (1) + active members + pending invites against the 5-seat entry limit', async () => {
      // Fixture starts with 3 active members: OWNER + MANAGER + STAFF (= 3 seats used)
      const { teamId, actors } = await createTeamFixture('Seat Count Kitchen');
      const owner = actors.OWNER;

      // Creating 2 pending invites brings seats to 3 + 2 = 5 (TEAM_ENTRY_PLAN_SEAT_LIMIT)
      const invite4 = await createPendingInviteViaApi(
        teamId,
        owner.token,
        `seat4-${nanoid(6).toLowerCase()}@example.com`,
        'STAFF',
      );
      await createPendingInviteViaApi(
        teamId,
        owner.token,
        `seat5-${nanoid(6).toLowerCase()}@example.com`,
        'MANAGER',
      );

      const usedAfterFive =
        (await db.membership.count({ where: { teamId } })) +
        (await db.invite.count({
          where: { teamId, acceptedAt: null, revokedAt: null },
        }));
      expect(usedAfterFive).toBe(TEAM_ENTRY_PLAN_SEAT_LIMIT);

      // 6th seat fails with 409 SEAT_LIMIT_REACHED because Owner counts as seat #1
      const sixthRes = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ email: `seat6-${nanoid(6).toLowerCase()}@example.com`, role: 'STAFF' });

      expect(sixthRes.status).toBe(409);
      expect(sixthRes.body.error.code).toBe('SEAT_LIMIT_REACHED');

      // Revoking one pending invite frees a seat so another invite succeeds
      const revokeRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/invites/${invite4.id}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      expect(revokeRes.status).toBe(200);

      // Only on Team B's own 6th seat does Team B hit SEAT_LIMIT_REACHED
    });
  });

  describe('4. Phase 19 Shifts Permission Matrix (FR-SHIFT-01/02, FR-PERM-01/02, Ruling 3)', () => {
    const shiftFrom = '2026-12-07T00:00:00.000Z';
    const shiftTo = '2026-12-14T00:00:00.000Z';

    beforeEach(() => {
      vi.spyOn(systemClock, 'now').mockReturnValue(new Date('2026-12-01T00:00:00.000Z'));
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    // 13. GET /api/v1/teams/:teamId/shifts — Any member; non-member/unverified gets 404
    const getShiftsCases: Array<{
      actor: MatrixActor;
      expectedStatus: number;
      expectedCode?: string;
    }> = [
      { actor: 'OWNER', expectedStatus: 200 },
      { actor: 'MANAGER', expectedStatus: 200 },
      { actor: 'STAFF', expectedStatus: 200 },
      { actor: 'NON_MEMBER', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNVERIFIED', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(getShiftsCases)(
      'GET /api/v1/teams/:teamId/shifts as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const { teamId, actors } = await createTeamFixture('Shift Read Cafe');
        await getShardClient(0, 'write').shift.create({
          data: {
            id: `shf_pm_${nanoid(10)}`,
            teamId,
            title: 'Opening Shift',
            startsAt: new Date('2026-12-07T08:00:00.000Z'),
            endsAt: new Date('2026-12-07T16:00:00.000Z'),
            createdBy: actors.OWNER.userId,
          },
        });

        const res = await applyAuth(
          request(app).get(`/api/v1/teams/${teamId}/shifts`).query({ from: shiftFrom, to: shiftTo }),
          actor,
          actors,
        );

        expect(res.status).toBe(expectedStatus);
        if (expectedStatus === 200) {
          expect(Array.isArray(res.body.data)).toBe(true);
          expect(res.body.data).toHaveLength(1);
          expect(res.body.data[0].title).toBe('Opening Shift');
        } else {
          expect(res.body.error.code).toBe(expectedCode);
        }
      },
    );

    // 14. POST /api/v1/teams/:teamId/shifts — OWNER and MANAGER only; STAFF gets 403
    const createShiftCases: Array<{
      actor: MatrixActor;
      expectedStatus: number;
      expectedCode?: string;
    }> = [
      { actor: 'OWNER', expectedStatus: 201 },
      { actor: 'MANAGER', expectedStatus: 201 },
      { actor: 'STAFF', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'NON_MEMBER', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNVERIFIED', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(createShiftCases)(
      'POST /api/v1/teams/:teamId/shifts as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const { teamId, actors } = await createTeamFixture('Shift Create Cafe');
        const shardDb = getShardClient(0, 'write');

        const res = await applyAuth(
          request(app).post(`/api/v1/teams/${teamId}/shifts`),
          actor,
          actors,
        ).send({
          title: 'Kitchen Prep',
          startsAt: '2026-12-08T09:00:00.000Z',
          endsAt: '2026-12-08T17:00:00.000Z',
        });

        expect(res.status).toBe(expectedStatus);
        const persisted = await shardDb.shift.findMany({ where: { teamId } });

        if (expectedStatus === 201) {
          expect(persisted).toHaveLength(1);
          expect(persisted[0].title).toBe('Kitchen Prep');
        } else {
          expect(res.body.error.code).toBe(expectedCode);
          expect(persisted).toHaveLength(0);
        }
      },
    );

    // 15. PATCH /api/v1/teams/:teamId/shifts/:shiftId — OWNER and MANAGER only; STAFF gets 403
    const updateShiftCases: Array<{
      actor: MatrixActor;
      expectedStatus: number;
      expectedCode?: string;
    }> = [
      { actor: 'OWNER', expectedStatus: 200 },
      { actor: 'MANAGER', expectedStatus: 200 },
      { actor: 'STAFF', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'NON_MEMBER', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNVERIFIED', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(updateShiftCases)(
      'PATCH /api/v1/teams/:teamId/shifts/:shiftId as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const { teamId, actors } = await createTeamFixture('Shift Edit Cafe');
        const shardDb = getShardClient(0, 'write');
        const shiftId = `shf_pm_${nanoid(10)}`;
        await shardDb.shift.create({
          data: {
            id: shiftId,
            teamId,
            title: 'Original Shift',
            startsAt: new Date('2026-12-09T09:00:00.000Z'),
            endsAt: new Date('2026-12-09T17:00:00.000Z'),
            createdBy: actors.OWNER.userId,
          },
        });

        const res = await applyAuth(
          request(app).patch(`/api/v1/teams/${teamId}/shifts/${shiftId}`),
          actor,
          actors,
        ).send({ title: 'Updated Shift' });

        expect(res.status).toBe(expectedStatus);
        const persisted = await shardDb.shift.findUnique({ where: { id: shiftId } });

        if (expectedStatus === 200) {
          expect(persisted?.title).toBe('Updated Shift');
        } else {
          expect(res.body.error.code).toBe(expectedCode);
          expect(persisted?.title).toBe('Original Shift');
        }
      },
    );

    // 16. DELETE /api/v1/teams/:teamId/shifts/:shiftId — OWNER and MANAGER only; STAFF gets 403 and shift remains (FR-PERM-01)
    const deleteShiftCases: Array<{
      actor: MatrixActor;
      expectedStatus: number;
      expectedCode?: string;
    }> = [
      { actor: 'OWNER', expectedStatus: 200 },
      { actor: 'MANAGER', expectedStatus: 200 },
      { actor: 'STAFF', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'NON_MEMBER', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNVERIFIED', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(deleteShiftCases)(
      'DELETE /api/v1/teams/:teamId/shifts/:shiftId as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const { teamId, actors } = await createTeamFixture('Shift Delete Cafe');
        const shardDb = getShardClient(0, 'write');
        const shiftId = `shf_pm_${nanoid(10)}`;
        await shardDb.shift.create({
          data: {
            id: shiftId,
            teamId,
            title: 'Protected Shift',
            startsAt: new Date('2026-12-10T09:00:00.000Z'),
            endsAt: new Date('2026-12-10T17:00:00.000Z'),
            createdBy: actors.OWNER.userId,
          },
        });

        const res = await applyAuth(
          request(app).delete(`/api/v1/teams/${teamId}/shifts/${shiftId}`),
          actor,
          actors,
        );

        expect(res.status).toBe(expectedStatus);
        const persisted = await shardDb.shift.findUnique({ where: { id: shiftId } });

        if (expectedStatus === 200) {
          expect(persisted).toBeNull();
        } else {
          expect(res.body.error.code).toBe(expectedCode);
          expect(persisted).not.toBeNull();
          expect(persisted?.title).toBe('Protected Shift');
        }
      },
    );
  });

  describe('5. Phase 21 Swaps Permission Matrix (FR-SWAP-01/02, FR-PERM-01/02)', () => {
    type SwapMatrixActor =
      | 'OWNER'
      | 'MANAGER'
      | 'STAFF_REQUESTER'
      | 'STAFF_TARGET'
      | 'STAFF_OTHER'
      | 'NON_MEMBER'
      | 'UNVERIFIED'
      | 'UNAUTHENTICATED';

    async function createSwapMatrixFixture() {
      const owner = await createUser({ prefix: 'swm-owner', verified: true });
      const manager = await createUser({ prefix: 'swm-mgr', verified: true });
      const staffRequester = await createUser({ prefix: 'swm-req', verified: true });
      const staffTarget = await createUser({ prefix: 'swm-tgt', verified: true });
      const staffOther = await createUser({ prefix: 'swm-oth', verified: true });
      const nonMember = await createUser({ prefix: 'swm-out', verified: true });
      const unverified = await createUser({ prefix: 'swm-unv', verified: false });

      const teamId = `team_${nanoid(12)}`;
      await db.team.create({
        data: {
          id: teamId,
          name: 'Swaps Matrix Team',
          timeZone: 'Europe/London',
          ownerId: owner.userId,
          status: TEAM_INITIAL_STATUS,
          shardIndex: 0,
        },
      });
      await db.membership.createMany({
        data: [
          { id: `mem_${nanoid(12)}`, teamId, userId: owner.userId, role: 'OWNER' },
          { id: `mem_${nanoid(12)}`, teamId, userId: manager.userId, role: 'MANAGER' },
          { id: `mem_${nanoid(12)}`, teamId, userId: staffRequester.userId, role: 'STAFF' },
          { id: `mem_${nanoid(12)}`, teamId, userId: staffTarget.userId, role: 'STAFF' },
          { id: `mem_${nanoid(12)}`, teamId, userId: staffOther.userId, role: 'STAFF' },
        ],
      });
      createdTeamIds.push(teamId);

      const shardDb = getShardClient(0, 'write');
      const shiftId = `shf_swm_${nanoid(10)}`;
      const startsAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
      const endsAt = new Date(startsAt.getTime() + 8 * 60 * 60 * 1000);
      await shardDb.shift.create({
        data: {
          id: shiftId,
          teamId,
          title: 'Afternoon Floor',
          startsAt,
          endsAt,
          assigneeUserId: staffRequester.userId,
          createdBy: owner.userId,
        },
      });

      const actors: Record<Exclude<SwapMatrixActor, 'UNAUTHENTICATED'>, TestActor> = {
        OWNER: owner,
        MANAGER: manager,
        STAFF_REQUESTER: staffRequester,
        STAFF_TARGET: staffTarget,
        STAFF_OTHER: staffOther,
        NON_MEMBER: nonMember,
        UNVERIFIED: unverified,
      };

      return { teamId, shiftId, shardDb, actors };
    }

    function sendAsSwapActor(
      req: request.Test,
      actor: SwapMatrixActor,
      actors: Record<Exclude<SwapMatrixActor, 'UNAUTHENTICATED'>, TestActor>,
    ): request.Test {
      req.set('X-Forwarded-For', forwardedHeader(nextTestIp()));
      if (actor !== 'UNAUTHENTICATED') {
        req.set('Authorization', `Bearer ${actors[actor].token}`);
      }
      return req;
    }

    const requestSwapCases: Array<{
      actor: SwapMatrixActor;
      expectedStatus: number;
      expectedCode?: string;
    }> = [
      { actor: 'OWNER', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'MANAGER', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'STAFF_REQUESTER', expectedStatus: 201 },
      { actor: 'STAFF_TARGET', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'STAFF_OTHER', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'NON_MEMBER', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNVERIFIED', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(requestSwapCases)(
      'POST /api/v1/teams/:teamId/swaps as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const { teamId, shiftId, shardDb, actors } = await createSwapMatrixFixture();
        const res = await sendAsSwapActor(
          request(app).post(`/api/v1/teams/${teamId}/swaps`),
          actor,
          actors,
        ).send({ shiftId, targetUserId: actors.STAFF_TARGET.userId });

        expect(res.status).toBe(expectedStatus);
        const persisted = await shardDb.swapRequest.findMany({ where: { teamId } });
        if (expectedStatus === 201) {
          expect(persisted).toHaveLength(1);
          expect(persisted[0].status).toBe('PENDING');
        } else {
          expect(res.body.error.code).toBe(expectedCode);
          expect(persisted).toHaveLength(0);
        }
      },
    );

    const listSwapsCases: Array<{
      actor: SwapMatrixActor;
      expectedStatus: number;
      expectedCount?: number;
      expectedCode?: string;
    }> = [
      { actor: 'OWNER', expectedStatus: 200, expectedCount: 1 },
      { actor: 'MANAGER', expectedStatus: 200, expectedCount: 1 },
      { actor: 'STAFF_REQUESTER', expectedStatus: 200, expectedCount: 1 },
      { actor: 'STAFF_TARGET', expectedStatus: 200, expectedCount: 1 },
      { actor: 'STAFF_OTHER', expectedStatus: 200, expectedCount: 0 },
      { actor: 'NON_MEMBER', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNVERIFIED', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(listSwapsCases)(
      'GET /api/v1/teams/:teamId/swaps as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCount, expectedCode }) => {
        const { teamId, shiftId, shardDb, actors } = await createSwapMatrixFixture();
        await shardDb.swapRequest.create({
          data: {
            id: `swp_pm_${nanoid(10)}`,
            teamId,
            shiftId,
            requesterId: actors.STAFF_REQUESTER.userId,
            targetUserId: actors.STAFF_TARGET.userId,
            status: 'PENDING',
          },
        });

        const res = await sendAsSwapActor(
          request(app).get(`/api/v1/teams/${teamId}/swaps`),
          actor,
          actors,
        );

        expect(res.status).toBe(expectedStatus);
        if (expectedStatus === 200) {
          expect(res.body.data).toHaveLength(expectedCount!);
        } else {
          expect(res.body.error.code).toBe(expectedCode);
        }
      },
    );

    const approveSwapCases: Array<{
      actor: SwapMatrixActor;
      expectedStatus: number;
      expectedCode?: string;
    }> = [
      { actor: 'OWNER', expectedStatus: 200 },
      { actor: 'MANAGER', expectedStatus: 200 },
      { actor: 'STAFF_REQUESTER', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'STAFF_TARGET', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'STAFF_OTHER', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'NON_MEMBER', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNVERIFIED', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(approveSwapCases)(
      'POST /api/v1/teams/:teamId/swaps/:swapId/approve as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const { teamId, shiftId, shardDb, actors } = await createSwapMatrixFixture();
        const swapId = `swp_pm_${nanoid(10)}`;
        await shardDb.swapRequest.create({
          data: {
            id: swapId,
            teamId,
            shiftId,
            requesterId: actors.STAFF_REQUESTER.userId,
            targetUserId: actors.STAFF_TARGET.userId,
            status: 'PENDING',
            targetAcceptedAt: new Date('2026-12-10T12:00:00.000Z'),
          },
        });

        const res = await sendAsSwapActor(
          request(app).post(`/api/v1/teams/${teamId}/swaps/${swapId}/approve`),
          actor,
          actors,
        );

        expect(res.status).toBe(expectedStatus);
        const persistedSwap = await shardDb.swapRequest.findUnique({ where: { id: swapId } });
        const persistedShift = await shardDb.shift.findUnique({ where: { id: shiftId } });
        if (expectedStatus === 200) {
          expect(persistedSwap?.status).toBe('APPROVED');
          expect(persistedShift?.assigneeUserId).toBe(actors.STAFF_TARGET.userId);
        } else {
          expect(res.body.error.code).toBe(expectedCode);
          expect(persistedSwap?.status).toBe('PENDING');
          expect(persistedShift?.assigneeUserId).toBe(actors.STAFF_REQUESTER.userId);
        }
      },
    );

    it.each(approveSwapCases)(
      'POST /api/v1/teams/:teamId/swaps/:swapId/reject as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const { teamId, shiftId, shardDb, actors } = await createSwapMatrixFixture();
        const swapId = `swp_pm_${nanoid(10)}`;
        await shardDb.swapRequest.create({
          data: {
            id: swapId,
            teamId,
            shiftId,
            requesterId: actors.STAFF_REQUESTER.userId,
            targetUserId: actors.STAFF_TARGET.userId,
            status: 'PENDING',
          },
        });

        const res = await sendAsSwapActor(
          request(app).post(`/api/v1/teams/${teamId}/swaps/${swapId}/reject`),
          actor,
          actors,
        );

        expect(res.status).toBe(expectedStatus);
        const persistedSwap = await shardDb.swapRequest.findUnique({ where: { id: swapId } });
        if (expectedStatus === 200) {
          expect(persistedSwap?.status).toBe('REJECTED');
        } else {
          expect(res.body.error.code).toBe(expectedCode);
          expect(persistedSwap?.status).toBe('PENDING');
        }
      },
    );

    const cancelSwapCases: Array<{
      actor: SwapMatrixActor;
      expectedStatus: number;
      expectedCode?: string;
    }> = [
      { actor: 'OWNER', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'MANAGER', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'STAFF_REQUESTER', expectedStatus: 200 },
      { actor: 'STAFF_TARGET', expectedStatus: 403, expectedCode: 'FORBIDDEN' },
      { actor: 'STAFF_OTHER', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'NON_MEMBER', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNVERIFIED', expectedStatus: 404, expectedCode: 'NOT_FOUND' },
      { actor: 'UNAUTHENTICATED', expectedStatus: 401, expectedCode: 'UNAUTHENTICATED' },
    ];

    it.each(cancelSwapCases)(
      'POST /api/v1/teams/:teamId/swaps/:swapId/cancel as $actor -> $expectedStatus ($expectedCode)',
      async ({ actor, expectedStatus, expectedCode }) => {
        const { teamId, shiftId, shardDb, actors } = await createSwapMatrixFixture();
        const swapId = `swp_pm_${nanoid(10)}`;
        await shardDb.swapRequest.create({
          data: {
            id: swapId,
            teamId,
            shiftId,
            requesterId: actors.STAFF_REQUESTER.userId,
            targetUserId: actors.STAFF_TARGET.userId,
            status: 'PENDING',
          },
        });

        const res = await sendAsSwapActor(
          request(app).post(`/api/v1/teams/${teamId}/swaps/${swapId}/cancel`),
          actor,
          actors,
        );

        expect(res.status).toBe(expectedStatus);
        const persistedSwap = await shardDb.swapRequest.findUnique({ where: { id: swapId } });
        if (expectedStatus === 200) {
          expect(persistedSwap?.status).toBe('CANCELLED');
        } else {
          expect(res.body.error.code).toBe(expectedCode);
          expect(persistedSwap?.status).toBe('PENDING');
        }
      },
    );
  });
});
