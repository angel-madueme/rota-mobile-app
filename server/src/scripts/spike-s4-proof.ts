/**
 * SPIKE S4 PROOF SCRIPT
 *
 * Proves that:
 * 1. Two Prisma clients (global and shard) generate, import, and query side-by-side in one Node process.
 * 2. Deterministic shard routing assigns teams across shards (hash(teamId) % SHARD_COUNT).
 * 3. Teams are stored in rota_global, and shifts are stored in the routed shard (rota_shard_0 or rota_shard_1).
 * 4. Data is readable back through the read client interface.
 * 5. Shards are completely isolated: querying shard 1 for a shard 0 team returns null.
 * 6. Concurrent queries across global and shard clients execute without interference.
 */

import { nanoid } from 'nanoid';
import { getGlobal, getShardClient, disconnectAll } from '../lib/db.js';
import { assignShardIndex } from '../lib/shard-routing.js';

async function runSpikeS4Proof() {
  console.log('====================================================');
  console.log('SPIKE S4 PROOF: Multi-Database Prisma Client Verification');
  console.log('====================================================\n');

  const globalWrite = getGlobal('write');
  const globalRead = getGlobal('read');

  const totalTeams = 20;
  let shard0Count = 0;
  let shard1Count = 0;
  let isolationVerified = 0;

  console.log(`Creating and verifying ${totalTeams} teams across shards...\n`);

  const createdTeamIds: string[] = [];

  try {
    for (let i = 1; i <= totalTeams; i++) {
      const teamId = `spike_team_${nanoid(10)}`;
      createdTeamIds.push(teamId);
      const shardIndex = assignShardIndex(teamId, 2);

      if (shardIndex === 0) shard0Count++;
      else shard1Count++;

      const shardWrite = getShardClient(shardIndex, 'write');
      const shardRead = getShardClient(shardIndex, 'read');
      const otherShardIndex = 1 - shardIndex;
      const otherShardRead = getShardClient(otherShardIndex, 'read');

      // 1. Write team to global DB
      const team = await globalWrite.team.create({
        data: {
          id: teamId,
          name: `Spike Restaurant Team ${i}`,
          timeZone: 'Europe/London',
          ownerId: `owner_${nanoid(8)}`,
          status: 'ACTIVE',
          shardIndex,
        },
      });

      // 2. Write shift to assigned shard DB
      const shiftId = `shift_${nanoid(10)}`;
      const startsAt = new Date('2026-10-20T09:00:00Z');
      const endsAt = new Date('2026-10-20T17:00:00Z');

      const shift = await shardWrite.shift.create({
        data: {
          id: shiftId,
          teamId,
          title: `Morning Barista Shift ${i}`,
          startsAt,
          endsAt,
          createdBy: team.ownerId,
        },
      });

      // 3. Read back via read clients
      const readTeam = await globalRead.team.findUnique({
        where: { id: teamId },
      });
      if (!readTeam || readTeam.shardIndex !== shardIndex) {
        throw new Error(`Failed to read back team ${teamId} from global read client`);
      }

      const readShift = await shardRead.shift.findFirst({
        where: { id: shiftId, teamId },
      });
      if (!readShift || readShift.title !== shift.title) {
        throw new Error(`Failed to read back shift ${shiftId} from shard ${shardIndex} read client`);
      }

      // 4. Verify cross-shard isolation: shift MUST NOT exist on the other shard
      const leakedShift = await otherShardRead.shift.findFirst({
        where: { id: shiftId },
      });
      if (leakedShift !== null) {
        throw new Error(`ISOLATION VIOLATION: Shift ${shiftId} found on shard ${otherShardIndex}!`);
      }
      isolationVerified++;

      console.log(
        `  [${i.toString().padStart(2, ' ')}/${totalTeams}] Team ${teamId} -> Shard ${shardIndex} | Shift ${shiftId} verified & isolated`
      );
    }

    console.log('\n--- Shard Distribution Summary ---');
    console.log(`Total teams created:  ${totalTeams}`);
    console.log(`Landed on Shard 0:    ${shard0Count} (${((shard0Count / totalTeams) * 100).toFixed(1)}%)`);
    console.log(`Landed on Shard 1:    ${shard1Count} (${((shard1Count / totalTeams) * 100).toFixed(1)}%)`);
    console.log(`Cross-shard checks:   ${isolationVerified}/${totalTeams} verified 100% isolated`);

    // 5. Prove concurrent non-interference: query all 3 databases simultaneously
    console.log('\n--- Concurrent Client Execution Test ---');
    const [globalTeamCount, shard0ShiftCount, shard1ShiftCount] = await Promise.all([
      globalRead.team.count(),
      getShardClient(0, 'read').shift.count(),
      getShardClient(1, 'read').shift.count(),
    ]);

    console.log(`Concurrent count query results:`);
    console.log(`  global.team.count():      ${globalTeamCount}`);
    console.log(`  shard_0.shift.count():    ${shard0ShiftCount}`);
    console.log(`  shard_1.shift.count():    ${shard1ShiftCount}`);

    if (shard0ShiftCount + shard1ShiftCount < totalTeams) {
      throw new Error('Shift count mismatch across shards');
    }

    console.log('\n✔ SPIKE S4 PROOF COMPLETED SUCCESSFULLY: All assertions passed.');
  } finally {
    // 6. Clean up all spike rows (teams and shifts) from all 3 databases
    console.log('\n--- Spike Data Cleanup ---');
    await Promise.all([
      getShardClient(0, 'write').shift.deleteMany({
        where: { teamId: { startsWith: 'spike_team_' } },
      }),
      getShardClient(1, 'write').shift.deleteMany({
        where: { teamId: { startsWith: 'spike_team_' } },
      }),
    ]);
    await globalWrite.team.deleteMany({
      where: { id: { startsWith: 'spike_team_' } },
    });
    console.log('Spike cleanup finished: removed all spike_team_* records and shifts.');
  }
}

runSpikeS4Proof()
  .catch((err) => {
    console.error('Spike proof failed with error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await disconnectAll();
  });

