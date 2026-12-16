import type { Role } from '../../generated/global/index.js';
import type {
  CoverOffer,
  CoverOfferStatus,
  Prisma as ShardPrisma,
  PrismaClient as ShardPrismaClient,
} from '../../generated/shard/index.js';
import { getShardClient } from '../../lib/db.js';
import type { TeamScope } from '../../lib/shard-routing.js';
import {
  ACTIVITY_EVENT_TYPES,
  type CoverActivityPayload,
  type CoverCancelledPayload,
} from '../activity/activity.types.js';
import {
  SHARD_TRANSACTION_OPTIONS,
  ShiftsRepository,
  type ShardTransactionClient,
  type ShiftRecord,
} from '../shifts/shifts.repository.js';
import { COVER_CUTOFF_MS, MAX_COVER_OFFERS_LIST_LIMIT } from './cover.constants.js';

export interface CoverOfferRecord {
  id: string;
  teamId: string;
  shiftId: string;
  offererUserId: string;
  status: CoverOfferStatus;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  decidedAt: Date | null;
  decidedByUserId: string | null;
}

export interface CoverShiftSummaryRecord {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  assigneeUserId: string | null;
  coverRequestedAt: Date | null;
}

export interface CoverOfferWithShiftRecord {
  offer: CoverOfferRecord;
  shift: CoverShiftSummaryRecord | null;
}

export type RequestCoverRepoResult =
  | { kind: 'SHIFT_NOT_FOUND' }
  | { kind: 'NOT_ASSIGNEE' }
  | { kind: 'ALREADY_STARTED' }
  | { kind: 'CUTOFF_PASSED' }
  | { kind: 'COVER_ALREADY_REQUESTED' }
  | { kind: 'SHIFT_HAS_PENDING_SWAP' }
  | { kind: 'OK'; shift: ShiftRecord };

export type CancelCoverRequestRepoResult =
  | { kind: 'SHIFT_NOT_FOUND' }
  | { kind: 'NOT_ASSIGNEE' }
  | { kind: 'ALREADY_STARTED' }
  | { kind: 'NOT_ACTIVE' }
  | { kind: 'OK'; shift: ShiftRecord };

export type CreateCoverOfferRepoResult =
  | { kind: 'SHIFT_NOT_FOUND' }
  | { kind: 'ALREADY_STARTED' }
  | { kind: 'OWN_SHIFT' }
  | { kind: 'SHIFT_NOT_OPEN' }
  | { kind: 'SHIFT_HAS_PENDING_SWAP' }
  | { kind: 'COVER_OFFER_PENDING' }
  | { kind: 'OVERLAP' }
  | { kind: 'OK'; offer: CoverOfferRecord; shift: ShiftRecord };

export type WithdrawCoverOfferRepoResult =
  | { kind: 'NOT_FOUND' }
  | { kind: 'NOT_OFFERER' }
  | { kind: 'ALREADY_RESOLVED' }
  | { kind: 'ALREADY_STARTED' }
  | { kind: 'OK'; offer: CoverOfferRecord; shift: ShiftRecord };

export type ApproveCoverOfferRepoResult =
  | { kind: 'NOT_FOUND' }
  | { kind: 'ALREADY_RESOLVED' }
  | { kind: 'ALREADY_STARTED' }
  | { kind: 'OFFERER_NOT_MEMBER' }
  | { kind: 'SHIFT_NOT_OPEN' }
  | { kind: 'OVERLAP' }
  | { kind: 'OK'; offer: CoverOfferRecord; shift: ShiftRecord };

export type DeclineCoverOfferRepoResult =
  | { kind: 'NOT_FOUND' }
  | { kind: 'ALREADY_RESOLVED' }
  | { kind: 'ALREADY_STARTED' }
  | { kind: 'OK'; offer: CoverOfferRecord; shift: ShiftRecord };

function toOfferRecord(row: CoverOffer): CoverOfferRecord {
  return {
    id: row.id,
    teamId: row.teamId,
    shiftId: row.shiftId,
    offererUserId: row.offererUserId,
    status: row.status,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    decidedAt: row.decidedAt,
    decidedByUserId: row.decidedByUserId,
  };
}

function isPendingCoverOfferUniqueViolation(err: unknown): boolean {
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
      return target.includes('cover_offers_shift_id_pending_key') || target.includes('shift_id');
    }
    return true;
  }
  return code === '23505';
}

export class CoverRepository {
  constructor(private readonly shiftsRepo: ShiftsRepository = new ShiftsRepository()) {}

  async lockOfferForUpdate(
    tx: ShardTransactionClient,
    teamId: string,
    offerId: string,
  ): Promise<CoverOfferRecord | null> {
    const rows = await tx.$queryRaw<Array<CoverOffer>>`
      SELECT
        id,
        team_id AS "teamId",
        shift_id AS "shiftId",
        offerer_user_id AS "offererUserId",
        status,
        version,
        created_at AS "createdAt",
        updated_at AS "updatedAt",
        decided_at AS "decidedAt",
        decided_by_user_id AS "decidedByUserId"
      FROM cover_offers
      WHERE id = ${offerId} AND team_id = ${teamId}
      FOR UPDATE
    `;
    return rows[0] ? toOfferRecord(rows[0]) : null;
  }

  async findOfferById(scope: TeamScope, offerId: string): Promise<CoverOfferRecord | null> {
    const shard: ShardPrismaClient = getShardClient(scope.shardIndex, 'write');
    const row = await shard.coverOffer.findFirst({
      where: {
        id: offerId,
        teamId: scope.teamId,
      },
    });
    return row ? toOfferRecord(row) : null;
  }

  async listCoverOffers(
    scope: TeamScope,
    params: {
      viewerUserId: string;
      viewerRole: Role;
      status?: CoverOfferStatus;
    },
  ): Promise<CoverOfferWithShiftRecord[]> {
    const shard: ShardPrismaClient = getShardClient(scope.shardIndex, 'write');

    const where: ShardPrisma.CoverOfferWhereInput = {
      teamId: scope.teamId,
      ...(params.status ? { status: params.status } : {}),
      ...(params.viewerRole === 'STAFF' ? { offererUserId: params.viewerUserId } : {}),
    };

    const offers = await shard.coverOffer.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: MAX_COVER_OFFERS_LIST_LIMIT,
    });

    if (offers.length === 0) {
      return [];
    }

    const shiftIds = Array.from(new Set(offers.map((o) => o.shiftId)));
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
        coverRequestedAt: true,
      },
    });

    const shiftMap = new Map<string, CoverShiftSummaryRecord>();
    for (const s of shifts) {
      shiftMap.set(s.id, s);
    }

    return offers.map((offer) => ({
      offer: toOfferRecord(offer),
      shift: shiftMap.get(offer.shiftId) ?? null,
    }));
  }

  async requestCoverWithActivity(params: {
    scope: TeamScope;
    shiftId: string;
    actorId: string;
    actorEmail: string;
    eventId: string;
    now: Date;
  }): Promise<RequestCoverRepoResult> {
    const shard: ShardPrismaClient = getShardClient(params.scope.shardIndex, 'write');

    return shard.$transaction(async (tx) => {
      // (1) Shift row lock
      const lockedShift = await this.shiftsRepo.lockShiftForUpdate(
        tx,
        params.scope.teamId,
        params.shiftId,
      );
      if (!lockedShift) {
        return { kind: 'SHIFT_NOT_FOUND' };
      }
      if (lockedShift.assigneeUserId === null || lockedShift.assigneeUserId !== params.actorId) {
        return { kind: 'NOT_ASSIGNEE' };
      }
      if (lockedShift.startsAt.getTime() <= params.now.getTime()) {
        return { kind: 'ALREADY_STARTED' };
      }
      if (lockedShift.startsAt.getTime() - params.now.getTime() < COVER_CUTOFF_MS) {
        return { kind: 'CUTOFF_PASSED' };
      }
      if (lockedShift.coverRequestedAt !== null) {
        return { kind: 'COVER_ALREADY_REQUESTED' };
      }

      // (3) Check mutual exclusion with PENDING swaps
      const pendingSwaps = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM swap_requests
        WHERE shift_id = ${lockedShift.id}
          AND team_id = ${params.scope.teamId}
          AND status = 'PENDING'
        FOR UPDATE
      `;
      if (pendingSwaps[0]) {
        return { kind: 'SHIFT_HAS_PENDING_SWAP' };
      }

      const updatedShift = await tx.shift.update({
        where: {
          id: lockedShift.id,
          teamId: params.scope.teamId,
        },
        data: {
          coverRequestedAt: params.now,
          updatedAt: params.now,
        },
      });

      const payload: CoverActivityPayload = {
        shiftId: updatedShift.id,
        shiftTitle: updatedShift.title,
        shiftStartsAt: updatedShift.startsAt.toISOString(),
        shiftEndsAt: updatedShift.endsAt.toISOString(),
        ownerEmail: params.actorEmail,
        offererEmail: null,
        actorEmail: params.actorEmail,
      };

      await this.shiftsRepo.insertActivityEvent(tx, {
        id: params.eventId,
        teamId: params.scope.teamId,
        type: ACTIVITY_EVENT_TYPES.COVER_REQUESTED,
        actorId: params.actorId,
        subjectId: updatedShift.id,
        payload,
        createdAt: params.now,
      });

      return {
        kind: 'OK',
        shift: {
          ...lockedShift,
          coverRequestedAt: updatedShift.coverRequestedAt,
          updatedAt: updatedShift.updatedAt,
        },
      };
    }, SHARD_TRANSACTION_OPTIONS);
  }

  async cancelCoverRequestWithActivity(params: {
    scope: TeamScope;
    shiftId: string;
    actorId: string;
    actorEmail: string;
    knownEmails: Map<string, string>;
    eventId: string;
    now: Date;
  }): Promise<CancelCoverRequestRepoResult> {
    const shard: ShardPrismaClient = getShardClient(params.scope.shardIndex, 'write');

    return shard.$transaction(async (tx) => {
      // (1) Shift row lock
      const lockedShift = await this.shiftsRepo.lockShiftForUpdate(
        tx,
        params.scope.teamId,
        params.shiftId,
      );
      if (!lockedShift) {
        return { kind: 'SHIFT_NOT_FOUND' };
      }
      if (lockedShift.assigneeUserId === null || lockedShift.assigneeUserId !== params.actorId) {
        return { kind: 'NOT_ASSIGNEE' };
      }
      if (lockedShift.startsAt.getTime() <= params.now.getTime()) {
        return { kind: 'ALREADY_STARTED' };
      }
      if (lockedShift.coverRequestedAt === null) {
        return { kind: 'NOT_ACTIVE' };
      }

      // (3) Lock and cancel any PENDING offer held on this cover request
      const pendingOffers = await tx.$queryRaw<
        Array<{ id: string; offererUserId: string; version: number }>
      >`
        SELECT
          id,
          offerer_user_id AS "offererUserId",
          version
        FROM cover_offers
        WHERE shift_id = ${lockedShift.id}
          AND team_id = ${params.scope.teamId}
          AND status = 'PENDING'
        FOR UPDATE
      `;
      const pendingOffer = pendingOffers[0];
      let cancelledOffer = false;

      if (pendingOffer) {
        const updatedOffer = await tx.coverOffer.updateMany({
          where: {
            id: pendingOffer.id,
            teamId: params.scope.teamId,
            status: 'PENDING',
            version: pendingOffer.version,
          },
          data: {
            status: 'CANCELLED',
            version: { increment: 1 },
            decidedAt: params.now,
            decidedByUserId: params.actorId,
          },
        });
        cancelledOffer = updatedOffer.count === 1;
      }

      const updatedShift = await tx.shift.update({
        where: {
          id: lockedShift.id,
          teamId: params.scope.teamId,
        },
        data: {
          coverRequestedAt: null,
          updatedAt: params.now,
        },
      });

      const payload: CoverCancelledPayload = {
        ...(cancelledOffer && pendingOffer ? { offerId: pendingOffer.id } : {}),
        shiftId: updatedShift.id,
        shiftTitle: updatedShift.title,
        shiftStartsAt: updatedShift.startsAt.toISOString(),
        shiftEndsAt: updatedShift.endsAt.toISOString(),
        ownerEmail: params.actorEmail,
        offererEmail:
          cancelledOffer && pendingOffer
            ? (params.knownEmails.get(pendingOffer.offererUserId) ?? 'unknown')
            : null,
        actorEmail: params.actorEmail,
        cause: 'REQUESTER',
      };

      await this.shiftsRepo.insertActivityEvent(tx, {
        id: params.eventId,
        teamId: params.scope.teamId,
        type: ACTIVITY_EVENT_TYPES.COVER_CANCELLED,
        actorId: params.actorId,
        subjectId: cancelledOffer && pendingOffer ? pendingOffer.id : updatedShift.id,
        payload,
        createdAt: params.now,
      });

      return {
        kind: 'OK',
        shift: {
          ...lockedShift,
          coverRequestedAt: null,
          updatedAt: updatedShift.updatedAt,
        },
      };
    }, SHARD_TRANSACTION_OPTIONS);
  }

  async createCoverOfferWithActivity(params: {
    scope: TeamScope;
    offerId: string;
    eventId: string;
    shiftId: string;
    offererUserId: string;
    offererEmail: string;
    ownerEmail: string | null;
    now: Date;
  }): Promise<CreateCoverOfferRepoResult> {
    const shard: ShardPrismaClient = getShardClient(params.scope.shardIndex, 'write');

    try {
      return await shard.$transaction(async (tx) => {
        // (1) Shift row lock
        const lockedShift = await this.shiftsRepo.lockShiftForUpdate(
          tx,
          params.scope.teamId,
          params.shiftId,
        );
        if (!lockedShift) {
          return { kind: 'SHIFT_NOT_FOUND' };
        }
        if (lockedShift.startsAt.getTime() <= params.now.getTime()) {
          return { kind: 'ALREADY_STARTED' };
        }
        if (lockedShift.assigneeUserId !== null && lockedShift.assigneeUserId === params.offererUserId) {
          return { kind: 'OWN_SHIFT' };
        }
        const isOpen = lockedShift.assigneeUserId === null || lockedShift.coverRequestedAt !== null;
        if (!isOpen) {
          return { kind: 'SHIFT_NOT_OPEN' };
        }

        // (2) Offerer advisory lock before overlap check
        await this.shiftsRepo.acquireAssigneeShiftLock(tx, params.scope.teamId, params.offererUserId);

        // (3a) Mutual exclusion with PENDING swaps
        const pendingSwaps = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id
          FROM swap_requests
          WHERE shift_id = ${lockedShift.id}
            AND team_id = ${params.scope.teamId}
            AND status = 'PENDING'
          FOR UPDATE
        `;
        if (pendingSwaps[0]) {
          return { kind: 'SHIFT_HAS_PENDING_SWAP' };
        }

        // (3b) Lock any existing PENDING offer (unique partial index also guards concurrent races)
        const pendingOffers = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id
          FROM cover_offers
          WHERE shift_id = ${lockedShift.id}
            AND team_id = ${params.scope.teamId}
            AND status = 'PENDING'
          FOR UPDATE
        `;
        if (pendingOffers[0]) {
          return { kind: 'COVER_OFFER_PENDING' };
        }

        const clashes = await this.shiftsRepo.hasOverlappingAssigneeShift(
          tx,
          params.scope.teamId,
          params.offererUserId,
          lockedShift.startsAt,
          lockedShift.endsAt,
          lockedShift.id,
        );
        if (clashes) {
          return { kind: 'OVERLAP' };
        }

        const created = await tx.coverOffer.create({
          data: {
            id: params.offerId,
            teamId: params.scope.teamId,
            shiftId: lockedShift.id,
            offererUserId: params.offererUserId,
            status: 'PENDING',
            version: 1,
            createdAt: params.now,
            updatedAt: params.now,
          },
        });

        const payload: CoverActivityPayload = {
          offerId: created.id,
          shiftId: lockedShift.id,
          shiftTitle: lockedShift.title,
          shiftStartsAt: lockedShift.startsAt.toISOString(),
          shiftEndsAt: lockedShift.endsAt.toISOString(),
          ownerEmail: params.ownerEmail,
          offererEmail: params.offererEmail,
          actorEmail: params.offererEmail,
        };

        await this.shiftsRepo.insertActivityEvent(tx, {
          id: params.eventId,
          teamId: params.scope.teamId,
          type: ACTIVITY_EVENT_TYPES.COVER_OFFERED,
          actorId: params.offererUserId,
          subjectId: created.id,
          payload,
          createdAt: params.now,
        });

        return {
          kind: 'OK',
          offer: toOfferRecord(created),
          shift: lockedShift,
        };
      }, SHARD_TRANSACTION_OPTIONS);
    } catch (err: unknown) {
      if (isPendingCoverOfferUniqueViolation(err)) {
        return { kind: 'COVER_OFFER_PENDING' };
      }
      throw err;
    }
  }

  async withdrawCoverOfferWithActivity(params: {
    scope: TeamScope;
    offerId: string;
    shiftId: string;
    actorId: string;
    actorEmail: string;
    ownerEmail: string | null;
    eventId: string;
    now: Date;
  }): Promise<WithdrawCoverOfferRepoResult> {
    const shard: ShardPrismaClient = getShardClient(params.scope.shardIndex, 'write');

    return shard.$transaction(async (tx) => {
      // (1) Shift row lock
      const lockedShift = await this.shiftsRepo.lockShiftForUpdate(
        tx,
        params.scope.teamId,
        params.shiftId,
      );

      // (3) Cover offer row lock
      const lockedOffer = await this.lockOfferForUpdate(tx, params.scope.teamId, params.offerId);
      if (!lockedOffer) {
        return { kind: 'NOT_FOUND' };
      }
      if (lockedOffer.offererUserId !== params.actorId) {
        return { kind: 'NOT_OFFERER' };
      }
      if (lockedOffer.status !== 'PENDING') {
        return { kind: 'ALREADY_RESOLVED' };
      }
      if (!lockedShift) {
        return { kind: 'NOT_FOUND' };
      }
      if (lockedShift.startsAt.getTime() <= params.now.getTime()) {
        return { kind: 'ALREADY_STARTED' };
      }

      const updated = await tx.coverOffer.updateMany({
        where: {
          id: lockedOffer.id,
          teamId: params.scope.teamId,
          status: 'PENDING',
          version: lockedOffer.version,
        },
        data: {
          status: 'CANCELLED',
          version: { increment: 1 },
          decidedAt: params.now,
          decidedByUserId: params.actorId,
        },
      });
      if (updated.count !== 1) {
        return { kind: 'ALREADY_RESOLVED' };
      }

      const nextOffer: CoverOfferRecord = {
        ...lockedOffer,
        status: 'CANCELLED',
        version: lockedOffer.version + 1,
        updatedAt: params.now,
        decidedAt: params.now,
        decidedByUserId: params.actorId,
      };

      const payload: CoverCancelledPayload = {
        offerId: nextOffer.id,
        shiftId: lockedShift.id,
        shiftTitle: lockedShift.title,
        shiftStartsAt: lockedShift.startsAt.toISOString(),
        shiftEndsAt: lockedShift.endsAt.toISOString(),
        ownerEmail: params.ownerEmail,
        offererEmail: params.actorEmail,
        actorEmail: params.actorEmail,
        cause: 'OFFERER',
      };

      await this.shiftsRepo.insertActivityEvent(tx, {
        id: params.eventId,
        teamId: params.scope.teamId,
        type: ACTIVITY_EVENT_TYPES.COVER_CANCELLED,
        actorId: params.actorId,
        subjectId: nextOffer.id,
        payload,
        createdAt: params.now,
      });

      return { kind: 'OK', offer: nextOffer, shift: lockedShift };
    }, SHARD_TRANSACTION_OPTIONS);
  }

  async approveCoverOfferWithActivity(params: {
    scope: TeamScope;
    offerId: string;
    shiftId: string;
    offererUserId: string;
    actorId: string;
    actorEmail: string;
    offererEmail: string;
    ownerEmail: string | null;
    knownMemberIds: Set<string>;
    eventId: string;
    now: Date;
  }): Promise<ApproveCoverOfferRepoResult> {
    const shard: ShardPrismaClient = getShardClient(params.scope.shardIndex, 'write');

    return shard.$transaction(async (tx) => {
      // (1) Shift row lock first
      const lockedShift = await this.shiftsRepo.lockShiftForUpdate(
        tx,
        params.scope.teamId,
        params.shiftId,
      );
      if (!lockedShift) {
        const orphan = await this.lockOfferForUpdate(tx, params.scope.teamId, params.offerId);
        if (!orphan) {
          return { kind: 'NOT_FOUND' };
        }
        return orphan.status !== 'PENDING'
          ? { kind: 'ALREADY_RESOLVED' }
          : { kind: 'NOT_FOUND' };
      }

      // (2) Offerer advisory lock
      await this.shiftsRepo.acquireAssigneeShiftLock(tx, params.scope.teamId, params.offererUserId);

      // (3) Offer row lock + conditional PENDING/version update
      const lockedOffer = await this.lockOfferForUpdate(tx, params.scope.teamId, params.offerId);
      if (!lockedOffer) {
        return { kind: 'NOT_FOUND' };
      }
      if (lockedOffer.status !== 'PENDING') {
        return { kind: 'ALREADY_RESOLVED' };
      }
      if (lockedShift.startsAt.getTime() <= params.now.getTime()) {
        return { kind: 'ALREADY_STARTED' };
      }
      if (!params.knownMemberIds.has(lockedOffer.offererUserId)) {
        return { kind: 'OFFERER_NOT_MEMBER' };
      }
      const isOpen = lockedShift.assigneeUserId === null || lockedShift.coverRequestedAt !== null;
      if (!isOpen || lockedShift.assigneeUserId === lockedOffer.offererUserId) {
        return { kind: 'SHIFT_NOT_OPEN' };
      }

      const clashes = await this.shiftsRepo.hasOverlappingAssigneeShift(
        tx,
        params.scope.teamId,
        lockedOffer.offererUserId,
        lockedShift.startsAt,
        lockedShift.endsAt,
        lockedShift.id,
      );
      if (clashes) {
        return { kind: 'OVERLAP' };
      }

      const updated = await tx.coverOffer.updateMany({
        where: {
          id: lockedOffer.id,
          teamId: params.scope.teamId,
          status: 'PENDING',
          version: lockedOffer.version,
        },
        data: {
          status: 'APPROVED',
          version: { increment: 1 },
          decidedAt: params.now,
          decidedByUserId: params.actorId,
        },
      });
      if (updated.count !== 1) {
        return { kind: 'ALREADY_RESOLVED' };
      }

      const updatedShift = await tx.shift.update({
        where: {
          id: lockedShift.id,
          teamId: params.scope.teamId,
        },
        data: {
          assigneeUserId: lockedOffer.offererUserId,
          coverRequestedAt: null,
          updatedAt: params.now,
        },
      });

      const nextOffer: CoverOfferRecord = {
        ...lockedOffer,
        status: 'APPROVED',
        version: lockedOffer.version + 1,
        updatedAt: params.now,
        decidedAt: params.now,
        decidedByUserId: params.actorId,
      };

      const payload: CoverActivityPayload = {
        offerId: nextOffer.id,
        shiftId: updatedShift.id,
        shiftTitle: updatedShift.title,
        shiftStartsAt: updatedShift.startsAt.toISOString(),
        shiftEndsAt: updatedShift.endsAt.toISOString(),
        ownerEmail: params.ownerEmail,
        offererEmail: params.offererEmail,
        actorEmail: params.actorEmail,
      };

      await this.shiftsRepo.insertActivityEvent(tx, {
        id: params.eventId,
        teamId: params.scope.teamId,
        type: ACTIVITY_EVENT_TYPES.COVER_APPROVED,
        actorId: params.actorId,
        subjectId: nextOffer.id,
        payload,
        createdAt: params.now,
      });

      return {
        kind: 'OK',
        offer: nextOffer,
        shift: {
          ...lockedShift,
          assigneeUserId: updatedShift.assigneeUserId,
          coverRequestedAt: null,
          updatedAt: updatedShift.updatedAt,
        },
      };
    }, SHARD_TRANSACTION_OPTIONS);
  }

  async declineCoverOfferWithActivity(params: {
    scope: TeamScope;
    offerId: string;
    shiftId: string;
    actorId: string;
    actorEmail: string;
    offererEmail: string;
    ownerEmail: string | null;
    eventId: string;
    now: Date;
  }): Promise<DeclineCoverOfferRepoResult> {
    const shard: ShardPrismaClient = getShardClient(params.scope.shardIndex, 'write');

    return shard.$transaction(async (tx) => {
      // (1) Shift row lock
      const lockedShift = await this.shiftsRepo.lockShiftForUpdate(
        tx,
        params.scope.teamId,
        params.shiftId,
      );

      // (3) Cover offer row lock
      const lockedOffer = await this.lockOfferForUpdate(tx, params.scope.teamId, params.offerId);
      if (!lockedOffer) {
        return { kind: 'NOT_FOUND' };
      }
      if (lockedOffer.status !== 'PENDING') {
        return { kind: 'ALREADY_RESOLVED' };
      }
      if (!lockedShift) {
        return { kind: 'NOT_FOUND' };
      }
      if (lockedShift.startsAt.getTime() <= params.now.getTime()) {
        return { kind: 'ALREADY_STARTED' };
      }

      const updated = await tx.coverOffer.updateMany({
        where: {
          id: lockedOffer.id,
          teamId: params.scope.teamId,
          status: 'PENDING',
          version: lockedOffer.version,
        },
        data: {
          status: 'DECLINED',
          version: { increment: 1 },
          decidedAt: params.now,
          decidedByUserId: params.actorId,
        },
      });
      if (updated.count !== 1) {
        return { kind: 'ALREADY_RESOLVED' };
      }

      const nextOffer: CoverOfferRecord = {
        ...lockedOffer,
        status: 'DECLINED',
        version: lockedOffer.version + 1,
        updatedAt: params.now,
        decidedAt: params.now,
        decidedByUserId: params.actorId,
      };

      const payload: CoverActivityPayload = {
        offerId: nextOffer.id,
        shiftId: lockedShift.id,
        shiftTitle: lockedShift.title,
        shiftStartsAt: lockedShift.startsAt.toISOString(),
        shiftEndsAt: lockedShift.endsAt.toISOString(),
        ownerEmail: params.ownerEmail,
        offererEmail: params.offererEmail,
        actorEmail: params.actorEmail,
      };

      await this.shiftsRepo.insertActivityEvent(tx, {
        id: params.eventId,
        teamId: params.scope.teamId,
        type: ACTIVITY_EVENT_TYPES.COVER_DECLINED,
        actorId: params.actorId,
        subjectId: nextOffer.id,
        payload,
        createdAt: params.now,
      });

      return { kind: 'OK', offer: nextOffer, shift: lockedShift };
    }, SHARD_TRANSACTION_OPTIONS);
  }
}
