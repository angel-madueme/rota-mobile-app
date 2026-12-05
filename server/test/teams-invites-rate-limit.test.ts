import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { nanoid } from 'nanoid';
import { app } from '../src/app.js';
import { getGlobal } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { hashToken, newSecretToken, signAccessToken } from '../src/lib/tokens.js';
import { config, DEV_JWT_ACCESS_SECRET_PLACEHOLDER } from '../src/config/env.js';
import { TEAM_INITIAL_STATUS } from '../src/modules/teams/teams.constants.js';

describe('Per-User Rate Limit on Teams & Invites Routes (FR-SYS-05)', () => {
  const db = getGlobal('write');
  const redis = getRedis();
  const secret = config.JWT_ACCESS_SECRET || DEV_JWT_ACCESS_SECRET_PLACEHOLDER;

  const createdUserIds: string[] = [];
  const createdTeamIds: string[] = [];
  const trackedRedisKeys = new Set<string>();
  let ipCounter = 40;

  function nextTestIp(): string {
    ipCounter += 1;
    const fourth = (ipCounter % 200) + 10;
    const ip = `203.0.114.${fourth}`;
    trackedRedisKeys.add(`ratelimit:ip:general:${ip}`);
    trackedRedisKeys.add(`ratelimit:ip:invite_preview:${ip}`);
    trackedRedisKeys.add(`ratelimit:ip:invite_accept:${ip}`);
    trackedRedisKeys.add(`ratelimit:ip:invite_create:${ip}`);
    return ip;
  }

  function forwardedHeader(ip: string): string {
    return `${ip}, 162.158.1.1, 10.0.1.2`;
  }

  async function createVerifiedUser() {
    const userId = `usr_${nanoid(12)}`;
    const email = `rl-${userId.toLowerCase()}@example.com`;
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
    trackedRedisKeys.add(`ratelimit:id:invite_create:${userId.toLowerCase()}`);
    const token = signAccessToken({ sub: userId, sid: sessionId }, secret);
    return { userId, email, token };
  }

  async function createTeamFixture() {
    const owner = await createVerifiedUser();
    const teamId = `team_${nanoid(12)}`;
    await db.team.create({
      data: {
        id: teamId,
        name: 'Rate Limit Bistro',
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
    trackedRedisKeys.add(`ratelimit:id:invite_create_team:${teamId.toLowerCase()}`);
    return { teamId, owner };
  }

  beforeAll(async () => {
    if (redis.status === 'wait') {
      await redis.connect();
    }
  });

  afterAll(async () => {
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

  it('enforces perUserRateLimit (600/min) across authenticated routes in teams.routes.ts and invites.routes.ts', async () => {
    const { teamId, owner } = await createTeamFixture();
    const userLimitKey = `ratelimit:id:user:${owner.userId.toLowerCase()}`;

    // Create a pending invite so DELETE /invites/:inviteId and POST /invites/preview have a valid target
    const rawInviteToken = newSecretToken();
    const inviteId = `inv_${nanoid(12)}`;
    await db.invite.create({
      data: {
        id: inviteId,
        teamId,
        email: owner.email,
        role: 'STAFF',
        tokenHash: hashToken(rawInviteToken),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    // Seed Redis counter at 599 so request #600 passes and #601 is blocked with 429
    await redis.set(userLimitKey, '599', 'EX', 60);

    const okRes = await request(app)
      .get(`/api/v1/teams/${teamId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(okRes.status).toBe(200);
    expect(await redis.get(userLimitKey)).toBe('600');

    const authenticatedRequests = [
      request(app)
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ name: 'Blocked Team', timeZone: 'UTC' }),
      request(app)
        .get(`/api/v1/teams/${teamId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp())),
      request(app)
        .patch(`/api/v1/teams/${teamId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ name: 'Blocked Rename' }),
      request(app)
        .get(`/api/v1/teams/${teamId}/members`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp())),
      request(app)
        .post(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ email: 'blocked@example.com', role: 'STAFF' }),
      request(app)
        .get(`/api/v1/teams/${teamId}/invites`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp())),
      request(app)
        .delete(`/api/v1/teams/${teamId}/invites/${inviteId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp())),
      request(app)
        .post('/api/v1/invites/accept')
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
        .send({ token: rawInviteToken }),
    ];

    for (const reqTest of authenticatedRequests) {
      const blocked = await reqTest;
      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe('RATE_LIMITED');
      expect(blocked.headers['retry-after']).toBeDefined();
    }

    // Verify public POST /invites/preview does NOT check or increment perUserRateLimit
    const previewRes = await request(app)
      .post('/api/v1/invites/preview')
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({ token: rawInviteToken });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.teamName).toBe('Rate Limit Bistro');
  });

  it('increments the shared perUserRateLimit counter on teams and invites routes', async () => {
    const { teamId, owner } = await createTeamFixture();
    const userLimitKey = `ratelimit:id:user:${owner.userId.toLowerCase()}`;

    expect(await redis.exists(userLimitKey)).toBe(0);

    const res1 = await request(app)
      .get(`/api/v1/teams/${teamId}/members`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(res1.status).toBe(200);
    expect(await redis.get(userLimitKey)).toBe('1');

    const res2 = await request(app)
      .get(`/api/v1/teams/${teamId}/invites`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
    expect(res2.status).toBe(200);
    expect(await redis.get(userLimitKey)).toBe('2');
  });
});
