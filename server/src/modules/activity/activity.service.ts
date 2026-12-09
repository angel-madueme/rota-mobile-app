import { config } from '../../config/env.js';
import type { TeamScope } from '../../lib/shard-routing.js';
import { decodeActivityCursor, encodeActivityCursor } from './activity.cursor.js';
import { ActivityRepository } from './activity.repository.js';
import type { ListActivityQuery } from './activity.schema.js';

export class ActivityService {
  constructor(
    private readonly repo: ActivityRepository = new ActivityRepository(),
    private readonly cursorSecret: string = config.JWT_ACCESS_SECRET,
  ) {}

  async listActivity(scope: TeamScope, query: ListActivityQuery) {
    const cursor = query.cursor ? decodeActivityCursor(query.cursor, this.cursorSecret) : undefined;
    const rows = await this.repo.listActivity(scope, query.limit, cursor);
    const items = rows.slice(0, query.limit).map((row) => ({
      id: row.id,
      type: row.type,
      occurredAt: row.createdAt.toISOString(),
      payload: row.payload,
    }));
    const last = rows[query.limit - 1];
    return {
      items,
      nextCursor: rows.length > query.limit && last
        ? encodeActivityCursor(last, this.cursorSecret)
        : null,
    };
  }
}
