import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { nanoid } from 'nanoid';
import type { Transporter } from 'nodemailer';
import { app } from '../src/app.js';
import { getGlobal } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { hashToken, signAccessToken } from '../src/lib/tokens.js';
import { config, DEV_JWT_ACCESS_SECRET_PLACEHOLDER } from '../src/config/env.js';
import { defaultEmailQueue, EmailJobData } from '../src/lib/email/queue.js';
import { renderEmailTemplate } from '../src/lib/email/templates.js';
import {
  INVITE_EXPIRY_DAYS,
  TEAM_ENTRY_PLAN_SEAT_LIMIT,
} from '../src/modules/invites/invites.constants.js';
import { TEAM_INITIAL_STATUS } from '../src/modules/teams/teams.constants.js';
import type { Role } from '../src/generated/global/index.js';

describe('Phase 14 Invites Server Integration Tests (FR-TEAM-02, FR-PERM-01/02, FR-SYS-05)', () => {
  const db = getGlobal('write');
  const redis = getRedis();
  const secret = config.JWT_ACCESS_SECRET || DEV_JWT_ACCESS_SECRET_PLACEHOLDER;

  const createdUserIds: string[] = [];
  const createdTeamIds: string[] = [];
  const trackedRedisKeys = new Set<string>();
  const originalTransporter = defaultEmailQueue.getTransporter();

  let queuedEmails: Array<{ name: string; data: EmailJobData }> = [];
  let ipCounter = 10;

  function nextTestIp(): string {
    ipCounter += 1;
    const third = Math.floor(ipCounter / 200) + 10;
    const fourth = (ipCounter % 200) + 10;
    return `198.51.${third}.${fourth}`;
  }

  function forwardedHeader(ip: string): string {
    return `${ip}, 162.158.1.1, 10.0.1.2`;
  }

  async function createVerifiedUser(emailPrefix = 'invite-user') {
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
    const token = signAccessToken({ sub: userId, sid: sessionId }, secret);
    return { userId, email, sessionId, token };
  }

  async function createTeamWithOwner(name = 'Harbour Bistro') {
    const owner = await createVerifiedUser('owner');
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
    await db.membership.create({
      data: {
        id: `mem_${nanoid(12)}`,
        teamId,
        userId: owner.userId,
        role: 'OWNER',
      },
    });

    createdTeamIds.push(teamId);
    return { teamId, name, owner };
  }

  async function addMember(teamId: string, role: Role) {
    const user = await createVerifiedUser(role.toLowerCase());
    await db.membership.create({
      data: {
        id: `mem_${nanoid(12)}`,
        teamId,
        userId: user.userId,
        role,
      },
    });
    return user;
  }

  function trackInviteKeys(ip: string, ownerId: string, teamId: string) {
    trackedRedisKeys.add(`ratelimit:ip:invite_create:${ip}`);
    trackedRedisKeys.add(`ratelimit:id:invite_create:${ownerId.toLowerCase()}`);
    trackedRedisKeys.add(`ratelimit:id:invite_create_team:${teamId.toLowerCase()}`);
  }

  beforeAll(async () => {
    if (redis.status === 'wait') {
      await redis.connect();
    }
    const fakeTransporter = {
      sendMail: async () => ({ messageId: 'fake-invite-msg' }),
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

  describe('Invite creation, hashing, template, and queue behavior', () => {
    it('creates an invite (201), stores only SHA-256 hash, omits token & emailSent, and enqueues TEAM_INVITE once', async () => {
      const { teamId, name, owner } = await createTeamWithOwner('Cedar Grill');
      const ip = nextTestIp();
      trackInviteKeys(ip, owner.userId, teamId);

      const res = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({
          email: '  NewStaff@Example.COM  ',
          role: 'STAFF',
        });

      expect(res.status).toBe(201);
      expect(res.body.data).toBeDefined();
      expect(res.body.data.teamId).toBe(teamId);
      expect(res.body.data.email).toBe('newstaff@example.com');
      expect(res.body.data.role).toBe('STAFF');
      expect(res.body.data.token).toBeUndefined();
      expect(res.body.data.tokenHash).toBeUndefined();
      expect(res.body.data.emailSent).toBeUndefined();

      // Verify 7-day expiry window
      const createdAtMs = new Date(res.body.data.createdAt).getTime();
      const expiresAtMs = new Date(res.body.data.expiresAt).getTime();
      const expectedMs = INVITE_EXPIRY_DAYS * 24 * 60 * 60 * 1000;
      expect(Math.abs(expiresAtMs - createdAtMs - expectedMs)).toBeLessThan(5000);

      // Verify job queued exactly once with expected data
      expect(queuedEmails).toHaveLength(1);
      const job = queuedEmails[0];
      expect(job.name).toBe('TEAM_INVITE');
      expect(job.data.to).toBe('newstaff@example.com');
      expect(job.data.template).toBe('TEAM_INVITE');
      expect(job.data.teamName).toBe(name);
      expect(job.data.inviterEmail).toBe(owner.email);
      expect(job.data.role).toBe('STAFF');
      expect(typeof job.data.token).toBe('string');
      expect(job.data.token.length).toBeGreaterThanOrEqual(32);

      // Verify DB stores SHA-256 hash of raw token, never raw token
      const inviteInDb = await db.invite.findUnique({ where: { id: res.body.data.id } });
      expect(inviteInDb).not.toBeNull();
      expect(inviteInDb!.tokenHash).toBe(hashToken(job.data.token));
      expect(inviteInDb!.tokenHash).not.toBe(job.data.token);

      // Verify rendered template format and HTTPS landing link
      const rendered = renderEmailTemplate('TEAM_INVITE', job.data.token, 'https://api.rota.test', {
        teamName: job.data.teamName,
        inviterEmail: job.data.inviterEmail,
        role: job.data.role,
      });
      expect(rendered.link).toBe(`https://api.rota.test/l/invite?token=${encodeURIComponent(job.data.token)}`);
      expect(rendered.text).toContain(job.data.token);
      expect(rendered.text).not.toContain(rendered.link);
      expect(rendered.text).toContain('Cedar Grill');
      expect(rendered.text).toContain(owner.email);
      expect(rendered.html).toContain('Accept Invite');
      expect(rendered.html).toContain(`href="${rendered.link}"`);
    });
  });

  describe('Authorization and Team Isolation (FR-PERM-01, FR-PERM-02)', () => {
    it('enforces OWNER-only access across POST, GET, and DELETE, and hides teams from non-members with 404', async () => {
      const { teamId, owner } = await createTeamWithOwner('Beacon Clinic');
      const manager = await addMember(teamId, 'MANAGER');
      const staff = await addMember(teamId, 'STAFF');
      const outsider = await createVerifiedUser('outsider');

      const ip = nextTestIp();
      trackInviteKeys(ip, owner.userId, teamId);

      // Create an invite as OWNER first
      const createRes = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'candidate@example.com', role: 'MANAGER' });
      expect(createRes.status).toBe(201);
      const inviteId = createRes.body.data.id as string;

      // Unauthenticated -> 401
      expect((await request(app).post(`/api/v1/teams/${teamId}/invites`).send({ email: 'a@b.com', role: 'STAFF' })).status).toBe(401);
      expect((await request(app).get(`/api/v1/teams/${teamId}/invites`)).status).toBe(401);
      expect((await request(app).delete(`/api/v1/teams/${teamId}/invites/${inviteId}`)).status).toBe(401);

      // Non-member -> 404 NOT_FOUND (never 403)
      for (const res of [
        await request(app)
          .post(`/api/v1/teams/${teamId}/invites`)
          .set('Authorization', `Bearer ${outsider.token}`)
          .set('X-Forwarded-For', forwardedHeader(ip))
          .send({ email: 'x@example.com', role: 'STAFF' }),
        await request(app)
          .get(`/api/v1/teams/${teamId}/invites`)
          .set('Authorization', `Bearer ${outsider.token}`),
        await request(app)
          .delete(`/api/v1/teams/${teamId}/invites/${inviteId}`)
          .set('Authorization', `Bearer ${outsider.token}`),
      ]) {
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('NOT_FOUND');
      }

      // MANAGER and STAFF -> 403 FORBIDDEN across POST, GET, DELETE
      for (const actor of [manager, staff]) {
        const p = await request(app)
          .post(`/api/v1/teams/${teamId}/invites`)
          .set('Authorization', `Bearer ${actor.token}`)
          .set('X-Forwarded-For', forwardedHeader(ip))
          .send({ email: 'y@example.com', role: 'STAFF' });
        expect(p.status).toBe(403);
        expect(p.body.error.code).toBe('FORBIDDEN');

        const g = await request(app)
          .get(`/api/v1/teams/${teamId}/invites`)
          .set('Authorization', `Bearer ${actor.token}`);
        expect(g.status).toBe(403);
        expect(g.body.error.code).toBe('FORBIDDEN');

        const d = await request(app)
          .delete(`/api/v1/teams/${teamId}/invites/${inviteId}`)
          .set('Authorization', `Bearer ${actor.token}`);
        expect(d.status).toBe(403);
        expect(d.body.error.code).toBe('FORBIDDEN');
      }

      // Outsider did not increment email queue
      expect(queuedEmails).toHaveLength(1);
    });
  });

  describe('Zod Validation and Active Member Rejection (400 VALIDATION_ERROR)', () => {
    it('rejects OWNER role, unknown fields, and invalid emails with 400 and enqueues nothing', async () => {
      const { teamId, owner } = await createTeamWithOwner('Oak Bakery');
      const ip = nextTestIp();
      trackInviteKeys(ip, owner.userId, teamId);

      const ownerRoleRes = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'coowner@example.com', role: 'OWNER' });
      expect(ownerRoleRes.status).toBe(400);
      expect(ownerRoleRes.body.error.code).toBe('VALIDATION_ERROR');

      const extraFieldRes = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'valid@example.com', role: 'STAFF', teamId: 'evil_override' });
      expect(extraFieldRes.status).toBe(400);
      expect(extraFieldRes.body.error.code).toBe('VALIDATION_ERROR');

      const badEmailRes = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'not-an-email', role: 'MANAGER' });
      expect(badEmailRes.status).toBe(400);
      expect(badEmailRes.body.error.code).toBe('VALIDATION_ERROR');

      expect(queuedEmails).toHaveLength(0);
    });

    it('rejects inviting an email belonging to an active member of this team with 400 VALIDATION_ERROR and enqueues nothing', async () => {
      const { teamId, owner } = await createTeamWithOwner('Maple Cafe');
      const existingStaff = await addMember(teamId, 'STAFF');
      const ip = nextTestIp();
      trackInviteKeys(ip, owner.userId, teamId);

      const res = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: `  ${existingStaff.email.toUpperCase()}  `, role: 'MANAGER' });

      expect(res.status).toBe(400);
      expect(res.body.error).toEqual({
        code: 'VALIDATION_ERROR',
        message: 'That email already belongs to a member of this team.',
      });
      expect(queuedEmails).toHaveLength(0);
    });
  });

  describe('Seat Limit Accounting, Duplicate Refresh, and Concurrency (FR-TEAM-02, FR-BILL-02)', () => {
    it('enforces the 5-seat entry limit across members and pending invites, and refreshing a duplicate pending invite uses no second seat', async () => {
      const { teamId, owner } = await createTeamWithOwner('Pine Bistro');
      const ip = nextTestIp();
      trackInviteKeys(ip, owner.userId, teamId);

      // 1 Owner + 2 active members = 3 seats in use
      await addMember(teamId, 'MANAGER');
      await addMember(teamId, 'STAFF');

      // Add 2 pending invites -> 5 / 5 seats in use
      const inv1 = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'fourth@example.com', role: 'STAFF' });
      expect(inv1.status).toBe(201);

      const inv2 = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'fifth@example.com', role: 'STAFF' });
      expect(inv2.status).toBe(201);
      expect(queuedEmails).toHaveLength(2);

      // Inviting a 6th distinct email fails with 409 SEAT_LIMIT_REACHED and does NOT enqueue an email
      const sixthRes = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'sixth@example.com', role: 'STAFF' });

      expect(sixthRes.status).toBe(409);
      expect(sixthRes.body.error.code).toBe('SEAT_LIMIT_REACHED');
      expect(sixthRes.body.error.message).toContain(String(TEAM_ENTRY_PLAN_SEAT_LIMIT));
      expect(queuedEmails).toHaveLength(2);

      // Refreshing an existing pending invite (fourth@example.com) consumes NO extra seat and enqueues one new job
      const refreshRes = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'FOURTH@example.com', role: 'MANAGER' });

      expect(refreshRes.status).toBe(201);
      expect(refreshRes.body.data.id).toBe(inv1.body.data.id);
      expect(refreshRes.body.data.role).toBe('MANAGER');
      expect(queuedEmails).toHaveLength(3);
      expect(queuedEmails[2].data.to).toBe('fourth@example.com');
      expect(queuedEmails[2].data.role).toBe('MANAGER');

      // Pending count in DB is still 2
      const listRes = await request(app)
        .get(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data).toHaveLength(2);
    });

    it('serializes concurrent invites at the last seat with SELECT ... FOR UPDATE (one 201, one 409) across repeated runs', async () => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const { teamId, owner } = await createTeamWithOwner(`Concurrent-${attempt}`);
        const ip = nextTestIp();
        trackInviteKeys(ip, owner.userId, teamId);

        // Owner (1) + 3 active members = 4 seats in use (1 seat remaining)
        await addMember(teamId, 'MANAGER');
        await addMember(teamId, 'STAFF');
        await addMember(teamId, 'STAFF');

        const queueBefore = queuedEmails.length;

        const [resA, resB] = await Promise.all([
          request(app)
            .post(`/api/v1/teams/${teamId}/invites`)
            .set('Authorization', `Bearer ${owner.token}`)
            .set('X-Forwarded-For', forwardedHeader(ip))
            .send({ email: `race-a-${attempt}@example.com`, role: 'STAFF' }),
          request(app)
            .post(`/api/v1/teams/${teamId}/invites`)
            .set('Authorization', `Bearer ${owner.token}`)
            .set('X-Forwarded-For', forwardedHeader(ip))
            .send({ email: `race-b-${attempt}@example.com`, role: 'STAFF' }),
        ]);

        const statuses = [resA.status, resB.status].sort((a, b) => a - b);
        expect(statuses).toEqual([201, 409]);

        const conflict = resA.status === 409 ? resA : resB;
        expect(conflict.body.error.code).toBe('SEAT_LIMIT_REACHED');

        const pendingInDb = await db.invite.count({
          where: { teamId, acceptedAt: null, revokedAt: null },
        });
        expect(pendingInDb).toBe(1);
        expect(queuedEmails.length - queueBefore).toBe(1);
      }
    });
  });

  describe('Listing, Revocation, and Cross-Team Isolation', () => {
    it('lists only active pending invites for the requested team and revokes pending invites with cross-team 404 isolation', async () => {
      const teamA = await createTeamWithOwner('Team Alpha');
      const teamB = await createTeamWithOwner('Team Beta');
      const ip = nextTestIp();
      trackInviteKeys(ip, teamA.owner.userId, teamA.teamId);
      trackInviteKeys(ip, teamB.owner.userId, teamB.teamId);

      // Create two active invites for Team A
      const invA1 = await request(app)
        .post(`/api/v1/teams/${teamA.teamId}/invites`)
        .set('Authorization', `Bearer ${teamA.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'alpha1@example.com', role: 'STAFF' });
      const invA2 = await request(app)
        .post(`/api/v1/teams/${teamA.teamId}/invites`)
        .set('Authorization', `Bearer ${teamA.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'alpha2@example.com', role: 'MANAGER' });
      expect(invA1.status).toBe(201);
      expect(invA2.status).toBe(201);

      // Insert an expired invite and an accepted invite directly in DB for Team A
      const pastDate = new Date(Date.now() - 60_000);
      await db.invite.createMany({
        data: [
          {
            id: `inv_exp_${nanoid(8)}`,
            teamId: teamA.teamId,
            email: 'expired@example.com',
            role: 'STAFF',
            tokenHash: hashToken(`exp-${nanoid(12)}`),
            expiresAt: pastDate,
          },
          {
            id: `inv_acc_${nanoid(8)}`,
            teamId: teamA.teamId,
            email: 'accepted@example.com',
            role: 'STAFF',
            tokenHash: hashToken(`acc-${nanoid(12)}`),
            expiresAt: new Date(Date.now() + 86_400_000),
            acceptedAt: new Date(),
          },
        ],
      });

      // Create an invite in Team B
      const invB1 = await request(app)
        .post(`/api/v1/teams/${teamB.teamId}/invites`)
        .set('Authorization', `Bearer ${teamB.owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'beta1@example.com', role: 'STAFF' });
      expect(invB1.status).toBe(201);

      // GET Team A returns only invA1 and invA2, with no token or tokenHash
      const listA = await request(app)
        .get(`/api/v1/teams/${teamA.teamId}/invites`)
        .set('Authorization', `Bearer ${teamA.owner.token}`);
      expect(listA.status).toBe(200);
      expect(listA.body.data).toHaveLength(2);
      const returnedIds = (listA.body.data as Array<{ id: string }>).map((i) => i.id);
      expect(returnedIds).toContain(invA1.body.data.id);
      expect(returnedIds).toContain(invA2.body.data.id);
      for (const item of listA.body.data as Array<Record<string, unknown>>) {
        expect(item.token).toBeUndefined();
        expect(item.tokenHash).toBeUndefined();
      }

      // Cross-team DELETE: Team A Owner cannot revoke Team B invite -> 404 NOT_FOUND
      const crossDelete = await request(app)
        .delete(`/api/v1/teams/${teamA.teamId}/invites/${invB1.body.data.id}`)
        .set('Authorization', `Bearer ${teamA.owner.token}`);
      expect(crossDelete.status).toBe(404);
      expect(crossDelete.body.error.code).toBe('NOT_FOUND');

      // Revoke invA1 cleanly
      const delA1 = await request(app)
        .delete(`/api/v1/teams/${teamA.teamId}/invites/${invA1.body.data.id}`)
        .set('Authorization', `Bearer ${teamA.owner.token}`);
      expect(delA1.status).toBe(200);
      expect(delA1.body.data).toEqual({ id: invA1.body.data.id, revoked: true });

      // Double revoke returns 404
      const delAgain = await request(app)
        .delete(`/api/v1/teams/${teamA.teamId}/invites/${invA1.body.data.id}`)
        .set('Authorization', `Bearer ${teamA.owner.token}`);
      expect(delAgain.status).toBe(404);

      // Team A list now only shows invA2
      const listAfter = await request(app)
        .get(`/api/v1/teams/${teamA.teamId}/invites`)
        .set('Authorization', `Bearer ${teamA.owner.token}`);
      expect(listAfter.status).toBe(200);
      expect(listAfter.body.data).toHaveLength(1);
      expect(listAfter.body.data[0].id).toBe(invA2.body.data.id);
    });

    it('frees a seat when a pending invite is revoked so another invite succeeds at the limit', async () => {
      const { teamId, owner } = await createTeamWithOwner('Seat Free Team');
      const ip = nextTestIp();
      trackInviteKeys(ip, owner.userId, teamId);

      // Owner (1) + 4 pending invites = 5 / 5 seats
      const createdIds: string[] = [];
      for (let i = 0; i < 4; i++) {
        const res = await request(app)
          .post(`/api/v1/teams/${teamId}/invites`)
          .set('Authorization', `Bearer ${owner.token}`)
          .set('X-Forwarded-For', forwardedHeader(ip))
          .send({ email: `seat-${i}@example.com`, role: 'STAFF' });
        expect(res.status).toBe(201);
        createdIds.push(res.body.data.id as string);
      }

      // 6th fails with 409 SEAT_LIMIT_REACHED
      const overLimit = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'seat-overflow@example.com', role: 'STAFF' });
      expect(overLimit.status).toBe(409);

      // Revoke 1 invite -> frees 1 seat
      const revokeRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/invites/${createdIds[0]}`)
        .set('Authorization', `Bearer ${owner.token}`);
      expect(revokeRes.status).toBe(200);

      // Now inviting another person succeeds (201)
      const freedRes = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'seat-replacement@example.com', role: 'MANAGER' });
      expect(freedRes.status).toBe(201);
    });
  });

  describe('Redis Rate Limits and Fail-Closed 503 (FR-SYS-05, Decision 0037)', () => {
    it('enforces 20 per hour per Owner limit with 429 RATE_LIMITED and Retry-After', async () => {
      const { teamId, owner } = await createTeamWithOwner('Rate Owner Team');
      const ip = nextTestIp();
      trackInviteKeys(ip, owner.userId, teamId);

      // Pre-seed Owner key at 19 so the 20th request succeeds and 21st returns 429
      const ownerKey = `ratelimit:id:invite_create:${owner.userId.toLowerCase()}`;
      await redis.set(ownerKey, '19', 'EX', 3600);

      const okRes = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'limit-owner@example.com', role: 'STAFF' });
      expect(okRes.status).toBe(201);

      const blockedRes = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'limit-owner@example.com', role: 'STAFF' });
      expect(blockedRes.status).toBe(429);
      expect(blockedRes.body.error.code).toBe('RATE_LIMITED');
      expect(Number(blockedRes.headers['retry-after'])).toBeGreaterThan(0);
      expect(Number(blockedRes.headers['retry-after'])).toBeLessThanOrEqual(3600);
    });

    it('enforces 60 per hour per IP limit across different Owners/teams with 429 RATE_LIMITED and Retry-After', async () => {
      const { teamId, owner } = await createTeamWithOwner('Rate IP Team');
      const ip = nextTestIp();
      trackInviteKeys(ip, owner.userId, teamId);

      const ipKey = `ratelimit:ip:invite_create:${ip}`;
      await redis.set(ipKey, '59', 'EX', 3600);

      const okRes = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'limit-ip@example.com', role: 'STAFF' });
      expect(okRes.status).toBe(201);

      const blockedRes = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'limit-ip@example.com', role: 'STAFF' });
      expect(blockedRes.status).toBe(429);
      expect(blockedRes.body.error.code).toBe('RATE_LIMITED');
      expect(Number(blockedRes.headers['retry-after'])).toBeGreaterThan(0);
      expect(Number(blockedRes.headers['retry-after'])).toBeLessThanOrEqual(3600);
    });

    it('enforces 50 per day per team limit with 429 RATE_LIMITED and Retry-After', async () => {
      const { teamId, owner } = await createTeamWithOwner('Rate Team Daily');
      const ip = nextTestIp();
      trackInviteKeys(ip, owner.userId, teamId);

      const teamKey = `ratelimit:id:invite_create_team:${teamId.toLowerCase()}`;
      await redis.set(teamKey, '49', 'EX', 86400);

      const okRes = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'limit-team@example.com', role: 'STAFF' });
      expect(okRes.status).toBe(201);

      const blockedRes = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'limit-team@example.com', role: 'STAFF' });
      expect(blockedRes.status).toBe(429);
      expect(blockedRes.body.error.code).toBe('RATE_LIMITED');
      expect(Number(blockedRes.headers['retry-after'])).toBeGreaterThan(0);
      expect(Number(blockedRes.headers['retry-after'])).toBeLessThanOrEqual(86400);
    });

    it('fails closed with 503 on POST /api/v1/teams/:teamId/invites when Redis is unavailable', async () => {
      const { teamId, owner } = await createTeamWithOwner('Fail Closed Team');
      const ip = nextTestIp();
      trackInviteKeys(ip, owner.userId, teamId);

      vi.spyOn(redis, 'eval').mockRejectedValue(new Error('ECONNREFUSED redis down'));

      const res = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ email: 'failclosed@example.com', role: 'STAFF' });

      expect(res.status).toBe(503);
      expect(res.body.error).toEqual({
        code: 'INTERNAL',
        message: 'Service temporarily unavailable',
      });
    });
  });
});
