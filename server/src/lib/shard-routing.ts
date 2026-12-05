import { createHash } from 'node:crypto';
import { getGlobal } from './db.js';

export interface TeamScope {
  teamId: string;
  shardIndex: number;
}

/**
 * Deterministic shard assignment: sha256 of teamId modulo shardCount.
 * Used ONLY when assigning a new team upon creation.
 * Existing teams route by their stored `team.shardIndex`.
 */
export function assignShardIndex(teamId: string, shardCount: number = 2): number {
  if (shardCount <= 0) {
    throw new Error('shardCount must be greater than 0');
  }
  const digest = createHash('sha256').update(teamId).digest();
  return digest.readUInt32BE(0) % shardCount;
}

/**
 * Loads a TeamScope directly from the primary global database using the team's stored shardIndex.
 * Outside HTTP team middleware, background jobs must obtain TeamScope only through this helper.
 */
export async function loadTeamScope(teamId: string): Promise<TeamScope | null> {
  const team = await getGlobal('write').team.findUnique({
    where: { id: teamId },
    select: { id: true, shardIndex: true },
  });
  if (!team) {
    return null;
  }
  return {
    teamId: team.id,
    shardIndex: team.shardIndex,
  };
}

export type ReadKind = 'REPLICA_OK' | 'PRIMARY_ONLY';

/**
 * Pure function to determine whether a read should use the primary or read connection.
 * Primary-only queries (auth, memberships, billing, ledger) always use primary.
 * Replica-eligible queries use primary only if read-your-own-writes (ryow) is active.
 */
export function pickConnection(kind: ReadKind, ryowActive: boolean): 'primary' | 'read' {
  if (kind === 'PRIMARY_ONLY') return 'primary';
  return ryowActive ? 'primary' : 'read';
}
