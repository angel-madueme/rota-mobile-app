import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { nanoid } from 'nanoid';
import type { Transporter } from 'nodemailer';
import { pinoHttp, stdSerializers } from 'pino-http';
import type { IncomingMessage } from 'node:http';
import { app } from '../src/app.js';
import { getGlobal } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { hashToken, newSecretToken, signAccessToken } from '../src/lib/tokens.js';
import { config, DEV_JWT_ACCESS_SECRET_PLACEHOLDER } from '../src/config/env.js';
import { defaultEmailQueue, EmailJobData } from '../src/lib/email/queue.js';
import { createLogger, REDACTED_PATHS, sanitizeUrl } from '../src/lib/logger.js';
import { requestIdMiddleware } from '../src/middleware/requestId.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { landingRouter } from '../src/routes/landing.js';
import { createInviteActionsRouter } from '../src/modules/invites/invites.routes.js';
import { TEAM_INITIAL_STATUS } from '../src/modules/teams/teams.constants.js';
import {
  INVITE_PREVIEW_IP_LIMIT,
  INVITE_ACCEPT_IP_LIMIT,
  INVITE_ACCEPT_USER_LIMIT,
  TEAM_ENTRY_PLAN_SEAT_LIMIT,
} from '../src/modules/invites/invites.constants.js';

describe('Phase 16a: Invite Preview, Invite Accept, and /l/invite Landing Integration Tests', () => {
  const db = getGlobal('write');
  const redis = getRedis();
  const secret = config.JWT_ACCESS_SECRET || DEV_JWT_ACCESS_SECRET_PLACEHOLDER;

  const createdUserIds: string[] = [];
  const createdTeamIds: string[] = [];
  const trackedRedisKeys = new Set<string>();
  const originalTransporter = defaultEmailQueue.getTransporter();

  let queuedEmails: Array<{ name: string; data: EmailJobData }> = [];
  let ipCounter = 50;

  function nextTestIp(): string {
    ipCounter += 1;
    const third = Math.floor(ipCounter / 200) + 120;
    const fourth = (ipCounter % 200) + 10;
    return `198.51.${third}.${fourth}`;
  }

  function forwardedHeader(ip: string): string {
    return `${ip}, 162.158.1.1, 10.0.1.2`;
  }

  async function createUserRecord(options: { emailPrefix?: string; verified: boolean }) {
    const userId = `usr_${nanoid(12)}`;
    const email = `${options.emailPrefix ?? 'usr'}-${userId.toLowerCase()}@example.com`;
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
    const token = signAccessToken({ sub: userId, sid: sessionId }, secret);
    return { userId, email, sessionId, token };
  }

  async function createTeamWithOwner(name = 'Coastline Kitchen') {
    const owner = await createUserRecord({ emailPrefix: 'owner', verified: true });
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

  async function createPendingInviteViaApi(
    teamId: string,
    ownerToken: string,
    email: string,
    role: 'MANAGER' | 'STAFF',
  ): Promise<{ id: string; rawToken: string }> {
    const ip = nextTestIp();
    const createRes = await request(app)
      .post(`/api/v1/teams/${teamId}/invites`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Forwarded-For', forwardedHeader(ip))
      .send({ email, role });

    trackedRedisKeys.add(`ratelimit:ip:invite_create:${ip}`);
    trackedRedisKeys.add(`ratelimit:id:invite_create_team:${teamId.toLowerCase()}`);

    expect(createRes.status).toBe(201);
    const matchingJob = [...queuedEmails]
      .reverse()
      .find((entry) => entry.name === 'TEAM_INVITE' && entry.data.to === email.toLowerCase());
    expect(matchingJob?.data.token).toBeTruthy();

    return {
      id: createRes.body.data.id as string,
      rawToken: matchingJob!.data.token,
    };
  }

  beforeAll(async () => {
    if (redis.status === 'wait') {
      await redis.connect();
    }
    const fakeTransporter = {
      sendMail: async () => ({ messageId: 'fake-phase16a-msg' }),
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
      await db.oneTimeToken.deleteMany({ where: { userId: { in: createdUserIds } } });
      await db.authSession.deleteMany({ where: { userId: { in: createdUserIds } } });
      await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  describe('POST /api/v1/invites/preview', () => {
    it('returns email, role, and teamName twice without consuming the token, allowing accept afterward', async () => {
      const { teamId, name, owner } = await createTeamWithOwner('Cedar House');
      trackedRedisKeys.add(`ratelimit:id:invite_create:${owner.userId.toLowerCase()}`);

      const staffUser = await createUserRecord({ emailPrefix: 'staff-prev', verified: true });
      const { id: inviteId, rawToken } = await createPendingInviteViaApi(
        teamId,
        owner.token,
        staffUser.email,
        'MANAGER',
      );

      const previewIp = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:invite_preview:${previewIp}`);

      const res1 = await request(app)
        .post('/api/v1/invites/preview')
        .set('X-Forwarded-For', forwardedHeader(previewIp))
        .send({ token: rawToken });
      expect(res1.status).toBe(200);
      expect(res1.body).toEqual({
        data: {
          email: staffUser.email,
          role: 'MANAGER',
          teamName: name,
        },
      });

      const res2 = await request(app)
        .post('/api/v1/invites/preview')
        .set('X-Forwarded-For', forwardedHeader(previewIp))
        .send({ token: rawToken });
      expect(res2.status).toBe(200);
      expect(res2.body).toEqual(res1.body);

      const dbInvite = await db.invite.findUnique({ where: { id: inviteId } });
      expect(dbInvite?.acceptedAt).toBeNull();

      // Invite can still be accepted afterward
      const acceptIp = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:invite_accept:${acceptIp}`);
      trackedRedisKeys.add(`ratelimit:id:invite_accept:${staffUser.userId.toLowerCase()}`);

      const acceptRes = await request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${staffUser.token}`)
        .set('X-Forwarded-For', forwardedHeader(acceptIp))
        .send({ token: rawToken });
      expect(acceptRes.status).toBe(200);
      expect(acceptRes.body.data.membership.role).toBe('MANAGER');
    });

    it('returns identical 410 TOKEN_USED ("This link is no longer valid") for unknown, expired, revoked, and accepted tokens, and 400 on malformed body', async () => {
      const { teamId, owner } = await createTeamWithOwner('Invalid Token Team');
      trackedRedisKeys.add(`ratelimit:id:invite_create:${owner.userId.toLowerCase()}`);
      const ip = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:invite_preview:${ip}`);

      const expected410 = {
        error: {
          code: 'TOKEN_USED',
          message: 'This link is no longer valid',
        },
      };

      // Unknown token
      const unknownRes = await request(app)
        .post('/api/v1/invites/preview')
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ token: newSecretToken() });
      expect(unknownRes.status).toBe(410);
      expect(unknownRes.body).toEqual(expected410);

      // Expired invite
      const expiredRawToken = newSecretToken();
      await db.invite.create({
        data: {
          id: `inv_${nanoid(12)}`,
          teamId,
          email: 'expired@example.com',
          role: 'STAFF',
          tokenHash: hashToken(expiredRawToken),
          expiresAt: new Date(Date.now() - 60_000),
        },
      });
      const expiredRes = await request(app)
        .post('/api/v1/invites/preview')
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ token: expiredRawToken });
      expect(expiredRes.status).toBe(410);
      expect(expiredRes.body).toEqual(expected410);

      // Revoked invite
      const revokedInvite = await createPendingInviteViaApi(
        teamId,
        owner.token,
        'revoked-prev@example.com',
        'STAFF',
      );
      const revokeRes = await request(app)
        .delete(`/api/v1/teams/${teamId}/invites/${revokedInvite.id}`)
        .set('Authorization', `Bearer ${owner.token}`);
      expect(revokeRes.status).toBe(200);

      const revokedPreview = await request(app)
        .post('/api/v1/invites/preview')
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ token: revokedInvite.rawToken });
      expect(revokedPreview.status).toBe(410);
      expect(revokedPreview.body).toEqual(expected410);

      // Accepted invite
      const acceptor = await createUserRecord({ emailPrefix: 'accepted-prev', verified: true });
      const acceptedInvite = await createPendingInviteViaApi(
        teamId,
        owner.token,
        acceptor.email,
        'STAFF',
      );
      trackedRedisKeys.add(`ratelimit:id:invite_accept:${acceptor.userId.toLowerCase()}`);
      const acceptIp = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:invite_accept:${acceptIp}`);
      const acceptedRes = await request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${acceptor.token}`)
        .set('X-Forwarded-For', forwardedHeader(acceptIp))
        .send({ token: acceptedInvite.rawToken });
      expect(acceptedRes.status).toBe(200);

      const afterAcceptPreview = await request(app)
        .post('/api/v1/invites/preview')
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ token: acceptedInvite.rawToken });
      expect(afterAcceptPreview.status).toBe(410);
      expect(afterAcceptPreview.body).toEqual(expected410);

      // Malformed bodies -> 400 VALIDATION_ERROR
      for (const badBody of [{}, { token: '' }, { token: 123 }, { token: 'abc', extra: true }, { token: 'x'.repeat(501) }]) {
        const badRes = await request(app)
          .post('/api/v1/invites/preview')
          .set('X-Forwarded-For', forwardedHeader(ip))
          .send(badBody);
        expect(badRes.status).toBe(400);
        expect(badRes.body.error.code).toBe('VALIDATION_ERROR');
      }
    });
  });

  describe('POST /api/v1/invites/accept — Happy Paths, Permissions, Auth & Verification Gates', () => {
    it('accepts Manager and Staff invites, marks acceptedAt, and grants immediate /me, roster, and team access', async () => {
      const { teamId, name, owner } = await createTeamWithOwner('Harbour Table');
      trackedRedisKeys.add(`ratelimit:id:invite_create:${owner.userId.toLowerCase()}`);

      const manager = await createUserRecord({ emailPrefix: 'mgr-acc', verified: true });
      const staff = await createUserRecord({ emailPrefix: 'stf-acc', verified: true });

      const mgrInvite = await createPendingInviteViaApi(teamId, owner.token, manager.email, 'MANAGER');
      const stfInvite = await createPendingInviteViaApi(teamId, owner.token, staff.email, 'STAFF');

      // Visiting /l/invite?token=... leaves the invite untouched so accept still works
      const landingRes = await request(app).get(`/l/invite?token=${mgrInvite.rawToken}`);
      expect(landingRes.status).toBe(200);
      const beforeDbInvite = await db.invite.findUnique({ where: { id: mgrInvite.id } });
      expect(beforeDbInvite?.acceptedAt).toBeNull();

      const ip = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:invite_accept:${ip}`);
      trackedRedisKeys.add(`ratelimit:id:invite_accept:${manager.userId.toLowerCase()}`);
      trackedRedisKeys.add(`ratelimit:id:invite_accept:${staff.userId.toLowerCase()}`);

      const mgrAccept = await request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${manager.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ token: mgrInvite.rawToken });
      expect(mgrAccept.status).toBe(200);
      expect(mgrAccept.body.data).toMatchObject({
        membership: {
          id: expect.any(String),
          teamId,
          userId: manager.userId,
          role: 'MANAGER',
          createdAt: expect.any(String),
        },
        team: {
          id: teamId,
          name,
        },
      });

      const mgrInviteRow = await db.invite.findUnique({ where: { id: mgrInvite.id } });
      expect(mgrInviteRow?.acceptedAt).not.toBeNull();

      const staffAccept = await request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${staff.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ token: stfInvite.rawToken });
      expect(staffAccept.status).toBe(200);
      expect(staffAccept.body.data.membership.role).toBe('STAFF');

      // /me shows the new team with the invited role
      const mgrMe = await request(app)
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${manager.token}`);
      expect(mgrMe.status).toBe(200);
      expect(mgrMe.body.data.memberships).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            teamId,
            role: 'MANAGER',
          }),
        ]),
      );

      // Roster shows both newly accepted members
      const rosterRes = await request(app)
        .get(`/api/v1/teams/${teamId}/members`)
        .set('Authorization', `Bearer ${staff.token}`);
      expect(rosterRes.status).toBe(200);
      const memberIds = (rosterRes.body.data as Array<{ userId: string }>).map((m) => m.userId);
      expect(memberIds).toContain(manager.userId);
      expect(memberIds).toContain(staff.userId);

      // Access works immediately on next request
      const teamAccess = await request(app)
        .get(`/api/v1/teams/${teamId}`)
        .set('Authorization', `Bearer ${staff.token}`);
      expect(teamAccess.status).toBe(200);
      expect(teamAccess.body.data.id).toBe(teamId);
    });

    it('rejects unauthenticated accept with 401 UNAUTHENTICATED and unverified user with 403 EMAIL_NOT_VERIFIED before token lookup', async () => {
      const noAuthRes = await request(app)
        .post('/api/v1/invites/accept')
        .send({ token: newSecretToken() });
      expect(noAuthRes.status).toBe(401);
      expect(noAuthRes.body.error.code).toBe('UNAUTHENTICATED');

      const unverified = await createUserRecord({ emailPrefix: 'unverified', verified: false });
      const ip = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:invite_accept:${ip}`);
      trackedRedisKeys.add(`ratelimit:id:invite_accept:${unverified.userId.toLowerCase()}`);

      // Even with a completely unknown token, unverified check runs BEFORE token lookup (returns 403, not 410)
      const resUnknownToken = await request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${unverified.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ token: newSecretToken() });
      expect(resUnknownToken.status).toBe(403);
      expect(resUnknownToken.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    });

    it('FR-AUTH-07 attacker test: unverified pre-signup cannot log in or hijack invite, and verified owner can later accept', async () => {
      const { teamId, owner } = await createTeamWithOwner('Protected Team');
      trackedRedisKeys.add(`ratelimit:id:invite_create:${owner.userId.toLowerCase()}`);

      const victimEmail = `victim-${nanoid(8).toLowerCase()}@example.com`;
      const attackerPassword = 'AttackerPassword1!';
      const { id: inviteId, rawToken } = await createPendingInviteViaApi(
        teamId,
        owner.token,
        victimEmail,
        'MANAGER',
      );

      // 1. Attacker registers victim email via sign-up and leaves it unverified
      const signupIp = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:signup:${signupIp}`);
      trackedRedisKeys.add(`ratelimit:id:signup:${victimEmail}`);
      const signupRes = await request(app)
        .post('/api/v1/auth/signup')
        .set('X-Forwarded-For', forwardedHeader(signupIp))
        .send({ email: victimEmail, password: attackerPassword });
      expect(signupRes.status).toBe(200);

      const attackerUser = await db.user.findUnique({ where: { email: victimEmail } });
      expect(attackerUser).not.toBeNull();
      createdUserIds.push(attackerUser!.id);
      expect(attackerUser!.emailVerifiedAt).toBeNull();

      // 2. Attacker login attempt gets 403 EMAIL_NOT_VERIFIED
      const loginIp = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:login:${loginIp}`);
      trackedRedisKeys.add(`ratelimit:id:login:${victimEmail}`);
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', forwardedHeader(loginIp))
        .send({ email: victimEmail, password: attackerPassword });
      expect(loginRes.status).toBe(403);
      expect(loginRes.body.error.code).toBe('EMAIL_NOT_VERIFIED');

      // 3. Mint access token directly for unverified user -> accept fails with 403 EMAIL_NOT_VERIFIED
      const attackerSessionId = `ses_${nanoid(12)}`;
      await db.authSession.create({
        data: { id: attackerSessionId, userId: attackerUser!.id, familyId: `fam_${nanoid(12)}` },
      });
      const attackerToken = signAccessToken({ sub: attackerUser!.id, sid: attackerSessionId }, secret);

      const acceptIp = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:invite_accept:${acceptIp}`);
      trackedRedisKeys.add(`ratelimit:id:invite_accept:${attackerUser!.id.toLowerCase()}`);

      const hijackRes = await request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${attackerToken}`)
        .set('X-Forwarded-For', forwardedHeader(acceptIp))
        .send({ token: rawToken });
      expect(hijackRes.status).toBe(403);
      expect(hijackRes.body.error.code).toBe('EMAIL_NOT_VERIFIED');

      // 4. Verify no membership exists and invite stays pending
      const membershipBeforeVerify = await db.membership.findUnique({
        where: { teamId_userId: { teamId, userId: attackerUser!.id } },
      });
      expect(membershipBeforeVerify).toBeNull();
      const pendingInvite = await db.invite.findUnique({ where: { id: inviteId } });
      expect(pendingInvite?.acceptedAt).toBeNull();

      // 5. Verified owner of that email later verifies account and accepts the invite
      await db.user.update({
        where: { id: attackerUser!.id },
        data: { emailVerifiedAt: new Date() },
      });
      const verifiedAccept = await request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${attackerToken}`)
        .set('X-Forwarded-For', forwardedHeader(acceptIp))
        .send({ token: rawToken });
      expect(verifiedAccept.status).toBe(200);
      expect(verifiedAccept.body.data.membership.role).toBe('MANAGER');
    });

    it('wrong verified email gets 403 FORBIDDEN leaking no emails or team name, and leaves invite unconsumed', async () => {
      const { teamId, name, owner } = await createTeamWithOwner('Confidential Bistro');
      trackedRedisKeys.add(`ratelimit:id:invite_create:${owner.userId.toLowerCase()}`);

      const intended = await createUserRecord({ emailPrefix: 'intended-usr', verified: true });
      const wrongUser = await createUserRecord({ emailPrefix: 'wrong-usr', verified: true });
      const { id: inviteId, rawToken } = await createPendingInviteViaApi(
        teamId,
        owner.token,
        intended.email,
        'STAFF',
      );

      const ip = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:invite_accept:${ip}`);
      trackedRedisKeys.add(`ratelimit:id:invite_accept:${wrongUser.userId.toLowerCase()}`);
      trackedRedisKeys.add(`ratelimit:id:invite_accept:${intended.userId.toLowerCase()}`);

      const wrongRes = await request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${wrongUser.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ token: rawToken });

      expect(wrongRes.status).toBe(403);
      expect(wrongRes.body.error).toEqual({
        code: 'FORBIDDEN',
        message: 'This invite was sent to a different email address.',
      });
      const serialized = JSON.stringify(wrongRes.body);
      expect(serialized).not.toContain(intended.email);
      expect(serialized).not.toContain(wrongUser.email);
      expect(serialized).not.toContain(name);

      // Invite was NOT consumed and right user can accept afterward
      const stillPending = await db.invite.findUnique({ where: { id: inviteId } });
      expect(stillPending?.acceptedAt).toBeNull();

      const rightRes = await request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${intended.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ token: rawToken });
      expect(rightRes.status).toBe(200);
      expect(rightRes.body.data.membership.userId).toBe(intended.userId);
    });
  });

  describe('Existing Member, Concurrency, Seat Accounting, and Token Refresh', () => {
    it('returns existing membership (no role change or duplicate) when verified user is already a member, and marks invite accepted', async () => {
      const { teamId, name, owner } = await createTeamWithOwner('Existing Member Team');
      const existingMember = await createUserRecord({ emailPrefix: 'already-mem', verified: true });

      const membershipId = `mem_${nanoid(12)}`;
      await db.membership.create({
        data: {
          id: membershipId,
          teamId,
          userId: existingMember.userId,
          role: 'STAFF',
        },
      });

      const inviteId = `inv_${nanoid(12)}`;
      const rawToken = newSecretToken();
      await db.invite.create({
        data: {
          id: inviteId,
          teamId,
          email: existingMember.email,
          role: 'MANAGER',
          tokenHash: hashToken(rawToken),
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      });

      const ip = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:invite_accept:${ip}`);
      trackedRedisKeys.add(`ratelimit:id:invite_accept:${existingMember.userId.toLowerCase()}`);

      const res = await request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${existingMember.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({ token: rawToken });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        membership: {
          id: membershipId,
          teamId,
          userId: existingMember.userId,
          role: 'STAFF',
        },
        team: {
          id: teamId,
          name,
        },
      });

      const membershipCount = await db.membership.count({
        where: { teamId, userId: existingMember.userId },
      });
      expect(membershipCount).toBe(1);

      const inviteRow = await db.invite.findUnique({ where: { id: inviteId } });
      expect(inviteRow?.acceptedAt).not.toBeNull();
      expect(owner.userId).not.toBe(existingMember.userId);
    });

    it('serializes two parallel accepts of the same token so statuses are [200, 410] with exactly one membership row', async () => {
      const { teamId, owner } = await createTeamWithOwner('Parallel Accept Team');
      trackedRedisKeys.add(`ratelimit:id:invite_create:${owner.userId.toLowerCase()}`);

      const user = await createUserRecord({ emailPrefix: 'parallel', verified: true });
      const { rawToken } = await createPendingInviteViaApi(teamId, owner.token, user.email, 'STAFF');

      const ip = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:invite_accept:${ip}`);
      trackedRedisKeys.add(`ratelimit:id:invite_accept:${user.userId.toLowerCase()}`);

      const [resA, resB] = await Promise.all([
        request(app)
          .post('/api/v1/invites/accept')
          .set('Authorization', `Bearer ${user.token}`)
          .set('X-Forwarded-For', forwardedHeader(ip))
          .send({ token: rawToken }),
        request(app)
          .post('/api/v1/invites/accept')
          .set('Authorization', `Bearer ${user.token}`)
          .set('X-Forwarded-For', forwardedHeader(ip))
          .send({ token: rawToken }),
      ]);

      expect([resA.status, resB.status].sort((a, b) => a - b)).toEqual([200, 410]);
      const failedRes = resA.status === 410 ? resA : resB;
      expect(failedRes.body.error.code).toBe('TOKEN_USED');

      const count = await db.membership.count({ where: { teamId, userId: user.userId } });
      expect(count).toBe(1);
    });

    it('allows accepting one of 4 pending invites when team is full at 5/5 (Owner + 4 pending), keeping seats in use at 5', async () => {
      const { teamId, owner } = await createTeamWithOwner('Full 5-Seat Team');
      trackedRedisKeys.add(`ratelimit:id:invite_create:${owner.userId.toLowerCase()}`);

      const invitees = await Promise.all([
        createUserRecord({ emailPrefix: 'seat1', verified: true }),
        createUserRecord({ emailPrefix: 'seat2', verified: true }),
        createUserRecord({ emailPrefix: 'seat3', verified: true }),
        createUserRecord({ emailPrefix: 'seat4', verified: true }),
      ]);

      const tokens: string[] = [];
      for (const u of invitees) {
        const created = await createPendingInviteViaApi(teamId, owner.token, u.email, 'STAFF');
        tokens.push(created.rawToken);
      }

      // 6th seat is rejected before accept
      const sixthIp = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:invite_create:${sixthIp}`);
      const fullRes = await request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(sixthIp))
        .send({ email: 'sixth-before@example.com', role: 'STAFF' });
      expect(fullRes.status).toBe(409);
      expect(fullRes.body.error.code).toBe('SEAT_LIMIT_REACHED');

      // Accepting one of the 4 pending invites succeeds despite 5/5 seats in use
      const acceptIp = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:invite_accept:${acceptIp}`);
      trackedRedisKeys.add(`ratelimit:id:invite_accept:${invitees[0].userId.toLowerCase()}`);

      const acceptRes = await request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${invitees[0].token}`)
        .set('X-Forwarded-For', forwardedHeader(acceptIp))
        .send({ token: tokens[0] });
      expect(acceptRes.status).toBe(200);

      const members = await db.membership.count({ where: { teamId } });
      const pending = await db.invite.count({
        where: { teamId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      });
      expect(members).toBe(2);
      expect(pending).toBe(3);
      expect(members + pending).toBe(TEAM_ENTRY_PLAN_SEAT_LIMIT);
    });

    it('invalidates the OLD token after invite refresh (410 on preview and accept) while NEW token succeeds', async () => {
      const { teamId, owner } = await createTeamWithOwner('Refresh Invite Team');
      trackedRedisKeys.add(`ratelimit:id:invite_create:${owner.userId.toLowerCase()}`);

      const invitee = await createUserRecord({ emailPrefix: 'refreshed', verified: true });
      const firstInvite = await createPendingInviteViaApi(teamId, owner.token, invitee.email, 'STAFF');
      const secondInvite = await createPendingInviteViaApi(teamId, owner.token, invitee.email, 'MANAGER');
      expect(secondInvite.id).toBe(firstInvite.id);
      expect(secondInvite.rawToken).not.toBe(firstInvite.rawToken);

      const previewIp = nextTestIp();
      const acceptIp = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:invite_preview:${previewIp}`);
      trackedRedisKeys.add(`ratelimit:ip:invite_accept:${acceptIp}`);
      trackedRedisKeys.add(`ratelimit:id:invite_accept:${invitee.userId.toLowerCase()}`);

      const oldPreview = await request(app)
        .post('/api/v1/invites/preview')
        .set('X-Forwarded-For', forwardedHeader(previewIp))
        .send({ token: firstInvite.rawToken });
      expect(oldPreview.status).toBe(410);
      expect(oldPreview.body.error.code).toBe('TOKEN_USED');

      const oldAccept = await request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${invitee.token}`)
        .set('X-Forwarded-For', forwardedHeader(acceptIp))
        .send({ token: firstInvite.rawToken });
      expect(oldAccept.status).toBe(410);
      expect(oldAccept.body.error.code).toBe('TOKEN_USED');

      const newPreview = await request(app)
        .post('/api/v1/invites/preview')
        .set('X-Forwarded-For', forwardedHeader(previewIp))
        .send({ token: secondInvite.rawToken });
      expect(newPreview.status).toBe(200);
      expect(newPreview.body.data.role).toBe('MANAGER');

      const newAccept = await request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${invitee.token}`)
        .set('X-Forwarded-For', forwardedHeader(acceptIp))
        .send({ token: secondInvite.rawToken });
      expect(newAccept.status).toBe(200);
      expect(newAccept.body.data.membership.role).toBe('MANAGER');
    });
  });

  describe('Rate Limits, Limiter Precedence, Fail-Closed 503, and Request Log Redaction', () => {
    it('enforces 30/hr per IP on preview (before validation), returning 429 with Retry-After', async () => {
      const ip = nextTestIp();
      const ipKey = `ratelimit:ip:invite_preview:${ip}`;
      trackedRedisKeys.add(ipKey);
      await redis.del(ipKey);

      for (let i = 0; i < INVITE_PREVIEW_IP_LIMIT; i += 1) {
        const res = await request(app)
          .post('/api/v1/invites/preview')
          .set('X-Forwarded-For', forwardedHeader(ip))
          .send({ token: 'unknown-token-val' });
        expect(res.status).toBe(410);
      }

      // 31st request hits 429 even with malformed body (proving limiter runs before body validation)
      const blocked = await request(app)
        .post('/api/v1/invites/preview')
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({});
      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe('RATE_LIMITED');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    });

    it('enforces 20/hr per user and 30/hr per IP on accept (before validation), returning 429 with Retry-After', async () => {
      const user1 = await createUserRecord({ emailPrefix: 'rl-acc-1', verified: true });
      const user2 = await createUserRecord({ emailPrefix: 'rl-acc-2', verified: true });
      const sharedIp = nextTestIp();
      const ipKey = `ratelimit:ip:invite_accept:${sharedIp}`;
      const user1Key = `ratelimit:id:invite_accept:${user1.userId.toLowerCase()}`;
      const user2Key = `ratelimit:id:invite_accept:${user2.userId.toLowerCase()}`;
      trackedRedisKeys.add(ipKey);
      trackedRedisKeys.add(user1Key);
      trackedRedisKeys.add(user2Key);
      await redis.del(ipKey, user1Key, user2Key);

      // User 1 makes 20 requests -> allowed (410 unknown token); 21st hits 20/hr per-user limit (before validation)
      for (let i = 0; i < INVITE_ACCEPT_USER_LIMIT; i += 1) {
        const res = await request(app)
          .post('/api/v1/invites/accept')
          .set('Authorization', `Bearer ${user1.token}`)
          .set('X-Forwarded-For', forwardedHeader(sharedIp))
          .send({ token: 'unknown-token-val' });
        expect(res.status).toBe(410);
      }
      const userBlocked = await request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${user1.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(userBlocked.status).toBe(429);
      expect(userBlocked.body.error.code).toBe('RATE_LIMITED');
      expect(Number(userBlocked.headers['retry-after'])).toBeGreaterThan(0);

      // Shared IP already has 20 hits; User 2 can make remaining (30 - 20 = 10) requests before hitting IP cap
      const remainingIpBudget = INVITE_ACCEPT_IP_LIMIT - INVITE_ACCEPT_USER_LIMIT;
      for (let i = 0; i < remainingIpBudget; i += 1) {
        const res = await request(app)
          .post('/api/v1/invites/accept')
          .set('Authorization', `Bearer ${user2.token}`)
          .set('X-Forwarded-For', forwardedHeader(sharedIp))
          .send({ token: 'unknown-token-val' });
        expect(res.status).toBe(410);
      }
      const ipBlocked = await request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${user2.token}`)
        .set('X-Forwarded-For', forwardedHeader(sharedIp))
        .send({});
      expect(ipBlocked.status).toBe(429);
      expect(ipBlocked.body.error.code).toBe('RATE_LIMITED');
      expect(Number(ipBlocked.headers['retry-after'])).toBeGreaterThan(0);
    });

    it('fails closed with 503 INTERNAL on both preview and accept (before validation) when Redis is down', async () => {
      const user = await createUserRecord({ emailPrefix: 'redis-down', verified: true });
      vi.spyOn(redis, 'eval').mockRejectedValue(new Error('ECONNREFUSED redis down'));

      const previewRes = await request(app)
        .post('/api/v1/invites/preview')
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(previewRes.status).toBe(503);
      expect(previewRes.body.error).toEqual({
        code: 'INTERNAL',
        message: 'Service temporarily unavailable',
      });

      const acceptRes = await request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${user.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({});
      expect(acceptRes.status).toBe(503);
      expect(acceptRes.body.error).toEqual({
        code: 'INTERNAL',
        message: 'Service temporarily unavailable',
      });
    });

    it('omits invite tokens from captured HTTP request logs on GET /l/invite and redacts req.body.token on preview/accept', async () => {
      const logChunks: string[] = [];
      const testLogger = createLogger(
        {
          level: 'info',
          redact: {
            paths: REDACTED_PATHS,
            censor: '[REDACTED]',
          },
        },
        {
          write: (chunk: string) => {
            logChunks.push(chunk);
            return true;
          },
        } as unknown as import('pino').DestinationStream,
      );

      const loggingApp = express();
      loggingApp.set('trust proxy', 3);
      loggingApp.use(requestIdMiddleware);
      loggingApp.use(
        pinoHttp({
          logger: testLogger,
          serializers: {
            req: (req: IncomingMessage) => {
              const serialized = stdSerializers.req(req);
              if (typeof serialized.url === 'string') {
                serialized.url = sanitizeUrl(serialized.url) as string;
              }
              const rawReq = req as { originalUrl?: string };
              if (typeof rawReq.originalUrl === 'string') {
                (serialized as { originalUrl?: string }).originalUrl = sanitizeUrl(rawReq.originalUrl);
              }
              return serialized;
            },
          },
          redact: {
            paths: REDACTED_PATHS,
            censor: '[REDACTED]',
          },
        }),
      );
      loggingApp.use(express.json());
      const redactionAuditChunks: string[] = [];
      const rawRedactionLogger = (await import('pino')).default(
        {
          level: 'info',
          redact: {
            paths: REDACTED_PATHS,
            censor: '[REDACTED]',
          },
        },
        {
          write: (chunk: string) => {
            redactionAuditChunks.push(chunk);
            return true;
          },
        } as unknown as import('pino').DestinationStream,
      );

      loggingApp.use((req, _res, next) => {
        if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
          req.log.info({ body: req.body }, 'Request body audit');
          rawRedactionLogger.info({ req: { body: req.body } }, 'Raw req.body audit');
        }
        next();
      });
      loggingApp.use('/l', landingRouter);
      loggingApp.use('/api/v1/invites', createInviteActionsRouter());
      loggingApp.use(errorHandler);

      const landingSecret = 'SECRET_INVITE_LANDING_TOKEN_0123456789abcde';
      const landingRes = await request(loggingApp).get(`/l/invite?token=${landingSecret}`);
      expect(landingRes.status).toBe(200);

      const previewSecret = 'SECRET_INVITE_PREVIEW_TOKEN_0123456789abcde';
      const previewIp = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:invite_preview:${previewIp}`);
      await request(loggingApp)
        .post('/api/v1/invites/preview')
        .set('X-Forwarded-For', forwardedHeader(previewIp))
        .send({ token: previewSecret });

      const user = await createUserRecord({ emailPrefix: 'log-audit', verified: true });
      const acceptSecret = 'SECRET_INVITE_ACCEPT_TOKEN_0123456789abcdef';
      const acceptIp = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:invite_accept:${acceptIp}`);
      trackedRedisKeys.add(`ratelimit:id:invite_accept:${user.userId.toLowerCase()}`);
      await request(loggingApp)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${user.token}`)
        .set('X-Forwarded-For', forwardedHeader(acceptIp))
        .send({ token: acceptSecret });

      const fullLogs = logChunks.join('\n') + '\n' + redactionAuditChunks.join('\n');
      expect(fullLogs).not.toContain(landingSecret);
      expect(fullLogs).not.toContain(previewSecret);
      expect(fullLogs).not.toContain(acceptSecret);

      const parsed = logChunks.filter((c) => c.trim()).map((c) => JSON.parse(c));
      const landingLog = parsed.find((entry) => entry.req?.url?.includes('/l/invite'));
      expect(landingLog?.req?.url).toBe('/l/invite?token=[REDACTED]');

      const bodyLogs = parsed.filter((entry) => entry.body?.token !== undefined);
      expect(bodyLogs.length).toBeGreaterThanOrEqual(2);
      for (const entry of bodyLogs) {
        expect(entry.body.token).toBe('[REDACTED]');
      }

      expect(REDACTED_PATHS).toContain('req.body.token');
      const parsedRaw = redactionAuditChunks.filter((c) => c.trim()).map((c) => JSON.parse(c));
      const rawBodyLogs = parsedRaw.filter((entry) => entry.req?.body?.token !== undefined);
      expect(rawBodyLogs.length).toBeGreaterThanOrEqual(2);
      for (const entry of rawBodyLogs) {
        expect(entry.req.body.token).toBe('[REDACTED]');
      }
    });
  });
});
