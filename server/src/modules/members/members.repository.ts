import { getGlobal, getShardClient } from '../../lib/db.js';
import type { TeamScope } from '../../lib/shard-routing.js';
import type { PrismaClient as GlobalPrismaClient, Role } from '../../generated/global/index.js';
import type { PrismaClient as ShardPrismaClient, Shift } from '../../generated/shard/index.js';
import {
  ACTIVITY_EVENT_TYPES,
  type CoverCancelledPayload,
  type ShiftUpdatedPayload,
  type SwapCancelledPayload,
} from '../activity/activity.types.js';
import { SHARD_TRANSACTION_OPTIONS, ShiftsRepository } from '../shifts/shifts.repository.js';

export type AssignableMemberRole = Extract<Role, 'MANAGER' | 'STAFF'>;

export interface MemberRecord {
  id: string;
  teamId: string;
  userId: string;
  role: Role;
  createdAt: Date;
}

export type UpdateMemberRoleResult =
  | { kind: 'NOT_FOUND' }
  | { kind: 'OWNER_PROTECTED' }
  | { kind: 'OK'; membership: MemberRecord; changed: boolean };

export interface RemovedMemberTeamInfo {
  id: string;
  ownerId: string;
  shardIndex: number;
}

export type RemoveMemberResult =
  | { kind: 'NOT_FOUND'; team?: RemovedMemberTeamInfo }
  | { kind: 'OWNER_PROTECTED' }
  | { kind: 'OK'; id: string; userId: string; ownerId: string; shardIndex: number };

export interface ShardCleanupResult {
  unassignedShiftCount: number;
  cancelledSwapCount: number;
}

const MEMBERSHIP_SELECT = {
  id: true,
  teamId: true,
  userId: true,
  role: true,
  createdAt: true,
} as const;

export class MembersRepository {
  constructor(
    private readonly db: GlobalPrismaClient = getGlobal('write'),
    private readonly shiftsRepo: ShiftsRepository = new ShiftsRepository(db),
  ) {}

  /**
   * Locks the target membership row in the primary global database, verifies Owner protections,
   * and updates the role to MANAGER or STAFF atomically (no-op if unchanged).
   */
  async updateMemberRole(params: {
    teamId: string;
    userId: string;
    role: AssignableMemberRole;
  }): Promise<UpdateMemberRoleResult> {
    return this.db.$transaction(async (tx) => {
      // Lock the target membership row first so concurrent role changes/removals serialize cleanly.
      const lockedMemberships = await tx.$queryRaw<Array<MemberRecord>>`
        SELECT
          id,
          team_id AS "teamId",
          user_id AS "userId",
          role,
          created_at AS "createdAt"
        FROM memberships
        WHERE team_id = ${params.teamId} AND user_id = ${params.userId}
        FOR UPDATE
      `;
      const targetMembership = lockedMemberships[0];
      if (!targetMembership) {
        return { kind: 'NOT_FOUND' };
      }

      const team = await tx.team.findUnique({
        where: { id: params.teamId },
        select: { id: true, ownerId: true },
      });
      if (!team) {
        return { kind: 'NOT_FOUND' };
      }

      // Re-check Owner protections after acquiring the lock so the team always keeps its Owner.
      if (targetMembership.role === 'OWNER' || team.ownerId === params.userId) {
        return { kind: 'OWNER_PROTECTED' };
      }

      if ((params.role as Role) === 'OWNER') {
        return { kind: 'OWNER_PROTECTED' };
      }

      if (targetMembership.role === params.role) {
        return {
          kind: 'OK',
          membership: targetMembership,
          changed: false,
        };
      }

      const updatedMembership = await tx.membership.update({
        where: {
          teamId_userId: {
            teamId: params.teamId,
            userId: params.userId,
          },
        },
        data: { role: params.role },
        select: MEMBERSHIP_SELECT,
      });

      return {
        kind: 'OK',
        membership: updatedMembership,
        changed: true,
      };
    });
  }

  /**
   * Locks the target membership row in the primary global database, verifies Owner protections,
   * and deletes only that team's membership row (leaving user, sessions, and other teams intact).
   */
  async removeMember(teamId: string, userId: string): Promise<RemoveMemberResult> {
    return this.db.$transaction(async (tx) => {
      // Lock the target membership row so concurrent remove / role-change / Owner-protection checks serialize.
      const lockedMemberships = await tx.$queryRaw<Array<MemberRecord>>`
        SELECT
          id,
          team_id AS "teamId",
          user_id AS "userId",
          role,
          created_at AS "createdAt"
        FROM memberships
        WHERE team_id = ${teamId} AND user_id = ${userId}
        FOR UPDATE
      `;
      const targetMembership = lockedMemberships[0];

      const team = await tx.team.findUnique({
        where: { id: teamId },
        select: { id: true, ownerId: true, shardIndex: true },
      });
      if (!team) {
        return { kind: 'NOT_FOUND' };
      }

      if (!targetMembership) {
        return {
          kind: 'NOT_FOUND',
          team: {
            id: team.id,
            ownerId: team.ownerId,
            shardIndex: team.shardIndex,
          },
        };
      }

      // Re-check Owner protections after locking so the Owner can never be removed.
      if (targetMembership.role === 'OWNER' || team.ownerId === userId) {
        return { kind: 'OWNER_PROTECTED' };
      }

      await tx.membership.delete({
        where: {
          teamId_userId: {
            teamId,
            userId,
          },
        },
      });

      return {
        kind: 'OK',
        id: targetMembership.id,
        userId: targetMembership.userId,
        ownerId: team.ownerId,
        shardIndex: team.shardIndex,
      };
    });
  }

  /**
   * Loads lowercased emails from the primary global database for a set of user ids.
   * Used before shard cleanup transactions so activity event snapshots capture emails cleanly.
   */
  async findUserEmailsByIds(userIds: readonly string[]): Promise<Map<string, string>> {
    const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
    if (uniqueIds.length === 0) {
      return new Map();
    }
    const users = await this.db.user.findMany({
      where: { id: { in: uniqueIds } },
      select: { id: true, email: true },
    });
    const map = new Map<string, string>();
    for (const u of users) {
      map.set(u.id, u.email.toLowerCase());
    }
    return map;
  }

  /**
   * Loads user ids referenced on PENDING swaps involving removedUserId so email snapshots
   * can be resolved from the global DB before opening the shard transaction.
   */
  async findPendingSwapParticipantIds(
    scope: TeamScope,
    removedUserId: string,
  ): Promise<string[]> {
    const shard: ShardPrismaClient = getShardClient(scope.shardIndex, 'write');
    const swaps = await shard.swapRequest.findMany({
      where: {
        teamId: scope.teamId,
        status: 'PENDING',
        OR: [{ requesterId: removedUserId }, { targetUserId: removedUserId }],
      },
      select: {
        requesterId: true,
        targetUserId: true,
      },
    });
    const heldShiftRows = await shard.shift.findMany({
      where: {
        teamId: scope.teamId,
        assigneeUserId: removedUserId,
      },
      select: { id: true },
    });
    const heldShiftIds = heldShiftRows.map((s) => s.id);
    const pendingOffers = await shard.coverOffer.findMany({
      where: {
        teamId: scope.teamId,
        status: 'PENDING',
        OR: [
          { offererUserId: removedUserId },
          ...(heldShiftIds.length > 0 ? [{ shiftId: { in: heldShiftIds } }] : []),
        ],
      },
      select: {
        offererUserId: true,
      },
    });
    const ids = new Set<string>();
    for (const s of swaps) {
      ids.add(s.requesterId);
      ids.add(s.targetUserId);
    }
    for (const offer of pendingOffers) {
      ids.add(offer.offererUserId);
    }
    return Array.from(ids);
  }

  /**
   * Atomically unassigns future shifts and cancels PENDING swaps and cover offers/marks tied to removedUserId
   * in the team's shard while recording activity events.
   * Safe and idempotent to run repeatedly: unchanged rows write no events.
   *
   * Lock order (Decision 0048 & database-and-sharding.md section 4):
   *   (1) shifts rows FOR UPDATE (ORDER BY id ASC)
   *   (2) assignee advisory lock acquireAssigneeShiftLock(teamId, removedUserId)
   *   (3) swap_requests and cover_offers rows FOR UPDATE (ORDER BY id ASC) + conditional PENDING/version update
   */
  async cleanupRemovedMemberOnShard(params: {
    scope: TeamScope;
    actorId: string;
    removedUserId: string;
    actorEmail: string;
    knownEmails: Map<string, string>;
    now: Date;
    nextEventId: () => string;
    onCoverChanged?: () => void;
  }): Promise<ShardCleanupResult> {
    const shard: ShardPrismaClient = getShardClient(params.scope.shardIndex, 'write');

    return shard.$transaction(async (tx) => {
      // (1) Lock shifts held by removedUserId (future or with cover mark) and parent shifts of their PENDING swaps/offers.
      const lockedShifts = await tx.$queryRaw<Array<Shift>>`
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
        WHERE team_id = ${params.scope.teamId}
          AND (
            (assignee_user_id = ${params.removedUserId} AND (starts_at > ${params.now} OR cover_requested_at IS NOT NULL))
            OR id IN (
              SELECT shift_id
              FROM swap_requests
              WHERE team_id = ${params.scope.teamId}
                AND status = 'PENDING'
                AND (requester_id = ${params.removedUserId} OR target_user_id = ${params.removedUserId})
            )
            OR id IN (
              SELECT shift_id
              FROM cover_offers
              WHERE team_id = ${params.scope.teamId}
                AND status = 'PENDING'
                AND offerer_user_id = ${params.removedUserId}
            )
          )
        ORDER BY id ASC
        FOR UPDATE
      `;

      const shiftById = new Map<string, Shift>();
      const clearedCoverShifts: Shift[] = [];
      for (const s of lockedShifts) {
        shiftById.set(s.id, s);
      }

      // (2) Acquire assignee advisory lock for the removed user.
      await this.shiftsRepo.acquireAssigneeShiftLock(tx, params.scope.teamId, params.removedUserId);

      // (3a) Lock PENDING swap_requests rows where removedUserId is requester or target.
      const lockedPendingSwaps = await tx.$queryRaw<
        Array<{ id: string; shiftId: string; requesterId: string; targetUserId: string; version: number }>
      >`
        SELECT
          id,
          shift_id AS "shiftId",
          requester_id AS "requesterId",
          target_user_id AS "targetUserId",
          version
        FROM swap_requests
        WHERE team_id = ${params.scope.teamId}
          AND status = 'PENDING'
          AND (requester_id = ${params.removedUserId} OR target_user_id = ${params.removedUserId})
        ORDER BY id ASC
        FOR UPDATE
      `;

      // (3b) Lock PENDING cover_offers where removedUserId offered OR where the offer is on removedUserId's held shift.
      const heldCoverShiftIds = lockedShifts
        .filter((s) => s.assigneeUserId === params.removedUserId)
        .map((s) => s.id);

      const lockedPendingOffers = await tx.$queryRaw<
        Array<{ id: string; shiftId: string; offererUserId: string; version: number }>
      >`
        SELECT
          id,
          shift_id AS "shiftId",
          offerer_user_id AS "offererUserId",
          version
        FROM cover_offers
        WHERE team_id = ${params.scope.teamId}
          AND status = 'PENDING'
          AND (
            offerer_user_id = ${params.removedUserId}
            OR shift_id = ANY(${heldCoverShiftIds}::text[])
          )
        ORDER BY id ASC
        FOR UPDATE
      `;

      const removedEmail = params.knownEmails.get(params.removedUserId) ?? null;
      let unassignedShiftCount = 0;
      let coverChanged = false;

      for (const shift of lockedShifts) {
        if (shift.assigneeUserId !== params.removedUserId) {
          continue;
        }
        const isFuture = shift.startsAt.getTime() > params.now.getTime();
        const hasCoverMark = shift.coverRequestedAt !== null;
        if (!isFuture && !hasCoverMark) {
          continue;
        }

        await tx.shift.update({
          where: {
            id: shift.id,
            teamId: params.scope.teamId,
          },
          data: {
            ...(isFuture ? { assigneeUserId: null } : {}),
            ...(hasCoverMark ? { coverRequestedAt: null } : {}),
            updatedAt: params.now,
          },
        });

        if (hasCoverMark) {
          clearedCoverShifts.push(shift);
          coverChanged = true;
        }

        if (isFuture) {
          const shiftPayload: ShiftUpdatedPayload = {
            actorEmail: params.actorEmail,
            assigneeEmail: removedEmail,
            changes: {
              assigneeUserId: { old: params.removedUserId, new: null },
              assigneeEmail: { old: removedEmail, new: null },
            },
          };

          await this.shiftsRepo.insertActivityEvent(tx, {
            id: params.nextEventId(),
            teamId: params.scope.teamId,
            type: ACTIVITY_EVENT_TYPES.SHIFT_UPDATED,
            actorId: params.actorId,
            subjectId: shift.id,
            payload: shiftPayload,
            createdAt: params.now,
          });

          unassignedShiftCount += 1;
        }
      }

      let cancelledSwapCount = 0;

      for (const swap of lockedPendingSwaps) {
        const conditional = await tx.swapRequest.updateMany({
          where: {
            id: swap.id,
            teamId: params.scope.teamId,
            status: 'PENDING',
            version: swap.version,
          },
          data: {
            status: 'CANCELLED',
            version: { increment: 1 },
            resolvedAt: params.now,
            resolvedBy: params.actorId,
          },
        });

        if (conditional.count !== 1) {
          continue;
        }

        let shiftSummary = shiftById.get(swap.shiftId) ?? null;
        if (!shiftSummary) {
          shiftSummary = await tx.shift.findFirst({
            where: {
              id: swap.shiftId,
              teamId: params.scope.teamId,
            },
          });
        }

        const cancelPayload: SwapCancelledPayload = {
          swapId: swap.id,
          shiftId: swap.shiftId,
          shiftTitle: shiftSummary?.title ?? 'Shift no longer exists',
          shiftStartsAt: (shiftSummary?.startsAt ?? params.now).toISOString(),
          shiftEndsAt: (shiftSummary?.endsAt ?? params.now).toISOString(),
          requesterEmail: params.knownEmails.get(swap.requesterId) ?? 'unknown',
          targetEmail: params.knownEmails.get(swap.targetUserId) ?? 'unknown',
          actorEmail: params.actorEmail,
          cause: 'MEMBER_REMOVED',
        };

        await this.shiftsRepo.insertActivityEvent(tx, {
          id: params.nextEventId(),
          teamId: params.scope.teamId,
          type: ACTIVITY_EVENT_TYPES.SWAP_CANCELLED,
          actorId: params.actorId,
          subjectId: swap.id,
          payload: cancelPayload,
          createdAt: params.now,
        });

        cancelledSwapCount += 1;
      }

      const emittedCoverCancelShiftIds = new Set<string>();
      for (const offer of lockedPendingOffers) {
        const conditional = await tx.coverOffer.updateMany({
          where: {
            id: offer.id,
            teamId: params.scope.teamId,
            status: 'PENDING',
            version: offer.version,
          },
          data: {
            status: 'CANCELLED',
            version: { increment: 1 },
            decidedAt: params.now,
            decidedByUserId: params.actorId,
          },
        });

        if (conditional.count !== 1) {
          continue;
        }

        let shiftSummary = shiftById.get(offer.shiftId) ?? null;
        if (!shiftSummary) {
          shiftSummary = await tx.shift.findFirst({
            where: {
              id: offer.shiftId,
              teamId: params.scope.teamId,
            },
          });
        }

        const ownerEmail =
          shiftSummary && shiftSummary.assigneeUserId !== null
            ? (params.knownEmails.get(shiftSummary.assigneeUserId) ?? 'unknown')
            : null;
        const cancelPayload: CoverCancelledPayload = {
          offerId: offer.id,
          shiftId: offer.shiftId,
          shiftTitle: shiftSummary?.title ?? 'Shift no longer exists',
          shiftStartsAt: (shiftSummary?.startsAt ?? params.now).toISOString(),
          shiftEndsAt: (shiftSummary?.endsAt ?? params.now).toISOString(),
          ownerEmail,
          offererEmail: params.knownEmails.get(offer.offererUserId) ?? 'unknown',
          actorEmail: params.actorEmail,
          cause: 'MEMBER_REMOVED',
        };

        await this.shiftsRepo.insertActivityEvent(tx, {
          id: params.nextEventId(),
          teamId: params.scope.teamId,
          type: ACTIVITY_EVENT_TYPES.COVER_CANCELLED,
          actorId: params.actorId,
          subjectId: offer.id,
          payload: cancelPayload,
          createdAt: params.now,
        });

        emittedCoverCancelShiftIds.add(offer.shiftId);
        coverChanged = true;
      }

      for (const shift of clearedCoverShifts) {
        if (emittedCoverCancelShiftIds.has(shift.id)) {
          continue;
        }
        const cancelPayload: CoverCancelledPayload = {
          shiftId: shift.id,
          shiftTitle: shift.title,
          shiftStartsAt: shift.startsAt.toISOString(),
          shiftEndsAt: shift.endsAt.toISOString(),
          ownerEmail: removedEmail ?? 'unknown',
          offererEmail: null,
          actorEmail: params.actorEmail,
          cause: 'MEMBER_REMOVED',
        };

        await this.shiftsRepo.insertActivityEvent(tx, {
          id: params.nextEventId(),
          teamId: params.scope.teamId,
          type: ACTIVITY_EVENT_TYPES.COVER_CANCELLED,
          actorId: params.actorId,
          subjectId: shift.id,
          payload: cancelPayload,
          createdAt: params.now,
        });
      }

      if (coverChanged) {
        params.onCoverChanged?.();
      }

      return {
        unassignedShiftCount,
        cancelledSwapCount,
      };
    }, SHARD_TRANSACTION_OPTIONS);
  }
}
