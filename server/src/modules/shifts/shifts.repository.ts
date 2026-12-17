import { getGlobal, getShardClient } from '../../lib/db.js';
import type { TeamScope } from '../../lib/shard-routing.js';
import type {
  CoverOfferStatus,
  Prisma as ShardPrisma,
  PrismaClient as ShardPrismaClient,
  Shift,
} from '../../generated/shard/index.js';
import type { PrismaClient as GlobalPrismaClient } from '../../generated/global/index.js';
import { SHIFT_OVERLAP_LOOKBACK_MS, hasShiftEnded } from './shifts.constants.js';
import {
  ACTIVITY_EVENT_TYPES,
  type ActivityEventPayload,
  type CoverCancelCause,
  type CoverCancelledPayload,
  type ShiftCreatedPayload,
  type ShiftDeletedPayload,
  type ShiftUpdatedChanges,
  type ShiftUpdatedPayload,
  type SwapCancelCause,
  type SwapCancelledPayload,
} from '../activity/activity.types.js';

export const SHARD_TRANSACTION_OPTIONS = {
  maxWait: 10_000,
  timeout: 10_000,
} as const;

export type ShardTransactionClient = ShardPrisma.TransactionClient;

export interface ShiftRecord {
  id: string;
  teamId: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  assigneeUserId: string | null;
  coverRequestedAt: Date | null;
  note: string | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface PendingCoverOfferSummaryRecord {
  id: string;
  shiftId: string;
  offererUserId: string;
  status: CoverOfferStatus;
}

export interface CreateShiftRepoParams {
  scope: TeamScope;
  shiftId: string;
  eventId: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  assigneeUserId: string | null;
  note: string | null;
  createdBy: string;
  actorEmail: string;
  assigneeEmail: string | null;
  now: Date;
}

export interface UpdateShiftRepoParams {
  scope: TeamScope;
  shiftId: string;
  eventId: string;
  cancelEventId: string;
  coverCancelEventId?: string;
  actorId: string;
  actorEmail: string;
  patch: {
    title?: string;
    startsAt?: Date;
    endsAt?: Date;
    assigneeUserId?: string | null;
    note?: string | null;
  };
  knownEmails: Map<string, string>;
  now: Date;
}

export type CreateShiftRepoResult =
  | { kind: 'OVERLAP' }
  | { kind: 'OK'; shift: ShiftRecord };

export type UpdateShiftRepoResult =
  | { kind: 'NOT_FOUND' }
  | { kind: 'SHIFT_ENDED' }
  | { kind: 'INVALID_TIME_RANGE'; message: string }
  | { kind: 'OVERLAP' }
  | { kind: 'OK'; shift: ShiftRecord };

export type DeleteShiftRepoResult =
  | { kind: 'NOT_FOUND' }
  | { kind: 'SHIFT_ENDED' }
  | { kind: 'OK'; id: string };

function toShiftRecord(row: Shift): ShiftRecord {
  return {
    id: row.id,
    teamId: row.teamId,
    title: row.title,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    assigneeUserId: row.assigneeUserId,
    coverRequestedAt: row.coverRequestedAt,
    note: row.note,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class ShiftsRepository {
  constructor(private readonly globalDb: GlobalPrismaClient = getGlobal('write')) {}

  /**
   * Loads an active user's email from the primary global database.
   */
  async findUserEmailById(userId: string): Promise<string | null> {
    const user = await this.globalDb.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });
    return user ? user.email.toLowerCase() : null;
  }

  /**
   * Loads a Map<userId, lowercasedEmail> for all current members of teamId from the primary global DB.
   * Checking this map both validates current membership and supplies snapshots for activity payloads.
   */
  async findTeamMemberEmailMap(teamId: string): Promise<Map<string, string>> {
    const memberships = await this.globalDb.membership.findMany({
      where: { teamId },
      select: {
        userId: true,
        user: {
          select: { email: true },
        },
      },
    });
    const map = new Map<string, string>();
    for (const m of memberships) {
      map.set(m.userId, m.user.email.toLowerCase());
    }
    return map;
  }

  /**
   * Acquires a FOR UPDATE row lock on a single shift strictly scoped by teamId.
   * Must always be acquired BEFORE advisory or swap_requests locks (Decision 0048).
   */
  async lockShiftForUpdate(
    tx: ShardTransactionClient,
    teamId: string,
    shiftId: string,
  ): Promise<ShiftRecord | null> {
    const lockedRows = await tx.$queryRaw<Array<ShiftRecord>>`
      SELECT
        id,
        team_id AS "teamId",
        title,
        starts_at AS "startsAt",
        ends_at AS "endsAt",
        assignee_user_id AS "assigneeUserId",
        cover_requested_at AS "coverRequestedAt",
        note,
        created_by AS "createdBy",
        created_at AS "createdAt",
        updated_at AS "updatedAt"
      FROM shifts
      WHERE id = ${shiftId} AND team_id = ${teamId}
      FOR UPDATE
    `;
    return lockedRows[0] ?? null;
  }

  /**
   * Acquires a transaction-scoped advisory lock in PostgreSQL keyed on (teamId, assigneeUserId)
   * so concurrent overlap checks for the same assignee serialize cleanly.
   * Uses a parameterized tagged-template raw query as documented in Decision 0047.
   */
  async acquireAssigneeShiftLock(
    tx: ShardTransactionClient,
    teamId: string,
    assigneeUserId: string,
  ): Promise<void> {
    await tx.$queryRaw`
      SELECT pg_advisory_xact_lock(hashtext(${teamId}), hashtext(${assigneeUserId}))::text AS lock_ack
    `;
  }

  /**
   * Writes an activity event inside the active shard transaction.
   */
  async insertActivityEvent(
    tx: ShardTransactionClient,
    params: {
      id: string;
      teamId: string;
      type: string;
      actorId: string;
      subjectId: string;
      payload: ActivityEventPayload;
      createdAt: Date;
    },
  ): Promise<void> {
    await tx.activityEvent.create({
      data: {
        id: params.id,
        teamId: params.teamId,
        type: params.type,
        actorId: params.actorId,
        subjectId: params.subjectId,
        payload: params.payload as unknown as ShardPrisma.InputJsonValue,
        createdAt: params.createdAt,
      },
    });
  }

  /**
   * Lists all shifts for scope.teamId overlapping half-open [from, to), ordered by startsAt then id.
   * Uses startsAt >= from - 24h to align with the (team_id, starts_at) index, relying on the
   * database CHECK constraint enforcing ends_at - starts_at <= 24 hours.
   */
  async listShiftsInRange(scope: TeamScope, from: Date, to: Date): Promise<ShiftRecord[]> {
    const shard: ShardPrismaClient = getShardClient(scope.shardIndex, 'write');
    const lookbackFloor = new Date(from.getTime() - SHIFT_OVERLAP_LOOKBACK_MS);

    const rows = await shard.shift.findMany({
      where: {
        teamId: scope.teamId,
        startsAt: {
          gte: lookbackFloor,
          lt: to,
        },
        endsAt: {
          gt: from,
        },
      },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    });

    return rows.map(toShiftRecord);
  }

  /**
   * Loads user ids of any PENDING swap on shiftId so email snapshots can be resolved before tx.
   */
  async findPendingSwapUsers(
    scope: TeamScope,
    shiftId: string,
  ): Promise<{ requesterId: string; targetUserId: string } | null> {
    const shard: ShardPrismaClient = getShardClient(scope.shardIndex, 'write');
    const row = await shard.swapRequest.findFirst({
      where: {
        teamId: scope.teamId,
        shiftId,
        status: 'PENDING',
      },
      select: {
        requesterId: true,
        targetUserId: true,
      },
    });
    return row;
  }

  /**
   * Batch-loads PENDING cover offers keyed by shiftId strictly scoped by TeamScope.
   */
  async findPendingCoverOffersByShiftIds(
    scope: TeamScope,
    shiftIds: readonly string[],
  ): Promise<Map<string, PendingCoverOfferSummaryRecord>> {
    const map = new Map<string, PendingCoverOfferSummaryRecord>();
    if (shiftIds.length === 0) {
      return map;
    }
    const shard: ShardPrismaClient = getShardClient(scope.shardIndex, 'write');
    const rows = await shard.coverOffer.findMany({
      where: {
        teamId: scope.teamId,
        shiftId: { in: Array.from(shiftIds) },
        status: 'PENDING',
      },
      select: {
        id: true,
        shiftId: true,
        offererUserId: true,
        status: true,
      },
    });
    for (const row of rows) {
      map.set(row.shiftId, row);
    }
    return map;
  }

  /**
   * Loads user id of any PENDING cover offer on shiftId so email snapshots can be resolved before tx.
   */
  async findPendingCoverOfferUser(
    scope: TeamScope,
    shiftId: string,
  ): Promise<string | null> {
    const shard: ShardPrismaClient = getShardClient(scope.shardIndex, 'write');
    const row = await shard.coverOffer.findFirst({
      where: {
        teamId: scope.teamId,
        shiftId,
        status: 'PENDING',
      },
      select: {
        offererUserId: true,
      },
    });
    return row ? row.offererUserId : null;
  }

  /**
   * Cancels any PENDING cover offer on a locked shift and records COVER_CANCELLED when a cover request
   * or pending offer was active on the shift.
   * Must be called strictly AFTER lockShiftForUpdate (and any assignee advisory lock).
   */
  private async cancelPendingCoverOnShiftInTx(
    tx: ShardTransactionClient,
    params: {
      teamId: string;
      lockedShift: ShiftRecord;
      cancelEventId: string;
      actorId: string;
      actorEmail: string;
      knownEmails: Map<string, string>;
      cause: CoverCancelCause;
      now: Date;
    },
  ): Promise<void> {
    const pendingRows = await tx.$queryRaw<
      Array<{ id: string; offererUserId: string; version: number }>
    >`
      SELECT
        id,
        offerer_user_id AS "offererUserId",
        version
      FROM cover_offers
      WHERE shift_id = ${params.lockedShift.id}
        AND team_id = ${params.teamId}
        AND status = 'PENDING'
      FOR UPDATE
    `;
    const pending = pendingRows[0];
    let cancelledOffer = false;

    if (pending) {
      const updated = await tx.coverOffer.updateMany({
        where: {
          id: pending.id,
          teamId: params.teamId,
          status: 'PENDING',
          version: pending.version,
        },
        data: {
          status: 'CANCELLED',
          version: { increment: 1 },
          decidedAt: params.now,
          decidedByUserId: params.actorId,
        },
      });
      cancelledOffer = updated.count === 1;
    }

    if (!cancelledOffer && params.lockedShift.coverRequestedAt === null) {
      return;
    }

    const ownerEmail =
      params.lockedShift.assigneeUserId !== null
        ? (params.knownEmails.get(params.lockedShift.assigneeUserId) ?? 'unknown')
        : null;
    const offererEmail =
      cancelledOffer && pending ? (params.knownEmails.get(pending.offererUserId) ?? 'unknown') : null;

    const payload: CoverCancelledPayload = {
      ...(cancelledOffer && pending ? { offerId: pending.id } : {}),
      shiftId: params.lockedShift.id,
      shiftTitle: params.lockedShift.title,
      shiftStartsAt: params.lockedShift.startsAt.toISOString(),
      shiftEndsAt: params.lockedShift.endsAt.toISOString(),
      ownerEmail,
      offererEmail,
      actorEmail: params.actorEmail,
      cause: params.cause,
    };

    await this.insertActivityEvent(tx, {
      id: params.cancelEventId,
      teamId: params.teamId,
      type: ACTIVITY_EVENT_TYPES.COVER_CANCELLED,
      actorId: params.actorId,
      subjectId: cancelledOffer && pending ? pending.id : params.lockedShift.id,
      payload,
      createdAt: params.now,
    });
  }

  /**
   * Cancels any PENDING swap on a locked shift and writes SWAP_CANCELLED in the same transaction.
   * Must be called strictly AFTER lockShiftForUpdate (and any assignee advisory lock).
   */
  private async cancelPendingSwapOnShiftInTx(
    tx: ShardTransactionClient,
    params: {
      teamId: string;
      lockedShift: ShiftRecord;
      cancelEventId: string;
      actorId: string;
      actorEmail: string;
      knownEmails: Map<string, string>;
      cause: SwapCancelCause;
      now: Date;
    },
  ): Promise<void> {
    const pendingRows = await tx.$queryRaw<
      Array<{ id: string; requesterId: string; targetUserId: string; version: number }>
    >`
      SELECT
        id,
        requester_id AS "requesterId",
        target_user_id AS "targetUserId",
        version
      FROM swap_requests
      WHERE shift_id = ${params.lockedShift.id}
        AND team_id = ${params.teamId}
        AND status = 'PENDING'
      FOR UPDATE
    `;
    const pending = pendingRows[0];
    if (!pending) {
      return;
    }

    const updated = await tx.swapRequest.updateMany({
      where: {
        id: pending.id,
        teamId: params.teamId,
        status: 'PENDING',
        version: pending.version,
      },
      data: {
        status: 'CANCELLED',
        version: { increment: 1 },
        resolvedAt: params.now,
        resolvedBy: params.actorId,
      },
    });
    if (updated.count !== 1) {
      return;
    }

    const cancelPayload: SwapCancelledPayload = {
      swapId: pending.id,
      shiftId: params.lockedShift.id,
      shiftTitle: params.lockedShift.title,
      shiftStartsAt: params.lockedShift.startsAt.toISOString(),
      shiftEndsAt: params.lockedShift.endsAt.toISOString(),
      requesterEmail: params.knownEmails.get(pending.requesterId) ?? 'unknown',
      targetEmail: params.knownEmails.get(pending.targetUserId) ?? 'unknown',
      actorEmail: params.actorEmail,
      cause: params.cause,
    };

    await this.insertActivityEvent(tx, {
      id: params.cancelEventId,
      teamId: params.teamId,
      type: ACTIVITY_EVENT_TYPES.SWAP_CANCELLED,
      actorId: params.actorId,
      subjectId: pending.id,
      payload: cancelPayload,
      createdAt: params.now,
    });
  }

  /**
   * Fetches one shift strictly scoped by TeamScope (teamId + shardIndex).
   */
  async findShiftById(scope: TeamScope, shiftId: string): Promise<ShiftRecord | null> {
    const shard: ShardPrismaClient = getShardClient(scope.shardIndex, 'write');
    const row = await shard.shift.findFirst({
      where: {
        id: shiftId,
        teamId: scope.teamId,
      },
    });
    return row ? toShiftRecord(row) : null;
  }

  /**
   * Checks whether assigneeUserId has any shift in teamId overlapping half-open [startsAt, endsAt).
   */
  async hasOverlappingAssigneeShift(
    tx: ShardTransactionClient,
    teamId: string,
    assigneeUserId: string,
    startsAt: Date,
    endsAt: Date,
    excludeShiftId?: string,
  ): Promise<boolean> {
    const lookbackFloor = new Date(startsAt.getTime() - SHIFT_OVERLAP_LOOKBACK_MS);
    const conflict = await tx.shift.findFirst({
      where: {
        teamId,
        assigneeUserId,
        startsAt: {
          gte: lookbackFloor,
          lt: endsAt,
        },
        endsAt: {
          gt: startsAt,
        },
        ...(excludeShiftId ? { id: { not: excludeShiftId } } : {}),
      },
      select: { id: true },
    });
    return conflict !== null;
  }

  /**
   * Creates a shift and matching SHIFT_CREATED activity event in a single shard transaction,
   * serializing assigned shifts per (teamId, assigneeUserId).
   */
  async createShiftWithActivity(params: CreateShiftRepoParams): Promise<CreateShiftRepoResult> {
    const shard: ShardPrismaClient = getShardClient(params.scope.shardIndex, 'write');

    return shard.$transaction(async (tx) => {
      if (params.assigneeUserId !== null) {
        await this.acquireAssigneeShiftLock(tx, params.scope.teamId, params.assigneeUserId);
        const clashes = await this.hasOverlappingAssigneeShift(
          tx,
          params.scope.teamId,
          params.assigneeUserId,
          params.startsAt,
          params.endsAt,
        );
        if (clashes) {
          return { kind: 'OVERLAP' };
        }
      }

      const created = await tx.shift.create({
        data: {
          id: params.shiftId,
          teamId: params.scope.teamId,
          title: params.title,
          startsAt: params.startsAt,
          endsAt: params.endsAt,
          assigneeUserId: params.assigneeUserId,
          note: params.note,
          createdBy: params.createdBy,
          createdAt: params.now,
          updatedAt: params.now,
        },
      });

      const payload: ShiftCreatedPayload = {
        actorEmail: params.actorEmail,
        assigneeEmail: params.assigneeEmail,
        title: created.title,
        startsAt: created.startsAt.toISOString(),
        endsAt: created.endsAt.toISOString(),
        assigneeUserId: created.assigneeUserId,
        ...(created.note !== null ? { note: created.note } : {}),
      };

      await this.insertActivityEvent(tx, {
        id: params.eventId,
        teamId: params.scope.teamId,
        type: ACTIVITY_EVENT_TYPES.SHIFT_CREATED,
        actorId: params.createdBy,
        subjectId: created.id,
        payload,
        createdAt: params.now,
      });

      return { kind: 'OK', shift: toShiftRecord(created) };
    }, SHARD_TRANSACTION_OPTIONS);
  }

  /**
   * Locks and updates a shift alongside a SHIFT_UPDATED activity event in one shard transaction.
   */
  async updateShiftWithActivity(params: UpdateShiftRepoParams): Promise<UpdateShiftRepoResult> {
    const shard: ShardPrismaClient = getShardClient(params.scope.shardIndex, 'write');

    return shard.$transaction(async (tx) => {
      const locked = await this.lockShiftForUpdate(tx, params.scope.teamId, params.shiftId);
      if (!locked) {
        return { kind: 'NOT_FOUND' };
      }
      if (hasShiftEnded(locked.endsAt, params.now)) {
        return { kind: 'SHIFT_ENDED' };
      }

      const nextTitle = params.patch.title !== undefined ? params.patch.title : locked.title;
      const nextStartsAt =
        params.patch.startsAt !== undefined ? params.patch.startsAt : locked.startsAt;
      const nextEndsAt = params.patch.endsAt !== undefined ? params.patch.endsAt : locked.endsAt;
      const nextAssigneeUserId =
        params.patch.assigneeUserId !== undefined
          ? params.patch.assigneeUserId
          : locked.assigneeUserId;
      const nextNote = params.patch.note !== undefined ? params.patch.note : locked.note;

      const durationMs = nextEndsAt.getTime() - nextStartsAt.getTime();
      if (durationMs <= 0) {
        return { kind: 'INVALID_TIME_RANGE', message: 'endsAt must be after startsAt' };
      }
      if (durationMs > SHIFT_OVERLAP_LOOKBACK_MS) {
        return { kind: 'INVALID_TIME_RANGE', message: 'Shift cannot exceed 24 hours' };
      }

      if (nextAssigneeUserId !== null) {
        await this.acquireAssigneeShiftLock(tx, params.scope.teamId, nextAssigneeUserId);
        const clashes = await this.hasOverlappingAssigneeShift(
          tx,
          params.scope.teamId,
          nextAssigneeUserId,
          nextStartsAt,
          nextEndsAt,
          params.shiftId,
        );
        if (clashes) {
          return { kind: 'OVERLAP' };
        }
      }

      const timeOrAssigneeChanged =
        locked.startsAt.getTime() !== nextStartsAt.getTime() ||
        locked.endsAt.getTime() !== nextEndsAt.getTime() ||
        locked.assigneeUserId !== nextAssigneeUserId;

      const updated = await tx.shift.update({
        where: {
          id: params.shiftId,
          teamId: params.scope.teamId,
        },
        data: {
          title: nextTitle,
          startsAt: nextStartsAt,
          endsAt: nextEndsAt,
          assigneeUserId: nextAssigneeUserId,
          ...(timeOrAssigneeChanged && locked.coverRequestedAt !== null ? { coverRequestedAt: null } : {}),
          note: nextNote,
          updatedAt: params.now,
        },
      });

      const oldEmail =
        locked.assigneeUserId !== null ? (params.knownEmails.get(locked.assigneeUserId) ?? null) : null;
      const newEmail =
        updated.assigneeUserId !== null
          ? (params.knownEmails.get(updated.assigneeUserId) ?? null)
          : null;

      const changes: ShiftUpdatedChanges = {};
      if (locked.title !== updated.title) {
        changes.title = { old: locked.title, new: updated.title };
      }
      if (locked.startsAt.getTime() !== updated.startsAt.getTime()) {
        changes.startsAt = {
          old: locked.startsAt.toISOString(),
          new: updated.startsAt.toISOString(),
        };
      }
      if (locked.endsAt.getTime() !== updated.endsAt.getTime()) {
        changes.endsAt = {
          old: locked.endsAt.toISOString(),
          new: updated.endsAt.toISOString(),
        };
      }
      if (locked.assigneeUserId !== updated.assigneeUserId) {
        changes.assigneeUserId = { old: locked.assigneeUserId, new: updated.assigneeUserId };
        changes.assigneeEmail = { old: oldEmail, new: newEmail };
      }
      if (locked.note !== updated.note) {
        changes.note = { old: locked.note, new: updated.note };
      }

      const payload: ShiftUpdatedPayload = {
        actorEmail: params.actorEmail,
        assigneeEmail: newEmail ?? oldEmail,
        changes,
      };

      await this.insertActivityEvent(tx, {
        id: params.eventId,
        teamId: params.scope.teamId,
        type: ACTIVITY_EVENT_TYPES.SHIFT_UPDATED,
        actorId: params.actorId,
        subjectId: updated.id,
        payload,
        createdAt: params.now,
      });

      if (timeOrAssigneeChanged) {
        await this.cancelPendingSwapOnShiftInTx(tx, {
          teamId: params.scope.teamId,
          lockedShift: locked,
          cancelEventId: params.cancelEventId,
          actorId: params.actorId,
          actorEmail: params.actorEmail,
          knownEmails: params.knownEmails,
          cause: 'SHIFT_CHANGED',
          now: params.now,
        });
        await this.cancelPendingCoverOnShiftInTx(tx, {
          teamId: params.scope.teamId,
          lockedShift: locked,
          cancelEventId: params.coverCancelEventId ?? `${params.cancelEventId}-cov`,
          actorId: params.actorId,
          actorEmail: params.actorEmail,
          knownEmails: params.knownEmails,
          cause: 'SHIFT_CHANGED',
          now: params.now,
        });
      }

      return { kind: 'OK', shift: toShiftRecord(updated) };
    }, SHARD_TRANSACTION_OPTIONS);
  }

  /**
   * Hard-deletes a shift, cancels any PENDING swap, and records activity events in one shard transaction.
   */
  async deleteShiftWithActivity(params: {
    scope: TeamScope;
    shiftId: string;
    eventId: string;
    cancelEventId: string;
    coverCancelEventId?: string;
    actorId: string;
    actorEmail: string;
    knownEmails: Map<string, string>;
    now: Date;
  }): Promise<DeleteShiftRepoResult> {
    const shard: ShardPrismaClient = getShardClient(params.scope.shardIndex, 'write');

    return shard.$transaction(async (tx) => {
      const locked = await this.lockShiftForUpdate(tx, params.scope.teamId, params.shiftId);
      if (!locked) {
        return { kind: 'NOT_FOUND' };
      }
      if (hasShiftEnded(locked.endsAt, params.now)) {
        return { kind: 'SHIFT_ENDED' };
      }

      await this.cancelPendingSwapOnShiftInTx(tx, {
        teamId: params.scope.teamId,
        lockedShift: locked,
        cancelEventId: params.cancelEventId,
        actorId: params.actorId,
        actorEmail: params.actorEmail,
        knownEmails: params.knownEmails,
        cause: 'SHIFT_DELETED',
        now: params.now,
      });

      await this.cancelPendingCoverOnShiftInTx(tx, {
        teamId: params.scope.teamId,
        lockedShift: locked,
        cancelEventId: params.coverCancelEventId ?? `${params.cancelEventId}-cov`,
        actorId: params.actorId,
        actorEmail: params.actorEmail,
        knownEmails: params.knownEmails,
        cause: 'SHIFT_DELETED',
        now: params.now,
      });

      await tx.shift.delete({
        where: {
          id: params.shiftId,
          teamId: params.scope.teamId,
        },
      });

      const assigneeEmail =
        locked.assigneeUserId !== null
          ? (params.knownEmails.get(locked.assigneeUserId) ?? null)
          : null;

      const payload: ShiftDeletedPayload = {
        actorEmail: params.actorEmail,
        assigneeEmail,
        title: locked.title,
        startsAt: locked.startsAt.toISOString(),
        endsAt: locked.endsAt.toISOString(),
        assigneeUserId: locked.assigneeUserId,
      };

      await this.insertActivityEvent(tx, {
        id: params.eventId,
        teamId: params.scope.teamId,
        type: ACTIVITY_EVENT_TYPES.SHIFT_DELETED,
        actorId: params.actorId,
        subjectId: locked.id,
        payload,
        createdAt: params.now,
      });

      return { kind: 'OK', id: locked.id };
    }, SHARD_TRANSACTION_OPTIONS);
  }
}
