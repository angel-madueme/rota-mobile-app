import { createHash } from 'node:crypto';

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
