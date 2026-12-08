import { Prisma } from '../../generated/shard/index.js';
import { getShardClient } from '../../lib/db.js';
import type { TeamScope } from '../../lib/shard-routing.js';
import type { ActivityPosition } from './activity.cursor.js';
import type { ACTIVITY_EVENT_TYPES } from './activity.types.js';

export interface ActivityRow extends ActivityPosition {
  type: typeof ACTIVITY_EVENT_TYPES[keyof typeof ACTIVITY_EVENT_TYPES];
  payload: Prisma.JsonValue;
}

/** Shared with the EXPLAIN runner so measurement uses the actual feed query. */
export function buildActivityQuery(teamId: string, limit: number, cursor?: ActivityPosition): Prisma.Sql {
  const after = cursor
    ? Prisma.sql`AND (created_at, id) < (${cursor.createdAt.toISOString()}::timestamp(3), ${cursor.id})`
    : Prisma.empty;
  return Prisma.sql`
    SELECT id, type, payload, created_at AS "createdAt"
    FROM activity_events
    WHERE team_id = ${teamId} ${after}
    ORDER BY created_at DESC, id DESC
    LIMIT ${limit + 1}
  `;
}

export class ActivityRepository {
  async listActivity(scope: TeamScope, limit: number, cursor?: ActivityPosition): Promise<ActivityRow[]> {
    // Read routing and page-1 caching arrive in M6 (decision 0046).
    return getShardClient(scope.shardIndex, 'write').$queryRaw<ActivityRow[]>(
      buildActivityQuery(scope.teamId, limit, cursor),
    );
  }
}
