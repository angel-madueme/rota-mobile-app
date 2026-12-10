import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import { systemClock } from '../src/lib/clock.js';
import { nanoid } from 'nanoid';
import { app } from '../src/app.js';
import { config, DEV_JWT_ACCESS_SECRET_PLACEHOLDER } from '../src/config/env.js';
import { buildCalendarVersionKey } from '../src/lib/cache.js';
import { getGlobal, getShardClient } from '../src/lib/db.js';
import { getRedis } from '../src/lib/redis.js';
import { assignShardIndex } from '../src/lib/shard-routing.js';
import { signAccessToken } from '../src/lib/tokens.js';
import { ShiftsRepository } from '../src/modules/shifts/shifts.repository.js';
import { TEAM_INITIAL_STATUS } from '../src/modules/teams/teams.constants.js';
import type { Role } from '../src/generated/global/index.js';

describe('Swap consent API', () => {
  const db = getGlobal('write');
  const redis = getRedis();
  const secret = config.JWT_ACCESS_SECRET || DEV_JWT_ACCESS_SECRET_PLACEHOLDER;

  const createdUserIds: string[] = [];
  const createdTeamIds: Array<{ id: string; shardIndex: number }> = [];
  const trackedRedisKeys = new Set<string>();
  let ipCounter = 20;

  function nextTestIp(): string {
    ipCounter += 1;
    const third = Math.floor(ipCounter / 200) + 180;
    const fourth = (ipCounter % 200) + 10;
    const ip = `203.0.${third}.${fourth}`;
    trackedRedisKeys.add(`ratelimit:ip:general:${ip}`);
    return ip;
  }

  function forwardedHeader(ip: string): string {
    return `${ip}, 162.158.1.1, 10.0.1.2`;
  }

  function futureWindow(offsetHours: number, durationHours = 8): { startsAt: string; endsAt: string } {
    const baseMs = Date.parse('2030-01-01T00:00:00.123Z') + offsetHours * 60 * 60 * 1000;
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
    return { userId, email, token };
  }

  async function createTeamFixture(preferredShard: 0 | 1 = 0) {
    const owner = await createVerifiedUser('sw-owner');
    const manager = await createVerifiedUser('sw-mgr');
    const manager2 = await createVerifiedUser('sw-mgr2');
    const staffA = await createVerifiedUser('sw-staff-a');
    const staffB = await createVerifiedUser('sw-staff-b');
    const staffC = await createVerifiedUser('sw-staff-c');

    let teamId = `team_${nanoid(12)}`;
    while (assignShardIndex(teamId, 2) !== preferredShard) {
      teamId = `team_${nanoid(12)}`;
    }

    await db.team.create({
      data: {
        id: teamId,
        name: `Swaps Bistro S${preferredShard}`,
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

  async function createShiftViaApi(params: {
    teamId: string;
    actorToken: string;
    title: string;
    startsAt: string;
    endsAt: string;
    assigneeUserId: string | null;
  }) {
    const res = await request(app)
      .post(`/api/v1/teams/${params.teamId}/shifts`)
      .set('Authorization', `Bearer ${params.actorToken}`)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()))
      .send({
        title: params.title,
        startsAt: params.startsAt,
        endsAt: params.endsAt,
        assigneeUserId: params.assigneeUserId,
      });
    expect(res.status).toBe(201);
    return res.body.data as {
      id: string;
      teamId: string;
      title: string;
      startsAt: string;
      endsAt: string;
      assigneeUserId: string | null;
    };
  }


  beforeAll(async () => {
    if (redis.status === 'wait') {
      await redis.connect();
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    config.CACHE_ENABLED = true;
  });

  afterAll(async () => {
    config.CACHE_ENABLED = true;
    for (const team of createdTeamIds) {
      const shardDb = getShardClient(team.shardIndex, 'write');
      await shardDb.activityEvent.deleteMany({ where: { teamId: team.id } });
      await shardDb.swapRequest.deleteMany({ where: { teamId: team.id } });
      await shardDb.shift.deleteMany({ where: { teamId: team.id } });
      const calKeys = await redis.keys(`cal:${team.id}:*`);
      if (calKeys.length > 0) {
        await redis.del(...calKeys);
      }
      await redis.del(buildCalendarVersionKey(team.id));
    }
    if (trackedRedisKeys.size > 0) {
      await redis.del(...Array.from(trackedRedisKeys));
    }
    if (createdTeamIds.length > 0) {
      const ids = createdTeamIds.map((t) => t.id);
      await db.invite.deleteMany({ where: { teamId: { in: ids } } });
      await db.membership.deleteMany({ where: { teamId: { in: ids } } });
      await db.team.deleteMany({ where: { id: { in: ids } } });
    }
    if (createdUserIds.length > 0) {
      await db.authSession.deleteMany({ where: { userId: { in: createdUserIds } } });
      await db.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });


  beforeEach(() => { vi.spyOn(systemClock, 'now').mockReturnValue(new Date('2030-01-01T00:00:00.123Z')); });

  async function pending(targetRole: 'OWNER' | 'MANAGER' | 'STAFF' = 'STAFF') {
    const f = await createTeamFixture(createdTeamIds.length % 2 === 0 ? 0 : 1);
    const target = targetRole === 'OWNER' ? f.owner : targetRole === 'MANAGER' ? f.manager : f.staffB;
    const shift = await createShiftViaApi({ teamId: f.teamId, actorToken: f.owner.token,
      title: 'Consent shift', ...futureWindow(48), assigneeUserId: f.staffA.userId });
    const res = await request(app).post('/api/v1/teams/' + f.teamId + '/swaps')
      .set('Authorization', 'Bearer ' + f.staffA.token).send({ shiftId: shift.id, targetUserId: target.userId });
    expect(res.status).toBe(201);
    return { ...f, target, shift, swap: res.body.data, shard: getShardClient(f.shardIndex) };
  }
  function action(f: Awaited<ReturnType<typeof pending>>, verb: string, token = f.target.token) {
    return request(app).post('/api/v1/teams/' + f.teamId + '/swaps/' + f.swap.id + '/' + verb)
      .set('Authorization', 'Bearer ' + token)
      .set('X-Forwarded-For', forwardedHeader(nextTestIp()));
  }

  it.each(['OWNER', 'MANAGER', 'STAFF'] as const)('lets only the %s target accept once with one snapshot event and no shift move', async (role) => {
    const f = await pending(role);
    expect(f.swap.targetAcceptedAt).toBeNull();
    const blocked = await action(f, 'approve', f.owner.token);
    expect(blocked.status).toBe(409); expect(blocked.body.error.code).toBe('SWAP_NOT_ACCEPTED');
    const first = await action(f, 'accept'); expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({ status: 'PENDING', targetAcceptedAt: '2030-01-01T00:00:00.123Z',
      resolvedAt: null, resolvedByUserId: null });
    const before = await f.shard.swapRequest.findUniqueOrThrow({ where: { id: f.swap.id } });
    expect(before.version).toBe(2);
    expect((await action(f, 'accept')).body).toEqual(first.body);
    expect(await f.shard.swapRequest.findUniqueOrThrow({ where: { id: f.swap.id } })).toEqual(before);
    const events = await f.shard.activityEvent.findMany({ where: { teamId: f.teamId, subjectId: f.swap.id, type: 'SWAP_ACCEPTED' } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actorId: f.target.userId, payload: {
      swapId: f.swap.id, shiftId: f.shift.id, shiftTitle: f.shift.title,
      shiftStartsAt: f.shift.startsAt, shiftEndsAt: f.shift.endsAt,
      actorEmail: f.target.email, targetEmail: f.target.email, requesterEmail: f.staffA.email,
    } });
    expect((await f.shard.shift.findUniqueOrThrow({ where: { id: f.shift.id } })).assigneeUserId).toBe(f.staffA.userId);
    expect((await action(f, 'approve', f.owner.token)).status).toBe(200);
    for (const verb of ['accept', 'decline']) {
      const res = await action(f, verb); expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ALREADY_RESOLVED');
    }
  });

  it.each(['OWNER', 'MANAGER', 'STAFF'] as const)('lets the %s target decline into REJECTED history without moving the shift', async (role) => {
    const f = await pending(role);
    const res = await action(f, 'decline'); expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'REJECTED', resolvedByUserId: f.target.userId,
      resolvedAt: '2030-01-01T00:00:00.123Z', targetAcceptedAt: null });
    expect((await f.shard.shift.findUniqueOrThrow({ where: { id: f.shift.id } })).assigneeUserId).toBe(f.staffA.userId);
    expect(await f.shard.activityEvent.findMany({ where: { teamId: f.teamId, subjectId: f.swap.id, type: 'SWAP_DECLINED' } })).toHaveLength(1);
    const listed = await request(app).get('/api/v1/teams/' + f.teamId + '/swaps?status=REJECTED')
      .set('Authorization', 'Bearer ' + f.staffA.token);
    expect(listed.body.data.map((s: { id: string }) => s.id)).toContain(f.swap.id);
    for (const verb of ['accept', 'decline', 'approve']) {
      const decided = await action(f, verb, verb === 'approve' ? f.owner.token : f.target.token);
      expect(decided.status).toBe(409); expect(decided.body.error.code).toBe('ALREADY_RESOLVED');
    }
  });

  it.each(['accept', 'decline'])('%s enforces target-only 403, team isolation 404, sign-in and rate limits', async (verb) => {
    const f = await pending(); const other = await pending();
    for (const user of [f.staffA, f.staffC, f.manager, f.owner]) {
      const res = await action(f, verb, user.token);
      expect(res.status).toBe(403); expect(res.body.error.code).toBe('FORBIDDEN');
    }
    const outsider = await action(f, verb, other.owner.token);
    expect(outsider.status).toBe(404); expect(outsider.body.error.code).toBe('NOT_FOUND');
    const cross = await request(app).post('/api/v1/teams/' + f.teamId + '/swaps/' + other.swap.id + '/' + verb)
      .set('Authorization', 'Bearer ' + f.target.token);
    expect(cross.status).toBe(404); expect(cross.body.error.code).toBe('NOT_FOUND');
    expect((await request(app).post('/api/v1/teams/' + f.teamId + '/swaps/' + f.swap.id + '/' + verb)).status).toBe(401);
    const key = 'ratelimit:id:user:' + f.target.userId.toLowerCase();
    await redis.set(key, '600', 'EX', 60);
    const limited = await action(f, verb);
    expect(limited.status).toBe(429); expect(limited.body.error.code).toBe('RATE_LIMITED');
    await redis.del(key);
    expect((await f.shard.swapRequest.findUniqueOrThrow({ where: { id: f.swap.id } })).version).toBe(1);
  });

  it('rechecks overlap on first Accept and Approve but not on an idempotent retry', async () => {
    const f = await pending();
    const conflict = await createShiftViaApi({ teamId: f.teamId, actorToken: f.owner.token,
      title: 'Booked', ...futureWindow(48), assigneeUserId: f.target.userId });
    const res = await action(f, 'accept');
    expect(res.status).toBe(409); expect(res.body.error.code).toBe('SHIFT_OVERLAP');
    expect((await f.shard.swapRequest.findUniqueOrThrow({ where: { id: f.swap.id } })).targetAcceptedAt).toBeNull();
    await f.shard.shift.delete({ where: { id: conflict.id } });
    expect((await action(f, 'accept')).status).toBe(200);
    await createShiftViaApi({ teamId: f.teamId, actorToken: f.owner.token,
      title: 'Booked later', ...futureWindow(48), assigneeUserId: f.target.userId });
    expect((await action(f, 'accept')).status).toBe(200);
    const approval = await action(f, 'approve', f.owner.token);
    expect(approval.status).toBe(409); expect(approval.body.error.code).toBe('SHIFT_OVERLAP');
    const decline = await action(f, 'decline');
    expect(decline.status).toBe(409); expect(decline.body.error.code).toBe('ALREADY_RESOLVED');
  });

  it.each(['reject', 'cancel'])('%s stays allowed before and after acceptance', async (verb) => {
    for (const accepted of [false, true]) {
      const f = await pending();
      if (accepted) expect((await action(f, 'accept')).status).toBe(200);
      const res = await action(f, verb, verb === 'cancel' ? f.staffA.token : f.owner.token);
      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe(verb === 'cancel' ? 'CANCELLED' : 'REJECTED');
      expect((await action(f, 'accept')).body.error.code).toBe('ALREADY_RESOLVED');
    }
  });

  it.each(['accept', 'decline'])('%s rolls back consent, version and event on snapshot failure', async (verb) => {
    const f = await pending();
    vi.spyOn(ShiftsRepository.prototype, 'insertActivityEvent').mockRejectedValueOnce(new Error('private SQL failure'));
    const res = await action(f, verb);
    expect(res.status).toBe(500); expect(res.body.error.code).toBe('INTERNAL');
    expect(JSON.stringify(res.body)).not.toContain('private SQL');
    expect(await f.shard.swapRequest.findUniqueOrThrow({ where: { id: f.swap.id } })).toMatchObject({
      version: 1, status: 'PENDING', targetAcceptedAt: null, resolvedAt: null,
    });
    expect(await f.shard.activityEvent.count({ where: { teamId: f.teamId, subjectId: f.swap.id } })).toBe(1);
  });

  it.each(['accept', 'decline', 'approve', 'reject', 'cancel', 'edit', 'delete'] as const)(
    'serializes Accept against %s with consistent state and exactly one event per transition', async (other) => {
      for (let round = 0; round < 5; round++) {
        const f = await pending();
        const rival = other === 'edit'
          ? request(app).patch('/api/v1/teams/' + f.teamId + '/shifts/' + f.shift.id)
            .set('Authorization', 'Bearer ' + f.owner.token).send({ startsAt: futureWindow(49).startsAt, endsAt: futureWindow(49).endsAt })
          : other === 'delete'
            ? request(app).delete('/api/v1/teams/' + f.teamId + '/shifts/' + f.shift.id).set('Authorization', 'Bearer ' + f.owner.token)
            : action(f, other, other === 'approve' || other === 'reject' ? f.owner.token : other === 'cancel' ? f.staffA.token : f.target.token);
        const [a,b] = await Promise.all([action(f, 'accept'), rival]);
        expect([200,409]).toContain(a.status); expect([200,409]).toContain(b.status);
        const row = await f.shard.swapRequest.findUniqueOrThrow({ where: { id: f.swap.id } });
        const events = await f.shard.activityEvent.findMany({ where: { teamId: f.teamId, subjectId: f.swap.id } });
        expect(events.filter(e=>e.type==='SWAP_ACCEPTED').length).toBe(row.targetAcceptedAt ? 1 : 0);
        expect(row.version).toBe(events.length);
        if (other === 'accept') { expect(a.status).toBe(200); expect(b.status).toBe(200); expect(row.version).toBe(2); }
        if (other === 'approve') {
          expect(row.status).toBe(b.status === 200 ? 'APPROVED' : 'PENDING');
          if (b.status === 409) expect(b.body.error.code).toBe('SWAP_NOT_ACCEPTED');
        }
        if (other === 'decline') expect([a.status,b.status].sort()).toEqual([200,409]);
        if (['reject','cancel','edit','delete'].includes(other)) {
          expect(b.status).toBe(200); expect(row.status).toBe(other === 'reject' ? 'REJECTED' : 'CANCELLED');
        }
      }
    },
  );

  it('applies the additive migration to existing rows and preserves millisecond precision', async () => {
    const sql = readFileSync(new URL('../prisma/shard/migrations/20261210120000_swap_consent/migration.sql', import.meta.url), 'utf8');
    await getShardClient(0).$transaction(async tx => {
      await tx.$executeRawUnsafe('CREATE TEMP TABLE swap_requests (id text, status text) ON COMMIT DROP');
      await tx.$executeRawUnsafe("INSERT INTO pg_temp.swap_requests VALUES ('existing', 'PENDING')");
      await tx.$executeRawUnsafe(sql);
      const rows = await tx.$queryRawUnsafe<Array<{id:string;status:string;target_accepted_at:Date|null}>>('SELECT * FROM pg_temp.swap_requests');
      expect(rows).toEqual([{ id:'existing', status:'PENDING', target_accepted_at:null }]);
      const types = await tx.$queryRawUnsafe<Array<{type:string}>>("SELECT format_type(atttypid, atttypmod) AS type FROM pg_attribute WHERE attrelid='pg_temp.swap_requests'::regclass AND attname='target_accepted_at'");
      expect(types[0].type).toBe('timestamp(3) without time zone');
    });
  });


  it.each(['decline','approve','reject','cancel','edit','delete'] as const)(
    'serializes Decline against %s without moving the shift or duplicating resolution', async other => {
      for (let round=0; round<5; round++) {
        const f=await pending();
        const rival = other === 'edit'
          ? request(app).patch('/api/v1/teams/'+f.teamId+'/shifts/'+f.shift.id)
            .set('Authorization','Bearer '+f.owner.token).send({ startsAt:futureWindow(49).startsAt,endsAt:futureWindow(49).endsAt })
          : other === 'delete'
            ? request(app).delete('/api/v1/teams/'+f.teamId+'/shifts/'+f.shift.id).set('Authorization','Bearer '+f.owner.token)
            : action(f,other,other==='decline'?f.target.token:other==='cancel'?f.staffA.token:f.owner.token);
        const [a,b]=await Promise.all([action(f,'decline'),rival]);
        expect([200,409]).toContain(a.status);expect([200,409]).toContain(b.status);
        if(other==='decline')expect([a.status,b.status].sort()).toEqual([200,409]);
        if(other==='approve'){expect(a.status).toBe(200);expect(b.status).toBe(409);}
        if(other==='reject'||other==='cancel')expect([a.status,b.status].sort()).toEqual([200,409]);
        if(other==='edit'||other==='delete')expect(b.status).toBe(200);
        const row=await f.shard.swapRequest.findUniqueOrThrow({where:{id:f.swap.id}});
        expect(row.targetAcceptedAt).toBeNull();
        expect(['REJECTED','CANCELLED']).toContain(row.status);
        expect(row.version).toBe(2);
        expect(await f.shard.activityEvent.count({where:{teamId:f.teamId,subjectId:f.swap.id}})).toBe(2);
        const shift=await f.shard.shift.findUnique({where:{id:f.shift.id}});
        if(shift)expect(shift.assigneeUserId).toBe(f.staffA.userId);
      }
    },
  );
  it('keeps consent on title-only edits and cancels accepted pending swaps on time changes', async () => {
    const f=await pending();await action(f,'accept').expect(200);
    await request(app).patch('/api/v1/teams/'+f.teamId+'/shifts/'+f.shift.id)
      .set('Authorization','Bearer '+f.owner.token).send({title:'New title'}).expect(200);
    expect(await f.shard.swapRequest.findUniqueOrThrow({where:{id:f.swap.id}})).toMatchObject({
      status:'PENDING',version:2,targetAcceptedAt:new Date('2030-01-01T00:00:00.123Z'),
    });
    await request(app).patch('/api/v1/teams/'+f.teamId+'/shifts/'+f.shift.id)
      .set('Authorization','Bearer '+f.owner.token).send(futureWindow(49)).expect(200);
    expect((await f.shard.swapRequest.findUniqueOrThrow({where:{id:f.swap.id}})).status).toBe('CANCELLED');
    expect((await action(f,'approve',f.owner.token)).body.error.code).toBe('ALREADY_RESOLVED');
  });


  it.each(['accept','decline'])('%s rejects unknown body and query fields without a write', async verb => {
    const f=await pending();
    for(const res of [
      await action(f,verb).send({targetUserId:f.target.userId}),
      await action(f,verb).query({unexpected:'x'}),
    ]){expect(res.status).toBe(400);expect(res.body.error.code).toBe('VALIDATION_ERROR');}
    expect((await f.shard.swapRequest.findUniqueOrThrow({where:{id:f.swap.id}})).version).toBe(1);
  });

});
