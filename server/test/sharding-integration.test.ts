import { describe, it, expect, afterAll } from 'vitest';
import { nanoid } from 'nanoid';
import { getGlobal, getShardClient, disconnectAll } from '../src/lib/db.js';
import { assignShardIndex } from '../src/lib/shard-routing.js';

describe('Sharding Integration Tests (Real Local PostgreSQL)', () => {
  const createdTeamIds: string[] = [];
  const createdShiftIds: { id: string; shardIndex: number }[] = [];

  afterAll(async () => {
    const globalWrite = getGlobal('write');
    for (const item of createdShiftIds) {
      try {
        await getShardClient(item.shardIndex, 'write').shift.deleteMany({
          where: { id: item.id },
        });
      } catch {
        // ignore cleanup errors
      }
    }
    for (const teamId of createdTeamIds) {
      try {
        await globalWrite.team.deleteMany({
          where: { id: teamId },
        });
      } catch {
        // ignore cleanup errors
      }
    }
    await disconnectAll();
  });

  it('rows land on the shard the team row says, and read clients retrieve them', async () => {
    const globalWrite = getGlobal('write');
    const globalRead = getGlobal('read');

    const teamId = `test_team_${nanoid(8)}`;
    createdTeamIds.push(teamId);
    const expectedShard = assignShardIndex(teamId, 2);

    // 1. Create team in global DB
    const team = await globalWrite.team.create({
      data: {
        id: teamId,
        name: 'Integration Test Team',
        timeZone: 'UTC',
        ownerId: `owner_${nanoid(6)}`,
        status: 'ACTIVE',
        shardIndex: expectedShard,
      },
    });

    expect(team.shardIndex).toBe(expectedShard);

    // 2. Read team back from read client
    const fetchedTeam = await globalRead.team.findUnique({
      where: { id: teamId },
    });
    expect(fetchedTeam).not.toBeNull();
    expect(fetchedTeam?.id).toBe(teamId);
    expect(fetchedTeam?.shardIndex).toBe(expectedShard);

    // 3. Create shift in the assigned shard
    const shiftId = `test_shift_${nanoid(8)}`;
    createdShiftIds.push({ id: shiftId, shardIndex: expectedShard });

    const shardWrite = getShardClient(expectedShard, 'write');
    const shardRead = getShardClient(expectedShard, 'read');

    const shift = await shardWrite.shift.create({
      data: {
        id: shiftId,
        teamId,
        title: 'Integration Test Shift',
        startsAt: new Date('2026-10-21T08:00:00Z'),
        endsAt: new Date('2026-10-21T16:00:00Z'),
        createdBy: team.ownerId,
      },
    });

    expect(shift.id).toBe(shiftId);
    expect(shift.teamId).toBe(teamId);

    // 4. Read shift back from shard read client
    const fetchedShift = await shardRead.shift.findFirst({
      where: { id: shiftId, teamId },
    });
    expect(fetchedShift).not.toBeNull();
    expect(fetchedShift?.id).toBe(shiftId);
    expect(fetchedShift?.title).toBe('Integration Test Shift');
  });

  it('a shard client cannot see the other shard rows (strict shard isolation)', async () => {
    const globalWrite = getGlobal('write');
    const teamId = `test_team_${nanoid(8)}`;
    createdTeamIds.push(teamId);
    const shardIndex = assignShardIndex(teamId, 2);
    const otherShardIndex = 1 - shardIndex;

    await globalWrite.team.create({
      data: {
        id: teamId,
        name: 'Isolation Test Team',
        timeZone: 'UTC',
        ownerId: `owner_${nanoid(6)}`,
        status: 'ACTIVE',
        shardIndex,
      },
    });

    const shiftId = `test_shift_${nanoid(8)}`;
    createdShiftIds.push({ id: shiftId, shardIndex });

    await getShardClient(shardIndex, 'write').shift.create({
      data: {
        id: shiftId,
        teamId,
        title: 'Isolated Shift',
        startsAt: new Date('2026-10-21T08:00:00Z'),
        endsAt: new Date('2026-10-21T16:00:00Z'),
        createdBy: 'test_owner',
      },
    });

    // Query the OTHER shard
    const otherShardRead = getShardClient(otherShardIndex, 'read');
    const crossShardResult = await otherShardRead.shift.findFirst({
      where: { id: shiftId },
    });

    expect(crossShardResult).toBeNull();
  });

  it('throws on unknown shard index and never falls back', () => {
    expect(() => getShardClient(99, 'write')).toThrow('Unknown shard index: 99');
    expect(() => getShardClient(-1, 'read')).toThrow('Unknown shard index: -1');
  });

  it('runs concurrent operations across global and shard clients simultaneously', async () => {
    const [globalCount, shard0Count, shard1Count] = await Promise.all([
      getGlobal('read').team.count(),
      getShardClient(0, 'read').shift.count(),
      getShardClient(1, 'read').shift.count(),
    ]);

    expect(typeof globalCount).toBe('number');
    expect(typeof shard0Count).toBe('number');
    expect(typeof shard1Count).toBe('number');
  });
});
