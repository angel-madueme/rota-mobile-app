import { getGlobal, getShardClient, disconnectAll } from '../lib/db.js';

async function printRowCounts() {
  const globalTeams = await getGlobal('read').team.count();
  const shard0Shifts = await getShardClient(0, 'read').shift.count();
  const shard1Shifts = await getShardClient(1, 'read').shift.count();

  console.log('Database Row Counts:');
  console.log(`  rota_global  (teams):  ${globalTeams}`);
  console.log(`  rota_shard_0 (shifts): ${shard0Shifts}`);
  console.log(`  rota_shard_1 (shifts): ${shard1Shifts}`);
}

printRowCounts()
  .catch((err) => {
    console.error('Error fetching row counts:', err);
    process.exit(1);
  })
  .finally(async () => {
    await disconnectAll();
  });
