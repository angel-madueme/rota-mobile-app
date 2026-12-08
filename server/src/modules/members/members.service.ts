import { nanoid } from 'nanoid';
import {
  type CacheOptions,
  buildCalendarVersionKey,
  buildRosterVersionKey,
  bumpCacheVersion,
} from '../../lib/cache.js';
import { Clock, systemClock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import type { TeamScope } from '../../lib/shard-routing.js';
import {
  MembersRepository,
  type AssignableMemberRole,
  type MemberRecord,
  type ShardCleanupResult,
} from './members.repository.js';
import type { UpdateMemberRoleInput } from './members.schema.js';

const OWNER_PROTECTION_MESSAGE = 'This action is not allowed for the team owner';
const DEFAULT_MAX_CLEANUP_ATTEMPTS = 3;
const DEFAULT_CLEANUP_RETRY_DELAY_MS = 25;

export interface RemovalRetryOptions {
  maxAttempts?: number;
  retryDelayMs?: number;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MembersService {
  constructor(
    private readonly repo: MembersRepository = new MembersRepository(),
    private readonly clock: Clock = systemClock,
    private readonly cacheOptions: CacheOptions = {},
    private readonly retryOptions: RemovalRetryOptions = {},
  ) {}

  /**
   * Changes a non-owner team member's role to MANAGER or STAFF.
   * No-op if the member already holds the requested role; bumps roster cache version on change.
   */
  async updateMemberRole(
    teamId: string,
    userId: string,
    input: UpdateMemberRoleInput,
  ): Promise<{ membership: MemberRecord }> {
    const result = await this.repo.updateMemberRole({
      teamId,
      userId,
      role: input.role as AssignableMemberRole,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new AppError('NOT_FOUND', 404, 'Member not found');
    }

    if (result.kind === 'OWNER_PROTECTED') {
      throw new AppError('FORBIDDEN', 403, OWNER_PROTECTION_MESSAGE);
    }

    if (result.changed) {
      await bumpCacheVersion(buildRosterVersionKey(teamId), this.cacheOptions);
    }

    return { membership: result.membership };
  }

  /**
   * Runs one idempotent shard cleanup pass for an already-removed team member and bumps calver
   * strictly after commit.
   */
  async cleanupRemovedMemberOnce(
    scope: TeamScope,
    actorId: string,
    removedUserId: string,
  ): Promise<ShardCleanupResult> {
    const swapParticipantIds = await this.repo.findPendingSwapParticipantIds(scope, removedUserId);
    const knownEmails = await this.repo.findUserEmailsByIds([
      actorId,
      removedUserId,
      ...swapParticipantIds,
    ]);
    const actorEmail = knownEmails.get(actorId) ?? 'unknown';
    const now = this.clock.now();

    const cleanupResult = await this.repo.cleanupRemovedMemberOnShard({
      scope,
      actorId,
      removedUserId,
      actorEmail,
      knownEmails,
      now,
      nextEventId: () => nanoid(),
    });

    await bumpCacheVersion(buildCalendarVersionKey(scope.teamId), this.cacheOptions);

    return cleanupResult;
  }

  /**
   * In-process retry runner (Decision 0046 item 3) for cross-database member removal shard cleanup.
   * Idempotent across retries: only rows that still need cleanup are updated and emit activity events.
   */
  async cleanupRemovedMemberWithRetry(
    scope: TeamScope,
    actorId: string,
    removedUserId: string,
  ): Promise<ShardCleanupResult> {
    const maxAttempts = Math.max(1, this.retryOptions.maxAttempts ?? DEFAULT_MAX_CLEANUP_ATTEMPTS);
    const retryDelayMs = this.retryOptions.retryDelayMs ?? DEFAULT_CLEANUP_RETRY_DELAY_MS;
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await this.cleanupRemovedMemberOnce(scope, actorId, removedUserId);
      } catch (err: unknown) {
        lastError = err;
        logger.warn(
          {
            event: 'member_removal_shard_cleanup_retry',
            teamId: scope.teamId,
            shardIndex: scope.shardIndex,
            removedUserId,
            attempt,
            maxAttempts,
          },
          'Member removal shard cleanup attempt failed',
        );
        if (attempt < maxAttempts) {
          await sleep(retryDelayMs * attempt);
        }
      }
    }

    logger.error(
      {
        event: 'member_removal_shard_cleanup_failed',
        teamId: scope.teamId,
        shardIndex: scope.shardIndex,
        removedUserId,
      },
      'Member removal shard cleanup exhausted retries',
    );
    throw lastError;
  }

  /**
   * Removes a non-owner member:
   * 1. Global DB: lock and delete membership (access revoked immediately, seat freed immediately).
   * 2. Post-commit: bump rosterver:<teamId>.
   * 3. Shard DB (with in-process retry runner): unassign future shifts + write SHIFT_UPDATED,
   *    cancel PENDING swaps + write SWAP_CANCELLED (MEMBER_REMOVED), then bump calver:<teamId>.
   */
  async removeMember(
    teamId: string,
    userId: string,
    actorUserId?: string,
  ): Promise<{ id: string; userId: string; removed: true }> {
    const result = await this.repo.removeMember(teamId, userId);

    if (result.kind === 'NOT_FOUND') {
      throw new AppError('NOT_FOUND', 404, 'Member not found');
    }

    if (result.kind === 'OWNER_PROTECTED') {
      throw new AppError('FORBIDDEN', 403, OWNER_PROTECTION_MESSAGE);
    }

    await bumpCacheVersion(buildRosterVersionKey(teamId), this.cacheOptions);

    const scope: TeamScope = {
      teamId,
      shardIndex: result.shardIndex,
    };
    const effectiveActorId = actorUserId ?? result.ownerId;
    await this.cleanupRemovedMemberWithRetry(scope, effectiveActorId, userId);

    return {
      id: result.id,
      userId: result.userId,
      removed: true,
    };
  }
}
