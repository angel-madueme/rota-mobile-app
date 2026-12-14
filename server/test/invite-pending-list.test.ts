import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { nanoid } from 'nanoid';
import type { Transporter } from 'nodemailer';
import { app } from '../src/app.js';
import { getGlobal } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { signAccessToken, hashToken, newSecretToken } from '../src/lib/tokens.js';
import { config, DEV_JWT_ACCESS_SECRET_PLACEHOLDER } from '../src/config/env.js';
import { defaultEmailQueue, EmailJobData } from '../src/lib/email/queue.js';
import { buildRosterVersionKey, getCacheVersion } from '../src/lib/cache.js';
import { TEAM_INITIAL_STATUS } from '../src/modules/teams/teams.constants.js';

describe('First-Run Pending Invites List and In-App Accept (GET /invites/pending, POST /invites/:inviteId/accept)', () => {
  const db = getGlobal('write');
  const redis = getRedis();
  const secret = config.JWT_ACCESS_SECRET || DEV_JWT_ACCESS_SECRET_PLACEHOLDER;

  const createdUserIds: string[] = [];
  const createdTeamIds: string[] = [];
  const trackedRedisKeys = new Set<string>();
  const originalTransporter = defaultEmailQueue.getTransporter();

  let ipCounter = 210;

  function nextTestIp(): string {
    ipCounter += 1;
    const third = Math.floor(ipCounter / 200) + 130;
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

  async function createTeamWithOwner(name = 'Coastline Bistro') {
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

  async function insertInvite(params: {
    teamId: string;
    email: string;
    role?: 'MANAGER' | 'STAFF';
    createdAt?: Date;
    expiresAt?: Date;
    acceptedAt?: Date | null;
    revokedAt?: Date | null;
  }): Promise<string> {
    const id = `inv_${nanoid(12)}`;
    const raw = newSecretToken();
    await db.invite.create({
      data: {
        id,
        teamId: params.teamId,
        email: params.email.trim().toLowerCase(),
        role: params.role ?? 'STAFF',
        tokenHash: hashToken(raw),
        createdAt: params.createdAt ?? new Date(),
        expiresAt: params.expiresAt ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        acceptedAt: params.acceptedAt ?? null,
        revokedAt: params.revokedAt ?? null,
      },
    });
    return id;
  }

  beforeAll(async () => {
    if (redis.status === 'wait') {
      await redis.connect();
    }
    const fakeTransporter = {
      sendMail: async () => ({ messageId: 'fake-pending-list-msg' }),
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
    if (createdTeamIds.length > 0) {
      for (const teamId of createdTeamIds) {
        trackedRedisKeys.add(buildRosterVersionKey(teamId));
      }
      await db.invite.deleteMany({ where: { teamId: { in: createdTeamIds } } });
      await db.membership.deleteMany({ where: { teamId: { in: createdTeamIds } } });
      await db.team.deleteMany({ where: { id: { in: createdTeamIds } } });
    }
    if (trackedRedisKeys.size > 0) {
      await redis.del(...Array.from(trackedRedisKeys));
    }
    if (createdUserIds.length > 0) {
      await db.oneTimeToken.deleteMany({ where: { userId: { in: createdUserIds } } });
      await db.authSession.deleteMany({ where: { userId: { in: createdUserIds } } });
      await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it('requires authentication and verified email for GET /invites/pending, and rejects unexpected query params', async () => {
    const unauthRes = await request(app).get('/api/v1/invites/pending');
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.body.error.code).toBe('UNAUTHENTICATED');

    const unverified = await createUserRecord({ emailPrefix: 'unverified-list', verified: false });
    const team = await createTeamWithOwner('Hidden Kitchen');
    await insertInvite({ teamId: team.teamId, email: unverified.email, role: 'STAFF' });

    const ip1 = nextTestIp();
    trackedRedisKeys.add(`ratelimit:ip:invite_pending_list:${ip1}`);
    trackedRedisKeys.add(`ratelimit:id:invite_pending_list:${unverified.userId.toLowerCase()}`);

    const unverifiedRes = await request(app)
      .get('/api/v1/invites/pending')
      .set('Authorization', `Bearer ${unverified.token}`)
      .set('X-Forwarded-For', forwardedHeader(ip1));

    expect(unverifiedRes.status).toBe(403);
    expect(unverifiedRes.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const verified = await createUserRecord({ emailPrefix: 'verified-query', verified: true });
    const ip2 = nextTestIp();
    trackedRedisKeys.add(`ratelimit:ip:invite_pending_list:${ip2}`);
    trackedRedisKeys.add(`ratelimit:id:invite_pending_list:${verified.userId.toLowerCase()}`);

    const badQueryRes = await request(app)
      .get('/api/v1/invites/pending?teamId=abc')
      .set('Authorization', `Bearer ${verified.token}`)
      .set('X-Forwarded-For', forwardedHeader(ip2));

    expect(badQueryRes.status).toBe(400);
    expect(badQueryRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('lists only active, unaccepted, unrevoked, unexpired invites for the verified user with minimum fields, newest first', async () => {
    const recipient = await createUserRecord({ emailPrefix: 'recipient', verified: true });
    const otherUser = await createUserRecord({ emailPrefix: 'other', verified: true });

    const teamOld = await createTeamWithOwner('Old Bakery');
    const teamNew = await createTeamWithOwner('Harbour Cafe');
    const teamExpired = await createTeamWithOwner('Expired Bistro');
    const teamRevoked = await createTeamWithOwner('Revoked Grill');
    const teamAccepted = await createTeamWithOwner('Accepted Diner');
    const teamOther = await createTeamWithOwner('Other Place');

    const olderId = await insertInvite({
      teamId: teamOld.teamId,
      email: recipient.email,
      role: 'STAFF',
      createdAt: new Date(Date.now() - 60_000),
    });
    const newerId = await insertInvite({
      teamId: teamNew.teamId,
      email: recipient.email,
      role: 'MANAGER',
      createdAt: new Date(Date.now() - 10_000),
    });
    await insertInvite({
      teamId: teamExpired.teamId,
      email: recipient.email,
      expiresAt: new Date(Date.now() - 5_000),
    });
    await insertInvite({
      teamId: teamRevoked.teamId,
      email: recipient.email,
      revokedAt: new Date(Date.now() - 5_000),
    });
    await insertInvite({
      teamId: teamAccepted.teamId,
      email: recipient.email,
      acceptedAt: new Date(Date.now() - 5_000),
    });
    await insertInvite({
      teamId: teamOther.teamId,
      email: otherUser.email,
      role: 'MANAGER',
    });

    const ip = nextTestIp();
    trackedRedisKeys.add(`ratelimit:ip:invite_pending_list:${ip}`);
    trackedRedisKeys.add(`ratelimit:id:invite_pending_list:${recipient.userId.toLowerCase()}`);

    const res = await request(app)
      .get('/api/v1/invites/pending')
      .set('Authorization', `Bearer ${recipient.token}`)
      .set('X-Forwarded-For', forwardedHeader(ip));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      { id: newerId, teamName: 'Harbour Cafe', role: 'MANAGER' },
      { id: olderId, teamName: 'Old Bakery', role: 'STAFF' },
    ]);
    for (const row of res.body.data as Array<Record<string, unknown>>) {
      expect(Object.keys(row).sort()).toEqual(['id', 'role', 'teamName']);
    }
  });

  it('accepts an invite by id for the verified matching email, updates roster cache, and clears it from pending', async () => {
    const invitee = await createUserRecord({ emailPrefix: 'accept-id', verified: true });
    const team = await createTeamWithOwner('South Dock');
    const inviteId = await insertInvite({
      teamId: team.teamId,
      email: invitee.email,
      role: 'MANAGER',
    });

    const versionBefore = Number(await getCacheVersion(buildRosterVersionKey(team.teamId)));
    const ip = nextTestIp();
    trackedRedisKeys.add(`ratelimit:ip:invite_accept:${ip}`);
    trackedRedisKeys.add(`ratelimit:id:invite_accept:${invitee.userId.toLowerCase()}`);

    const acceptRes = await request(app)
      .post(`/api/v1/invites/${inviteId}/accept`)
      .set('Authorization', `Bearer ${invitee.token}`)
      .set('X-Forwarded-For', forwardedHeader(ip))
      .send({});

    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.team).toEqual({
      id: team.teamId,
      name: 'South Dock',
    });
    expect(acceptRes.body.data.membership).toMatchObject({
      teamId: team.teamId,
      userId: invitee.userId,
      role: 'MANAGER',
    });

    const versionAfter = Number(await getCacheVersion(buildRosterVersionKey(team.teamId)));
    expect(versionAfter).toBeGreaterThan(versionBefore);

    const ipList = nextTestIp();
    trackedRedisKeys.add(`ratelimit:ip:invite_pending_list:${ipList}`);
    trackedRedisKeys.add(`ratelimit:id:invite_pending_list:${invitee.userId.toLowerCase()}`);

    const listRes = await request(app)
      .get('/api/v1/invites/pending')
      .set('Authorization', `Bearer ${invitee.token}`)
      .set('X-Forwarded-For', forwardedHeader(ipList));

    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toEqual([]);
  });

  it('returns 404 NOT_FOUND for unknown or wrong-email invites (even if expired) and 403 EMAIL_NOT_VERIFIED for unverified users', async () => {
    const target = await createUserRecord({ emailPrefix: 'target-404', verified: true });
    const stranger = await createUserRecord({ emailPrefix: 'stranger-404', verified: true });
    const unverifiedAttacker = await createUserRecord({ emailPrefix: 'unver-att', verified: false });

    const team = await createTeamWithOwner('Vault Kitchen');
    const activeInviteId = await insertInvite({
      teamId: team.teamId,
      email: target.email,
      role: 'STAFF',
    });
    const expiredTargetInviteId = await insertInvite({
      teamId: team.teamId,
      email: target.email,
      expiresAt: new Date(Date.now() - 10_000),
    });

    const ipStranger1 = nextTestIp();
    trackedRedisKeys.add(`ratelimit:ip:invite_accept:${ipStranger1}`);
    trackedRedisKeys.add(`ratelimit:id:invite_accept:${stranger.userId.toLowerCase()}`);

    const wrongEmailRes = await request(app)
      .post(`/api/v1/invites/${activeInviteId}/accept`)
      .set('Authorization', `Bearer ${stranger.token}`)
      .set('X-Forwarded-For', forwardedHeader(ipStranger1))
      .send({});

    expect(wrongEmailRes.status).toBe(404);
    expect(wrongEmailRes.body.error.code).toBe('NOT_FOUND');

    const ipStranger2 = nextTestIp();
    trackedRedisKeys.add(`ratelimit:ip:invite_accept:${ipStranger2}`);
    const wrongExpiredRes = await request(app)
      .post(`/api/v1/invites/${expiredTargetInviteId}/accept`)
      .set('Authorization', `Bearer ${stranger.token}`)
      .set('X-Forwarded-For', forwardedHeader(ipStranger2))
      .send({});

    expect(wrongExpiredRes.status).toBe(404);
    expect(wrongExpiredRes.body.error.code).toBe('NOT_FOUND');

    const ipStranger3 = nextTestIp();
    trackedRedisKeys.add(`ratelimit:ip:invite_accept:${ipStranger3}`);
    const missingRes = await request(app)
      .post('/api/v1/invites/inv_does_not_exist/accept')
      .set('Authorization', `Bearer ${stranger.token}`)
      .set('X-Forwarded-For', forwardedHeader(ipStranger3))
      .send({});

    expect(missingRes.status).toBe(404);
    expect(missingRes.body.error.code).toBe('NOT_FOUND');

    const ipUnver = nextTestIp();
    trackedRedisKeys.add(`ratelimit:ip:invite_accept:${ipUnver}`);
    trackedRedisKeys.add(`ratelimit:id:invite_accept:${unverifiedAttacker.userId.toLowerCase()}`);
    const unverRes = await request(app)
      .post(`/api/v1/invites/${activeInviteId}/accept`)
      .set('Authorization', `Bearer ${unverifiedAttacker.token}`)
      .set('X-Forwarded-For', forwardedHeader(ipUnver))
      .send({});

    expect(unverRes.status).toBe(403);
    expect(unverRes.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const inviteStillPending = await db.invite.findUnique({ where: { id: activeInviteId } });
    expect(inviteStillPending?.acceptedAt).toBeNull();
  });

  it('returns 410 TOKEN_USED for own expired, revoked, or already accepted invites and rejects unknown body keys', async () => {
    const invitee = await createUserRecord({ emailPrefix: 'own-invalid', verified: true });
    const team = await createTeamWithOwner('Corner Bakehouse');

    const expiredId = await insertInvite({
      teamId: team.teamId,
      email: invitee.email,
      expiresAt: new Date(Date.now() - 5_000),
    });
    const revokedId = await insertInvite({
      teamId: team.teamId,
      email: invitee.email,
      revokedAt: new Date(Date.now() - 5_000),
    });
    const acceptedId = await insertInvite({
      teamId: team.teamId,
      email: invitee.email,
      acceptedAt: new Date(Date.now() - 5_000),
    });

    for (const badId of [expiredId, revokedId, acceptedId]) {
      const ip = nextTestIp();
      trackedRedisKeys.add(`ratelimit:ip:invite_accept:${ip}`);
      trackedRedisKeys.add(`ratelimit:id:invite_accept:${invitee.userId.toLowerCase()}`);

      const res = await request(app)
        .post(`/api/v1/invites/${badId}/accept`)
        .set('Authorization', `Bearer ${invitee.token}`)
        .set('X-Forwarded-For', forwardedHeader(ip))
        .send({});

      expect(res.status).toBe(410);
      expect(res.body.error.code).toBe('TOKEN_USED');
    }

    const ipExtra = nextTestIp();
    trackedRedisKeys.add(`ratelimit:ip:invite_accept:${ipExtra}`);
    const extraFieldRes = await request(app)
      .post(`/api/v1/invites/${expiredId}/accept`)
      .set('Authorization', `Bearer ${invitee.token}`)
      .set('X-Forwarded-For', forwardedHeader(ipExtra))
      .send({ role: 'OWNER' });

    expect(extraFieldRes.status).toBe(400);
    expect(extraFieldRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('serializes concurrent accept requests for the same inviteId cleanly (one 200, one 410 TOKEN_USED)', async () => {
    const invitee = await createUserRecord({ emailPrefix: 'concurrent-id', verified: true });
    const team = await createTeamWithOwner('Pier Kitchen');
    const inviteId = await insertInvite({
      teamId: team.teamId,
      email: invitee.email,
      role: 'STAFF',
    });

    const ipA = nextTestIp();
    const ipB = nextTestIp();
    trackedRedisKeys.add(`ratelimit:ip:invite_accept:${ipA}`);
    trackedRedisKeys.add(`ratelimit:ip:invite_accept:${ipB}`);
    trackedRedisKeys.add(`ratelimit:id:invite_accept:${invitee.userId.toLowerCase()}`);

    const [resA, resB] = await Promise.all([
      request(app)
        .post(`/api/v1/invites/${inviteId}/accept`)
        .set('Authorization', `Bearer ${invitee.token}`)
        .set('X-Forwarded-For', forwardedHeader(ipA))
        .send({}),
      request(app)
        .post(`/api/v1/invites/${inviteId}/accept`)
        .set('Authorization', `Bearer ${invitee.token}`)
        .set('X-Forwarded-For', forwardedHeader(ipB))
        .send({}),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 410]);

    const memberships = await db.membership.findMany({
      where: { teamId: team.teamId, userId: invitee.userId },
    });
    expect(memberships).toHaveLength(1);
  });

  it('preserves existing membership and marks invite accepted when already a member', async () => {
    const member = await createUserRecord({ emailPrefix: 'already-member', verified: true });
    const team = await createTeamWithOwner('Pier Two');
    await db.membership.create({
      data: {
        id: `mem_${nanoid(12)}`,
        teamId: team.teamId,
        userId: member.userId,
        role: 'MANAGER',
      },
    });
    const inviteId = await insertInvite({
      teamId: team.teamId,
      email: member.email,
      role: 'STAFF',
    });

    const ip = nextTestIp();
    trackedRedisKeys.add(`ratelimit:ip:invite_accept:${ip}`);
    trackedRedisKeys.add(`ratelimit:id:invite_accept:${member.userId.toLowerCase()}`);

    const res = await request(app)
      .post(`/api/v1/invites/${inviteId}/accept`)
      .set('Authorization', `Bearer ${member.token}`)
      .set('X-Forwarded-For', forwardedHeader(ip))
      .send({});

    expect(res.status).toBe(200);
    expect(res.body.data.membership.role).toBe('MANAGER');

    const updatedInvite = await db.invite.findUnique({ where: { id: inviteId } });
    expect(updatedInvite?.acceptedAt).not.toBeNull();
  });

  it('fails closed with 503 INTERNAL when Redis is unavailable on pending list and id-accept routes', async () => {
    const user = await createUserRecord({ emailPrefix: 'redis-down', verified: true });
    vi.spyOn(redis, 'eval').mockRejectedValue(new Error('Redis connection refused'));

    const listRes = await request(app)
      .get('/api/v1/invites/pending')
      .set('Authorization', `Bearer ${user.token}`);

    expect(listRes.status).toBe(503);
    expect(listRes.body.error.code).toBe('INTERNAL');

    const acceptRes = await request(app)
      .post('/api/v1/invites/inv_any/accept')
      .set('Authorization', `Bearer ${user.token}`)
      .send({});

    expect(acceptRes.status).toBe(503);
    expect(acceptRes.body.error.code).toBe('INTERNAL');
  });
});
