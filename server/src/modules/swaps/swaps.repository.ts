import type { Role } from '../../generated/global/index.js';
import type {
  Prisma as ShardPrisma,
  PrismaClient as ShardPrismaClient,
  SwapRequest,
  SwapStatus,
} from '../../generated/shard/index.js';
import { getShardClient } from '../../lib/db.js';
import type { TeamScope } from '../../lib/shard-routing.js';
import {
  ACTIVITY_EVENT_TYPES,
  type SwapActivityPayload,
  type SwapCancelledPayload,
} from '../activity/activity.types.js';
import { hasShiftEnded } from '../shifts/shifts.constants.js';
import {
  SHARD_TRANSACTION_OPTIONS,
  ShiftsRepository,
  type ShardTransactionClient,
  type ShiftRecord,
} from '../shifts/shifts.repository.js';
import { MAX_SWAPS_LIST_LIMIT } from './swaps.constants.js';

export interface SwapRecord {
  id: string;
  teamId: string;
  shiftId: string;
  requesterId: string;
  targetUserId: string;
  targetAcceptedAt: Date | null;
  status: SwapStatus;
  version: number;
  createdAt: Date;
  resolvedAt: Date | null;
  resolvedBy: string | null;
}

export interface SwapShiftSummaryRecord {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  assigneeUserId: string | null;
}

export interface SwapWithShiftRecord {
  swap: SwapRecord;
  shift: SwapShiftSummaryRecord | null;
}

export type CreateSwapRepoResult =
  | { kind: 'SHIFT_NOT_FOUND' }
  | { kind: 'NOT_ASSIGNEE' }
  | { kind: 'PAST_SHIFT' }
  | { kind: 'SELF_TARGET' }
  | { kind: 'NON_MEMBER_TARGET' }
  | { kind: 'DUPLICATE_PENDING' }
  | { kind: 'SHIFT_HAS_PENDING_COVER' }
  | { kind: 'TARGET_OVERLAP' }
  | { kind: 'OK'; swap: SwapRecord; shift: SwapShiftSummaryRecord };

export type ApproveSwapRepoResult =
  | { kind: 'NOT_ACCEPTED' }
  | { kind: 'NOT_FOUND' }
  | { kind: 'ALREADY_RESOLVED' }
  | { kind: 'SHIFT_ENDED' }
  | { kind: 'TARGET_NOT_MEMBER' }
  | { kind: 'OVERLAP' }
  | { kind: 'OK'; swap: SwapRecord; shift: SwapShiftSummaryRecord };

export type ResolveSwapWithoutMoveResult =
  | { kind: 'NOT_FOUND' }
  | { kind: 'NOT_REQUESTER' }
  | { kind: 'ALREADY_RESOLVED' }
  | { kind: 'OK'; swap: SwapRecord; shift: SwapShiftSummaryRecord | null };

function toSwapRecord(row: SwapRequest): SwapRecord {
  return {
    id: row.id,
    teamId: row.teamId,
    shiftId: row.shiftId,
    requesterId: row.requesterId,
    targetUserId: row.targetUserId,
    targetAcceptedAt: row.targetAcceptedAt,
    status: row.status,
    version: row.version,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt,
    resolvedBy: row.resolvedBy,
  };
}

function toShiftSummary(shift: ShiftRecord): SwapShiftSummaryRecord {
  return {
    id: shift.id,
    title: shift.title,
    startsAt: shift.startsAt,
    endsAt: shift.endsAt,
    assigneeUserId: shift.assigneeUserId,
  };
}

function isPendingSwapUniqueViolation(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) {
    return false;
  }
  const code = (err as { code?: unknown }).code;
  if (code === 'P2002') {
    const target = (err as { meta?: { target?: unknown } }).meta?.target;
    if (Array.isArray(target)) {
      return target.includes('shift_id') || target.includes('shiftId');
    }
    if (typeof target === 'string') {
      return target.includes('swap_requests_shift_id_pending_key') || target.includes('shift_id');
    }
    return true;
  }
  return code === '23505';
}

export class SwapsRepository {
  constructor(private readonly shiftsRepo: ShiftsRepository = new ShiftsRepository()) {}

  /**
   * Acquires a FOR UPDATE row lock on a single swap_requests row strictly scoped by teamId.
   * Must always be called AFTER locking the parent shift row and any advisory lock (Decision 0048).
   */
  async lockSwapForUpdate(
    tx: ShardTransactionClient,
    teamId: string,
    swapId: string,
  ): Promise<SwapRecord | null> {
    const rows = await tx.$queryRaw<Array<SwapRequest>>`
      SELECT
        id,
        team_id AS "teamId",
        shift_id AS "shiftId",
        requester_id AS "requesterId",
        target_user_id AS "targetUserId",
        target_accepted_at AS "targetAcceptedAt",
        status,
        version,
        created_at AS "createdAt",
        resolved_at AS "resolvedAt",
        resolved_by AS "resolvedBy"
      FROM swap_requests
      WHERE id = ${swapId} AND team_id = ${teamId}
      FOR UPDATE
    `;
    return rows[0] ? toSwapRecord(rows[0]) : null;
  }

  /**
   * Loads one swap strictly scoped by TeamScope (unlocked, for routing/permission pre-checks).
   */
  async findSwapById(scope: TeamScope, swapId: string): Promise<SwapRecord | null> {
    const shard: ShardPrismaClient = getShardClient(scope.shardIndex, 'write');
    const row = await shard.swapRequest.findFirst({
      where: {
        id: swapId,
        teamId: scope.teamId,
      },
    });
    return row ? toSwapRecord(row) : null;
  }

  /**
   * Lists team swaps newest first (hard capped at 100), enforcing Staff visibility.
   */
  async listSwaps(
    scope: TeamScope,
    params: {
      viewerUserId: string;
      viewerRole: Role;
      status?: SwapStatus;
    },
  ): Promise<SwapWithShiftRecord[]> {
    const shard: ShardPrismaClient = getShardClient(scope.shardIndex, 'write');

    const where: ShardPrisma.SwapRequestWhereInput = {
      teamId: scope.teamId,
      ...(params.status ? { status: params.status } : {}),
      ...(params.viewerRole === 'STAFF'
        ? {
            OR: [{ requesterId: params.viewerUserId }, { targetUserId: params.viewerUserId }],
          }
        : {}),
    };

    const swaps = await shard.swapRequest.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: MAX_SWAPS_LIST_LIMIT,
    });

    if (swaps.length === 0) {
      return [];
    }

    const shiftIds = Array.from(new Set(swaps.map((s) => s.shiftId)));
    const shifts = await shard.shift.findMany({
      where: {
        teamId: scope.teamId,
        id: { in: shiftIds },
      },
      select: {
        id: true,
        title: true,
        startsAt: true,
        endsAt: true,
        assigneeUserId: true,
      },
    });

    const shiftMap = new Map<string, SwapShiftSummaryRecord>();
    for (const shift of shifts) {
      shiftMap.set(shift.id, shift);
    }

    return swaps.map((swap) => ({
      swap: toSwapRecord(swap),
      shift: shiftMap.get(swap.shiftId) ?? null,
    }));
  }

  /**
   * Creates a PENDING swap request and SWAP_REQUESTED activity event in one shard transaction.
   * Lock order: (1) shift FOR UPDATE -> (2) target advisory lock -> (3) pending swap check/insert.
   */
  async createSwapWithActivity(params: {
    scope: TeamScope;
    swapId: string;
    eventId: string;
    shiftId: string;
    requesterId: string;
    targetUserId: string;
    requesterEmail: string;
    targetEmail: string | null;
    now: Date;
  }): Promise<CreateSwapRepoResult> {
    const shard: ShardPrismaClient = getShardClient(params.scope.shardIndex, 'write');

    try {
      return await shard.$transaction(async (tx) => {
        // (1) Shift row lock first so team-scoped existence (404) and assignee permission (403) run before target checks
        const lockedShift = await this.shiftsRepo.lockShiftForUpdate(
          tx,
          params.scope.teamId,
          params.shiftId,
        );
        if (!lockedShift) {
          return { kind: 'SHIFT_NOT_FOUND' };
        }
        if (lockedShift.assigneeUserId === null || lockedShift.assigneeUserId !== params.requesterId) {
          return { kind: 'NOT_ASSIGNEE' };
        }
        if (lockedShift.startsAt.getTime() <= params.now.getTime()) {
          return { kind: 'PAST_SHIFT' };
        }
        if (lockedShift.coverRequestedAt !== null) {
          return { kind: 'SHIFT_HAS_PENDING_COVER' };
        }
        if (params.targetUserId === params.requesterId) {
          return { kind: 'SELF_TARGET' };
        }
        if (!params.targetEmail) {
          return { kind: 'NON_MEMBER_TARGET' };
        }
        const targetEmail = params.targetEmail;

        // (2) Target assignee advisory lock
        await this.shiftsRepo.acquireAssigneeShiftLock(tx, params.scope.teamId, params.targetUserId);

        // (3) Pending cover and pending swap checks guarded by partial unique indexes
        const existingPendingCover = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id
          FROM cover_offers
          WHERE shift_id = ${params.shiftId}
            AND team_id = ${params.scope.teamId}
            AND status = 'PENDING'
          FOR UPDATE
        `;
        if (existingPendingCover[0]) {
          return { kind: 'SHIFT_HAS_PENDING_COVER' };
        }

        const existingPending = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id
          FROM swap_requests
          WHERE shift_id = ${params.shiftId}
            AND team_id = ${params.scope.teamId}
            AND status = 'PENDING'
          FOR UPDATE
        `;
        if (existingPending[0]) {
          return { kind: 'DUPLICATE_PENDING' };
        }

        const targetClashes = await this.shiftsRepo.hasOverlappingAssigneeShift(
          tx,
          params.scope.teamId,
          params.targetUserId,
          lockedShift.startsAt,
          lockedShift.endsAt,
        );
        if (targetClashes) {
          return { kind: 'TARGET_OVERLAP' };
        }

        const created = await tx.swapRequest.create({
          data: {
            id: params.swapId,
            teamId: params.scope.teamId,
            shiftId: lockedShift.id,
            requesterId: params.requesterId,
            targetUserId: params.targetUserId,
            status: 'PENDING',
            version: 1,
            createdAt: params.now,
          },
        });

        const payload: SwapActivityPayload = {
          swapId: created.id,
          shiftId: lockedShift.id,
          shiftTitle: lockedShift.title,
          shiftStartsAt: lockedShift.startsAt.toISOString(),
          shiftEndsAt: lockedShift.endsAt.toISOString(),
          requesterEmail: params.requesterEmail,
          targetEmail,
          actorEmail: params.requesterEmail,
        };

        await this.shiftsRepo.insertActivityEvent(tx, {
          id: params.eventId,
          teamId: params.scope.teamId,
          type: ACTIVITY_EVENT_TYPES.SWAP_REQUESTED,
          actorId: params.requesterId,
          subjectId: created.id,
          payload,
          createdAt: params.now,
        });

        return {
          kind: 'OK',
          swap: toSwapRecord(created),
          shift: toShiftSummary(lockedShift),
        };
      }, SHARD_TRANSACTION_OPTIONS);
    } catch (err: unknown) {
      if (isPendingSwapUniqueViolation(err)) {
        return { kind: 'DUPLICATE_PENDING' };
      }
      throw err;
    }
  }

  /**
   * Approves a PENDING swap, re-checking overlap and conditional version update, moves the shift,
   * and writes SWAP_APPROVED in the same shard transaction.
   * Lock order: (1) shift FOR UPDATE -> (2) target advisory lock -> (3) swap FOR UPDATE + conditional update.
   */
  async approveSwapWithActivity(params: {
    scope: TeamScope;
    swapId: string;
    shiftId: string;
    targetUserId: string;
    eventId: string;
    actorId: string;
    actorEmail: string;
    requesterEmail: string;
    targetEmail: string;
    knownMemberIds: Set<string>;
    now: Date;
  }): Promise<ApproveSwapRepoResult> {
    const shard: ShardPrismaClient = getShardClient(params.scope.shardIndex, 'write');

    return shard.$transaction(async (tx) => {
      // (1) Shift row lock
      const lockedShift = await this.shiftsRepo.lockShiftForUpdate(
        tx,
        params.scope.teamId,
        params.shiftId,
      );
      if (!lockedShift) {
        const orphanSwap = await this.lockSwapForUpdate(tx, params.scope.teamId, params.swapId);
        if (!orphanSwap) {
          return { kind: 'NOT_FOUND' };
        }
        return orphanSwap.status !== 'PENDING'
          ? { kind: 'ALREADY_RESOLVED' }
          : { kind: 'NOT_FOUND' };
      }

      // (2) Target assignee advisory lock
      await this.shiftsRepo.acquireAssigneeShiftLock(tx, params.scope.teamId, params.targetUserId);

      // (3) Swap row lock and status/version conditional update
      const lockedSwap = await this.lockSwapForUpdate(tx, params.scope.teamId, params.swapId);
      if (!lockedSwap) {
        return { kind: 'NOT_FOUND' };
      }
      if (lockedSwap.status !== 'PENDING') {
        return { kind: 'ALREADY_RESOLVED' };
      }
      if (hasShiftEnded(lockedShift.endsAt, params.now)) {
        return { kind: 'SHIFT_ENDED' };
      }
      if (!lockedSwap.targetAcceptedAt) {
        return { kind: 'NOT_ACCEPTED' };
      }
      if (!params.knownMemberIds.has(lockedSwap.targetUserId)) {
        return { kind: 'TARGET_NOT_MEMBER' };
      }

      const clashes = await this.shiftsRepo.hasOverlappingAssigneeShift(
        tx,
        params.scope.teamId,
        lockedSwap.targetUserId,
        lockedShift.startsAt,
        lockedShift.endsAt,
        lockedShift.id,
      );
      if (clashes) {
        return { kind: 'OVERLAP' };
      }

      const conditional = await tx.swapRequest.updateMany({
        where: {
          id: lockedSwap.id,
          teamId: params.scope.teamId,
          status: 'PENDING',
          version: lockedSwap.version,
        },
        data: {
          status: 'APPROVED',
          version: { increment: 1 },
          resolvedAt: params.now,
          resolvedBy: params.actorId,
        },
      });
      if (conditional.count !== 1) {
        return { kind: 'ALREADY_RESOLVED' };
      }

      const updatedShift = await tx.shift.update({
        where: {
          id: lockedShift.id,
          teamId: params.scope.teamId,
        },
        data: {
          assigneeUserId: lockedSwap.targetUserId,
          updatedAt: params.now,
        },
      });

      const updatedSwap: SwapRecord = {
        ...lockedSwap,
        status: 'APPROVED',
        version: lockedSwap.version + 1,
        resolvedAt: params.now,
        resolvedBy: params.actorId,
      };

      const payload: SwapActivityPayload = {
        swapId: updatedSwap.id,
        shiftId: updatedShift.id,
        shiftTitle: updatedShift.title,
        shiftStartsAt: updatedShift.startsAt.toISOString(),
        shiftEndsAt: updatedShift.endsAt.toISOString(),
        requesterEmail: params.requesterEmail,
        targetEmail: params.targetEmail,
        actorEmail: params.actorEmail,
      };

      await this.shiftsRepo.insertActivityEvent(tx, {
        id: params.eventId,
        teamId: params.scope.teamId,
        type: ACTIVITY_EVENT_TYPES.SWAP_APPROVED,
        actorId: params.actorId,
        subjectId: updatedSwap.id,
        payload,
        createdAt: params.now,
      });

      return {
        kind: 'OK',
        swap: updatedSwap,
        shift: {
          id: updatedShift.id,
          title: updatedShift.title,
          startsAt: updatedShift.startsAt,
          endsAt: updatedShift.endsAt,
          assigneeUserId: updatedShift.assigneeUserId,
        },
      };
    }, SHARD_TRANSACTION_OPTIONS);
  }

  /**
   * Shared transaction handler for rejecting or requester-cancelling a PENDING swap without moving the shift.
   * Lock order: (1) shift FOR UPDATE (if shift still exists) -> (3) swap FOR UPDATE + conditional update.
   */
  async resolvePendingSwapWithoutShiftMove(params: {
    scope: TeamScope;
    swapId: string;
    shiftId: string;
    eventId: string;
    actorId: string;
    actorEmail: string;
    requesterEmail: string;
    targetEmail: string;
    nextStatus: 'REJECTED' | 'CANCELLED';
    requiredRequesterId?: string;
    now: Date;
  }): Promise<ResolveSwapWithoutMoveResult> {
    const shard: ShardPrismaClient = getShardClient(params.scope.shardIndex, 'write');

    return shard.$transaction(async (tx) => {
      // (1) Shift row lock first (when shift still exists)
      const lockedShift = await this.shiftsRepo.lockShiftForUpdate(
        tx,
        params.scope.teamId,
        params.shiftId,
      );

      // (3) Swap row lock + conditional PENDING/version update
      const lockedSwap = await this.lockSwapForUpdate(tx, params.scope.teamId, params.swapId);
      if (!lockedSwap) {
        return { kind: 'NOT_FOUND' };
      }
      if (params.requiredRequesterId && lockedSwap.requesterId !== params.requiredRequesterId) {
        return { kind: 'NOT_REQUESTER' };
      }
      if (lockedSwap.status !== 'PENDING') {
        return { kind: 'ALREADY_RESOLVED' };
      }
      if (!lockedShift) {
        return { kind: 'NOT_FOUND' };
      }

      const conditional = await tx.swapRequest.updateMany({
        where: {
          id: lockedSwap.id,
          teamId: params.scope.teamId,
          status: 'PENDING',
          version: lockedSwap.version,
        },
        data: {
          status: params.nextStatus,
          version: { increment: 1 },
          resolvedAt: params.now,
          resolvedBy: params.actorId,
        },
      });
      if (conditional.count !== 1) {
        return { kind: 'ALREADY_RESOLVED' };
      }

      const updatedSwap: SwapRecord = {
        ...lockedSwap,
        status: params.nextStatus,
        version: lockedSwap.version + 1,
        resolvedAt: params.now,
        resolvedBy: params.actorId,
      };

      const basePayload: SwapActivityPayload = {
        swapId: updatedSwap.id,
        shiftId: lockedShift.id,
        shiftTitle: lockedShift.title,
        shiftStartsAt: lockedShift.startsAt.toISOString(),
        shiftEndsAt: lockedShift.endsAt.toISOString(),
        requesterEmail: params.requesterEmail,
        targetEmail: params.targetEmail,
        actorEmail: params.actorEmail,
      };

      if (params.nextStatus === 'CANCELLED') {
        const cancelledPayload: SwapCancelledPayload = {
          ...basePayload,
          cause: 'REQUESTER',
        };
        await this.shiftsRepo.insertActivityEvent(tx, {
          id: params.eventId,
          teamId: params.scope.teamId,
          type: ACTIVITY_EVENT_TYPES.SWAP_CANCELLED,
          actorId: params.actorId,
          subjectId: updatedSwap.id,
          payload: cancelledPayload,
          createdAt: params.now,
        });
      } else {
        await this.shiftsRepo.insertActivityEvent(tx, {
          id: params.eventId,
          teamId: params.scope.teamId,
          type: ACTIVITY_EVENT_TYPES.SWAP_REJECTED,
          actorId: params.actorId,
          subjectId: updatedSwap.id,
          payload: basePayload,
          createdAt: params.now,
        });
      }

      return {
        kind: 'OK',
        swap: updatedSwap,
        shift: toShiftSummary(lockedShift),
      };
    }, SHARD_TRANSACTION_OPTIONS);
  }

  /**
   * Consent follows the same shift -> assignee -> swap order as approval (decision 0053).
   * The accepted marker, version and snapshot event commit together.
   */
  async respondToSwapWithActivity(params: {
    scope: TeamScope; swapId: string; shiftId: string; targetUserId: string;
    actorId: string; actorEmail: string; requesterEmail: string; targetEmail: string;
    eventId: string; action: 'accept' | 'decline'; now: Date;
  }): Promise<
    | { kind: 'NOT_FOUND' | 'NOT_TARGET' | 'ALREADY_RESOLVED' | 'SHIFT_ENDED' | 'OVERLAP' }
    | { kind: 'OK'; swap: SwapRecord; shift: SwapShiftSummaryRecord | null }
  > {
    const shard = getShardClient(params.scope.shardIndex, 'write');
    return shard.$transaction(async (tx) => {
      const shift = await this.shiftsRepo.lockShiftForUpdate(tx, params.scope.teamId, params.shiftId);
      if (shift) {
        await this.shiftsRepo.acquireAssigneeShiftLock(tx, params.scope.teamId, params.targetUserId);
      }
      const swap = await this.lockSwapForUpdate(tx, params.scope.teamId, params.swapId);
      if (!swap) return { kind: 'NOT_FOUND' };
      if (swap.targetUserId !== params.actorId) return { kind: 'NOT_TARGET' };
      if (swap.status !== 'PENDING') return { kind: 'ALREADY_RESOLVED' };
      if (params.action === 'accept' && shift && hasShiftEnded(shift.endsAt, params.now)) {
        return { kind: 'SHIFT_ENDED' };
      }
      // Idempotency precedes overlap: a retry must not re-decide an accepted request.
      if (swap.targetAcceptedAt) {
        return params.action === 'accept'
          ? { kind: 'OK', swap, shift: shift ? toShiftSummary(shift) : null }
          : { kind: 'ALREADY_RESOLVED' };
      }
      if (!shift) return { kind: 'NOT_FOUND' };
      if (params.action === 'accept' && await this.shiftsRepo.hasOverlappingAssigneeShift(
        tx, params.scope.teamId, swap.targetUserId, shift.startsAt, shift.endsAt, shift.id,
      )) return { kind: 'OVERLAP' };
      const data = params.action === 'accept'
        ? { targetAcceptedAt: params.now, version: { increment: 1 } }
        : { status: 'REJECTED' as const, resolvedAt: params.now, resolvedBy: params.actorId,
          version: { increment: 1 } };
      const changed = await tx.swapRequest.updateMany({
        where: { id: swap.id, teamId: params.scope.teamId, status: 'PENDING',
          version: swap.version, targetAcceptedAt: null }, data,
      });
      if (changed.count !== 1) return { kind: 'ALREADY_RESOLVED' };
      const updated = await tx.swapRequest.findFirstOrThrow({
        where: { id: swap.id, teamId: params.scope.teamId },
      });
      const payload: SwapActivityPayload = {
        swapId: swap.id, shiftId: shift.id, shiftTitle: shift.title,
        shiftStartsAt: shift.startsAt.toISOString(), shiftEndsAt: shift.endsAt.toISOString(),
        requesterEmail: params.requesterEmail, targetEmail: params.targetEmail,
        actorEmail: params.actorEmail,
      };
      await this.shiftsRepo.insertActivityEvent(tx, {
        id: params.eventId, teamId: params.scope.teamId,
        type: params.action === 'accept' ? ACTIVITY_EVENT_TYPES.SWAP_ACCEPTED : ACTIVITY_EVENT_TYPES.SWAP_DECLINED,
        actorId: params.actorId, subjectId: swap.id, payload, createdAt: params.now,
      });
      return { kind: 'OK', swap: toSwapRecord(updated), shift: toShiftSummary(shift) };
    }, SHARD_TRANSACTION_OPTIONS);
  }
}
