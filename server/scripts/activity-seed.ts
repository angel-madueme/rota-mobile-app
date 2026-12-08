import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { customRandom } from 'nanoid';
import { PrismaClient as GlobalClient } from '../src/generated/global/index.js';
import { Prisma } from '../src/generated/shard/index.js';
import { getDbConfig } from '../src/config/db-env.js';
import { assertLocalSeedUrl, seedDatabaseUrl, ACTIVITY_SEED_DATABASES } from './activity-seed-guard.js';
import { ACTIVITY_EVENT_TYPES } from '../src/modules/activity/activity.types.js';

const serverDir = fileURLToPath(new URL('../', import.meta.url));
const indexMigration = '20261208180000_activity_feed_index';
const anchor = new Date('2026-12-08T12:00:00.000Z');
const dayMs = 86400000;

// A fixed byte source makes nanoid ids and the entire seed repeatable.
let randomState = 240050;
const seedId = customRandom('0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_-', 21, (size) =>
  Uint8Array.from({ length: size }, () => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    return randomState >>> 24;
  }));

function migrate(schema: string, url: string): void {
  execFileSync(process.execPath, [
    path.join(serverDir, 'node_modules/prisma/build/index.js'),
    'migrate', 'deploy', '--schema=' + schema,
  ], {
    cwd: serverDir,
    env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url, SHARD_0_URL: url, SHARD_0_DIRECT_URL: url },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

async function run(): Promise<void> {
  const action = process.argv[2];
  if (process.argv.length !== 3 || !['setup', 'seed', 'before', 'index', 'after', 'teardown', 'migrate-local'].includes(action)) {
    throw new Error('Use setup, seed, before, index, after, or teardown');
  }
  const cfg = getDbConfig();
  // Validate every configured DB target before opening even the admin connection.
  for (const [key, value] of Object.entries(cfg)) {
    if (key.endsWith('_URL')) assertLocalSeedUrl(String(value));
  }
  if (action === 'migrate-local') {
    execFileSync(process.execPath, ['--import', 'tsx', 'src/scripts/migrate-all.ts', '--yes'], {
      cwd: serverDir, env: process.env, stdio: ['ignore', 'pipe', 'pipe'],
    });
    console.log('Applied migrations through db:migrate:all to the validated existing local database set.');
    return;
  }
  const urls = [
    seedDatabaseUrl(cfg.DIRECT_URL, ACTIVITY_SEED_DATABASES[0]),
    seedDatabaseUrl(cfg.SHARD_0_DIRECT_URL, ACTIVITY_SEED_DATABASES[1]),
    seedDatabaseUrl(cfg.SHARD_1_DIRECT_URL, ACTIVITY_SEED_DATABASES[2]),
  ];
  const adminUrl = assertLocalSeedUrl(cfg.DIRECT_URL);
  adminUrl.pathname = '/postgres';
  const admin = new GlobalClient({ datasources: { db: { url: adminUrl.toString() } } });
  try {
    if (action === 'setup' || action === 'teardown') {
      // Names are constants, never user input. PostgreSQL identifiers cannot be bind parameters.
      const statements = action === 'setup'
        ? ['CREATE DATABASE "rota_phase24_global"', 'CREATE DATABASE "rota_phase24_shard_0"', 'CREATE DATABASE "rota_phase24_shard_1"']
        : ['DROP DATABASE IF EXISTS "rota_phase24_shard_1" WITH (FORCE)', 'DROP DATABASE IF EXISTS "rota_phase24_shard_0" WITH (FORCE)', 'DROP DATABASE IF EXISTS "rota_phase24_global" WITH (FORCE)'];
      for (const statement of statements) await admin.$executeRawUnsafe(statement);
      if (action === 'teardown') { console.log('Removed only the three fixed local Phase 24 databases.'); return; }
      const temporary = mkdtempSync(path.join(tmpdir(), 'rota-phase24-'));
      try {
        for (const kind of ['global', 'shard']) {
          cpSync(path.join(serverDir, 'prisma', kind), path.join(temporary, kind), {
            recursive: true, filter: (source) => !source.includes(indexMigration),
          });
        }
        migrate(path.join(temporary, 'global/schema.prisma'), urls[0]);
        for (const url of urls.slice(1)) migrate(path.join(temporary, 'shard/schema.prisma'), url);
        console.log('Created and migrated all three local throwaway databases through Phase 23, without the feed index.');
      } finally { rmSync(temporary, { recursive: true, force: true }); }
      return;
    }
  } finally { await admin.$disconnect(); }

  // Route every subsequent client to the validated throwaway databases.
  for (const key of ['DATABASE_URL', 'DIRECT_URL', 'DATABASE_READ_URL']) process.env[key] = urls[0];
  for (const shard of [0, 1]) {
    for (const suffix of ['URL', 'DIRECT_URL', 'READ_URL']) process.env['SHARD_' + shard + '_' + suffix] = urls[shard + 1];
  }
  const { getGlobal, getShardClient, disconnectAll } = await import('../src/lib/db.js');
  const { assignShardIndex } = await import('../src/lib/shard-routing.js');
  const { buildActivityQuery } = await import('../src/modules/activity/activity.repository.js');
  const global = getGlobal();
  try {
    if (action === 'index') {
      // Same guarded migration runner used for ordinary local migrations, on both shards.
      execFileSync(process.execPath, ['--import', 'tsx', 'src/scripts/migrate-all.ts', '--yes'], {
        cwd: serverDir, env: process.env, stdio: ['ignore', 'pipe', 'pipe'],
      });
      console.log('Applied pending migrations using db:migrate:all on all three local throwaway databases.');
      return;
    }
    if (action === 'seed') {
      for (const shard of [0, 1]) {
        const db = getShardClient(shard);
        await db.activityEvent.deleteMany();
        await db.swapRequest.deleteMany();
        await db.shift.deleteMany();
      }
      await global.membership.deleteMany();
      await global.team.deleteMany();
      await global.user.deleteMany();
      const types = Object.values(ACTIVITY_EVENT_TYPES);
      for (let team = 0; team < 6; team++) {
        const shardIndex = team < 4 ? 0 : 1;
        let teamId = seedId();
        while (assignShardIndex(teamId, 2) !== shardIndex) teamId = seedId();
        const userIds = [seedId(), seedId(), seedId()];
        const emails = ['owner', 'manager', 'staff'].map((role) => role + team + '@example.com');
        await global.user.createMany({ data: userIds.map((id, index) => ({
          id, email: emails[index], emailVerifiedAt: anchor,
        })) });
        await global.team.create({ data: {
          id: teamId, name: team === 0 ? 'Phase 24 measured team' : 'Phase 24 other team ' + team,
          timeZone: 'Africa/Lagos', ownerId: userIds[0], shardIndex,
        } });
        await global.membership.createMany({ data: (['OWNER', 'MANAGER', 'STAFF'] as const).map((role, index) => ({
          id: seedId(), teamId, userId: userIds[index], role,
        })) });
        const db = getShardClient(shardIndex);
        const shifts = Array.from({ length: 100 }, (_, index) => ({
          id: seedId(), teamId, title: 'Kitchen ' + (index + 1),
          startsAt: new Date(anchor.getTime() - index * dayMs),
          endsAt: new Date(anchor.getTime() - index * dayMs + 8 * 3600000),
          assigneeUserId: userIds[2], createdBy: userIds[1], createdAt: anchor, updatedAt: anchor,
        }));
        await db.shift.createMany({ data: shifts });
        const swaps = shifts.map((shift, index) => ({
          id: seedId(), teamId, shiftId: shift.id, requesterId: userIds[2], targetUserId: userIds[1],
          status: (['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const)[index % 4],
          createdAt: new Date(shift.startsAt.getTime() - dayMs),
        }));
        await db.swapRequest.createMany({ data: swaps });
        const count = team === 0 ? 10000 : 1000;
        for (let offset = 0; offset < count; offset += 500) {
          const data = Array.from({ length: Math.min(500, count - offset) }, (_, batchIndex) => {
            const index = offset + batchIndex;
            const type = types[index % types.length];
            const shift = shifts[Math.floor(index / 7) % shifts.length];
            const swap = swaps[Math.floor(index / 7) % swaps.length];
            let payload: Prisma.InputJsonObject;
            if (type === 'SHIFT_UPDATED') {
              payload = { actorEmail: emails[1], assigneeEmail: emails[2], changes: {
                title: { old: 'Kitchen', new: shift.title },
              } };
            } else if (type.startsWith('SHIFT_')) {
              payload = { actorEmail: emails[1], assigneeEmail: emails[2], title: shift.title,
                startsAt: shift.startsAt.toISOString(), endsAt: shift.endsAt.toISOString(), assigneeUserId: userIds[2] };
            } else {
              payload = { swapId: swap.id, shiftId: shift.id, shiftTitle: shift.title,
                shiftStartsAt: shift.startsAt.toISOString(), shiftEndsAt: shift.endsAt.toISOString(),
                requesterEmail: emails[2], targetEmail: emails[1], actorEmail: emails[1],
                ...(type === 'SWAP_CANCELLED' ? { cause: 'REQUESTER' } : {}) };
            }
            return {
              id: seedId(), teamId, type, actorId: userIds[1],
              subjectId: type.startsWith('SHIFT_') ? shift.id : swap.id, payload,
              createdAt: new Date(anchor.getTime() - Math.floor(Math.floor(index / 7) * 90 * dayMs / (Math.ceil(count / 7) - 1))),
            };
          });
          await db.activityEvent.createMany({ data });
        }
        console.log('Seeded team ' + team + ': ' + count + ' events on shard ' + shardIndex);
      }
      for (const shard of [0, 1]) await getShardClient(shard).$executeRaw`ANALYZE activity_events`;
      console.log('Seeded 15000 events, 600 shifts, 600 swaps, 18 members over 90 days; ANALYZE completed.');
      return;
    }

    const team = await global.team.findFirstOrThrow({ where: { name: 'Phase 24 measured team' } });
    const db = getShardClient(team.shardIndex);
    const indexes = await db.$queryRaw<Array<{ indexname: string; indexdef: string }>>`
      SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'activity_events'
    `;
    const indexed = indexes.some((index) => index.indexname === 'activity_events_team_id_created_at_id_idx');
    if ((action === 'before' && indexed) || (action === 'after' && !indexed)) {
      throw new Error('Index state does not match the requested measurement phase');
    }
    console.log('Existing indexes: ' + JSON.stringify(indexes));
    await db.$executeRaw`ANALYZE activity_events`;
    // Walk 9000 rows by keyset, never OFFSET, to obtain a reproducible deep position.
    let position: { createdAt: Date; id: string } | undefined;
    for (let page = 0; page < 180; page++) {
      const rows: Array<{ createdAt: Date; id: string }> = await db.$queryRaw(buildActivityQuery(team.id, 50, position));
      position = rows[49];
      if (!position) throw new Error('Seed must contain at least 9000 target-team rows');
    }
    for (const [name, cursor] of [['first', undefined], ['deep', position]] as const) {
      // Warm once, then record the unmodified planner choice on the exact API query.
      await db.$queryRaw(buildActivityQuery(team.id, 20, cursor));
      const plan = await db.$queryRaw<Array<{ 'QUERY PLAN': string }>>(
        Prisma.sql`EXPLAIN (ANALYZE, BUFFERS) ${buildActivityQuery(team.id, 20, cursor)}`,
      );
      console.log('\n' + action.toUpperCase() + ' ' + name.toUpperCase());
      for (const row of plan) console.log(row['QUERY PLAN']);
    }
  } finally { await disconnectAll(); }
}

run().catch((error: unknown) => {
  // Prisma and child-process exceptions may contain credentials. Print no raw exception.
  console.error('Local Phase 24 command failed: ' + (error instanceof Error && !('code' in error) && !('stdout' in error) ? error.message : 'database or migration operation failed'));
  process.exitCode = 1;
});
