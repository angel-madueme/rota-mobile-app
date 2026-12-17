import { nanoid } from 'nanoid';
import type { Role } from '../../generated/global/index.js';
import type { SwapStatus } from '../../generated/shard/index.js';
import { buildCalendarVersionKey, bumpCacheVersion, type CacheOptions } from '../../lib/cache.js';
import { Clock, systemClock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { TeamScope } from '../../lib/shard-routing.js';
import { SHIFT_ENDED_MESSAGE } from '../shifts/shifts.constants.js';
import { ShiftsRepository } from '../shifts/shifts.repository.js';
import {
  DUPLICATE_PENDING_SWAP_MESSAGE,
  NON_MEMBER_SWAP_TARGET_MESSAGE,
  NOT_SHIFT_ASSIGNEE_FORBIDDEN_MESSAGE,
  PAST_SHIFT_SWAP_MESSAGE,
  SELF_SWAP_TARGET_MESSAGE,
  SHIFT_HAS_PENDING_COVER_MESSAGE,
  SWAP_ALREADY_RESOLVED_MESSAGE,
  SWAP_CANCEL_FORBIDDEN_MESSAGE,
  SWAP_TARGET_OVERLAP_MESSAGE,
} from './swaps.constants.js';
import {
  SwapsRepository,
  type SwapRecord,
  type SwapShiftSummaryRecord,
  type SwapWithShiftRecord,
} from './swaps.repository.js';
import type { CreateSwapInput } from './swaps.schema.js';

export interface SwapShiftSummaryDto {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  assigneeUserId: string | null;
}

export interface SwapDto {
  id: string;
  shiftId: string;
  status: SwapStatus;
  requesterUserId: string;
  targetUserId: string;
  targetAcceptedAt: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolvedByUserId: string | null;
  shift: SwapShiftSummaryDto | null;
}

function toSwapShiftSummaryDto(shift: SwapShiftSummaryRecord): SwapShiftSummaryDto {
  return {
    id: shift.id,
    title: shift.title,
    startsAt: shift.startsAt.toISOString(),
    endsAt: shift.endsAt.toISOString(),
    assigneeUserId: shift.assigneeUserId,
  };
}

function toSwapDto(swap: SwapRecord, shift: SwapShiftSummaryRecord | null): SwapDto {
  return {
    id: swap.id,
    shiftId: swap.shiftId,
    status: swap.status,
    requesterUserId: swap.requesterId,
    targetUserId: swap.targetUserId,
    targetAcceptedAt: swap.targetAcceptedAt?.toISOString() ?? null,
    createdAt: swap.createdAt.toISOString(),
    resolvedAt: swap.resolvedAt ? swap.resolvedAt.toISOString() : null,
    resolvedByUserId: swap.resolvedBy,
    shift: shift ? toSwapShiftSummaryDto(shift) : null,
  };
}

export class SwapsService {
  constructor(
    private readonly repo: SwapsRepository = new SwapsRepository(),
    private readonly shiftsRepo: ShiftsRepository = new ShiftsRepository(),
    private readonly clock: Clock = systemClock,
    private readonly cacheOptions: CacheOptions = {},
  ) {}

  private async resolveEmailSnapshot(
    userId: string,
    memberEmails: Map<string, string>,
  ): Promise<string | null> {
    const fromMember = memberEmails.get(userId);
    if (fromMember) {
      return fromMember;
    }
    return this.shiftsRepo.findUserEmailById(userId);
  }

  /**
   * Requests a swap for a future shift assigned to the caller.
   */
  async createSwap(
    scope: TeamScope,
    actorUserId: string,
    input: CreateSwapInput,
  ): Promise<SwapDto> {
    const memberEmails = await this.shiftsRepo.findTeamMemberEmailMap(scope.teamId);
    const actorEmail =
      memberEmails.get(actorUserId) ?? (await this.shiftsRepo.findUserEmailById(actorUserId));
    if (!actorEmail) {
      throw new AppError('UNAUTHENTICATED', 401, 'User not found');
    }

    const targetEmail = memberEmails.get(input.targetUserId) ?? null;

    const now = this.clock.now();
    const result = await this.repo.createSwapWithActivity({
      scope,
      swapId: nanoid(),
      eventId: nanoid(),
      shiftId: input.shiftId,
      requesterId: actorUserId,
      targetUserId: input.targetUserId,
      requesterEmail: actorEmail,
      targetEmail,
      now,
    });

    if (result.kind === 'SHIFT_NOT_FOUND') {
      throw new AppError('NOT_FOUND', 404, 'Shift not found');
    }
    if (result.kind === 'NOT_ASSIGNEE') {
      throw new AppError('FORBIDDEN', 403, NOT_SHIFT_ASSIGNEE_FORBIDDEN_MESSAGE);
    }
    if (result.kind === 'PAST_SHIFT') {
      throw new AppError('VALIDATION_ERROR', 400, PAST_SHIFT_SWAP_MESSAGE);
    }
    if (result.kind === 'SELF_TARGET') {
      throw new AppError('VALIDATION_ERROR', 400, SELF_SWAP_TARGET_MESSAGE);
    }
    if (result.kind === 'NON_MEMBER_TARGET') {
      throw new AppError('VALIDATION_ERROR', 400, NON_MEMBER_SWAP_TARGET_MESSAGE);
    }
    if (result.kind === 'DUPLICATE_PENDING') {
      throw new AppError('VALIDATION_ERROR', 400, DUPLICATE_PENDING_SWAP_MESSAGE);
    }
    if (result.kind === 'SHIFT_HAS_PENDING_COVER') {
      throw new AppError('SHIFT_HAS_PENDING_COVER', 409, SHIFT_HAS_PENDING_COVER_MESSAGE);
    }
    if (result.kind === 'TARGET_OVERLAP') {
      throw new AppError('SHIFT_OVERLAP', 409, SWAP_TARGET_OVERLAP_MESSAGE);
    }

    return toSwapDto(result.swap, result.shift);
  }

  /**
   * Lists team swaps newest first, scoped by caller role (Staff see requested or targeted only).
   */
  async listSwaps(
    scope: TeamScope,
    viewerUserId: string,
    viewerRole: Role,
    status?: SwapStatus,
  ): Promise<SwapDto[]> {
    const rows: SwapWithShiftRecord[] = await this.repo.listSwaps(scope, {
      viewerUserId,
      viewerRole,
      status,
    });
    return rows.map((row) => toSwapDto(row.swap, row.shift));
  }

  /**
   * Approves a PENDING swap (Owner/Manager only), moves the shift under locks, records SWAP_APPROVED,
   * and bumps calver after commit.
   */
  async approveSwap(scope: TeamScope, actorUserId: string, swapId: string): Promise<SwapDto> {
    const initialSwap = await this.repo.findSwapById(scope, swapId);
    if (!initialSwap) {
      throw new AppError('NOT_FOUND', 404, 'Swap request not found');
    }

    const memberEmails = await this.shiftsRepo.findTeamMemberEmailMap(scope.teamId);
    const actorEmail = await this.resolveEmailSnapshot(actorUserId, memberEmails);
    if (!actorEmail) {
      throw new AppError('UNAUTHENTICATED', 401, 'User not found');
    }

    const requesterEmail =
      (await this.resolveEmailSnapshot(initialSwap.requesterId, memberEmails)) ?? 'unknown';
    const targetEmail =
      (await this.resolveEmailSnapshot(initialSwap.targetUserId, memberEmails)) ?? 'unknown';

    const now = this.clock.now();
    const result = await this.repo.approveSwapWithActivity({
      scope,
      swapId,
      shiftId: initialSwap.shiftId,
      targetUserId: initialSwap.targetUserId,
      eventId: nanoid(),
      actorId: actorUserId,
      actorEmail,
      requesterEmail,
      targetEmail,
      knownMemberIds: new Set(memberEmails.keys()),
      now,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new AppError('NOT_FOUND', 404, 'Swap request not found');
    }
    if (result.kind === 'ALREADY_RESOLVED') {
      throw new AppError('ALREADY_RESOLVED', 409, SWAP_ALREADY_RESOLVED_MESSAGE);
    }
    if (result.kind === 'SHIFT_ENDED') {
      throw new AppError('VALIDATION_ERROR', 400, SHIFT_ENDED_MESSAGE);
    }
    if (result.kind === 'NOT_ACCEPTED') {
      throw new AppError('SWAP_NOT_ACCEPTED', 409, 'The target has not accepted this swap yet.');
    }
    if (result.kind === 'TARGET_NOT_MEMBER') {
      throw new AppError('VALIDATION_ERROR', 400, NON_MEMBER_SWAP_TARGET_MESSAGE);
    }
    if (result.kind === 'OVERLAP') {
      throw new AppError('SHIFT_OVERLAP', 409, SWAP_TARGET_OVERLAP_MESSAGE);
    }

    // Invalidate team calendar cache strictly after transaction commit.
    await bumpCacheVersion(buildCalendarVersionKey(scope.teamId), this.cacheOptions);

    return toSwapDto(result.swap, result.shift);
  }

  /**
   * Rejects a PENDING swap (Owner/Manager only) without modifying the shift.
   */
  async rejectSwap(scope: TeamScope, actorUserId: string, swapId: string): Promise<SwapDto> {
    const initialSwap = await this.repo.findSwapById(scope, swapId);
    if (!initialSwap) {
      throw new AppError('NOT_FOUND', 404, 'Swap request not found');
    }

    const memberEmails = await this.shiftsRepo.findTeamMemberEmailMap(scope.teamId);
    const actorEmail = await this.resolveEmailSnapshot(actorUserId, memberEmails);
    if (!actorEmail) {
      throw new AppError('UNAUTHENTICATED', 401, 'User not found');
    }

    const requesterEmail =
      (await this.resolveEmailSnapshot(initialSwap.requesterId, memberEmails)) ?? 'unknown';
    const targetEmail =
      (await this.resolveEmailSnapshot(initialSwap.targetUserId, memberEmails)) ?? 'unknown';

    const result = await this.repo.resolvePendingSwapWithoutShiftMove({
      scope,
      swapId,
      shiftId: initialSwap.shiftId,
      eventId: nanoid(),
      actorId: actorUserId,
      actorEmail,
      requesterEmail,
      targetEmail,
      nextStatus: 'REJECTED',
      now: this.clock.now(),
    });

    if (result.kind === 'NOT_FOUND') {
      throw new AppError('NOT_FOUND', 404, 'Swap request not found');
    }
    if (result.kind === 'NOT_REQUESTER') {
      throw new AppError('FORBIDDEN', 403, SWAP_CANCEL_FORBIDDEN_MESSAGE);
    }
    if (result.kind === 'ALREADY_RESOLVED') {
      throw new AppError('ALREADY_RESOLVED', 409, SWAP_ALREADY_RESOLVED_MESSAGE);
    }

    return toSwapDto(result.swap, result.shift);
  }

  /**
   * Cancels a PENDING swap (requester only; non-visible Staff get 404, visible non-requesters get 403).
   */
  async cancelSwap(
    scope: TeamScope,
    actorUserId: string,
    actorRole: Role,
    swapId: string,
  ): Promise<SwapDto> {
    const initialSwap = await this.repo.findSwapById(scope, swapId);
    if (!initialSwap) {
      throw new AppError('NOT_FOUND', 404, 'Swap request not found');
    }

    // Staff who are neither requester nor target cannot see this swap -> 404
    if (
      actorRole === 'STAFF' &&
      initialSwap.requesterId !== actorUserId &&
      initialSwap.targetUserId !== actorUserId
    ) {
      throw new AppError('NOT_FOUND', 404, 'Swap request not found');
    }

    // Caller can see the swap but is not the requester -> 403
    if (initialSwap.requesterId !== actorUserId) {
      throw new AppError('FORBIDDEN', 403, SWAP_CANCEL_FORBIDDEN_MESSAGE);
    }

    const memberEmails = await this.shiftsRepo.findTeamMemberEmailMap(scope.teamId);
    const actorEmail = await this.resolveEmailSnapshot(actorUserId, memberEmails);
    if (!actorEmail) {
      throw new AppError('UNAUTHENTICATED', 401, 'User not found');
    }

    const targetEmail =
      (await this.resolveEmailSnapshot(initialSwap.targetUserId, memberEmails)) ?? 'unknown';

    const result = await this.repo.resolvePendingSwapWithoutShiftMove({
      scope,
      swapId,
      shiftId: initialSwap.shiftId,
      eventId: nanoid(),
      actorId: actorUserId,
      actorEmail,
      requesterEmail: actorEmail,
      targetEmail,
      nextStatus: 'CANCELLED',
      requiredRequesterId: actorUserId,
      now: this.clock.now(),
    });

    if (result.kind === 'NOT_FOUND') {
      throw new AppError('NOT_FOUND', 404, 'Swap request not found');
    }
    if (result.kind === 'NOT_REQUESTER') {
      throw new AppError('FORBIDDEN', 403, SWAP_CANCEL_FORBIDDEN_MESSAGE);
    }
    if (result.kind === 'ALREADY_RESOLVED') {
      throw new AppError('ALREADY_RESOLVED', 409, SWAP_ALREADY_RESOLVED_MESSAGE);
    }

    return toSwapDto(result.swap, result.shift);
  }

  async respondToSwap(
    scope: TeamScope, actorUserId: string, swapId: string, action: 'accept' | 'decline',
  ): Promise<SwapDto> {
    const initial = await this.repo.findSwapById(scope, swapId);
    if (!initial) throw new AppError('NOT_FOUND', 404, 'Swap request not found');
    // Response routes intentionally return 403 for every current non-target member,
    // including Staff who cannot list this swap (decision 0053).
    if (initial.targetUserId !== actorUserId) {
      throw new AppError('FORBIDDEN', 403, 'Only the offered team member can respond to this swap.');
    }
    const emails = await this.shiftsRepo.findTeamMemberEmailMap(scope.teamId);
    const actorEmail = await this.resolveEmailSnapshot(actorUserId, emails);
    if (!actorEmail) throw new AppError('UNAUTHENTICATED', 401, 'User not found');
    const result = await this.repo.respondToSwapWithActivity({
      scope, swapId, shiftId: initial.shiftId, targetUserId: initial.targetUserId,
      actorId: actorUserId, actorEmail, targetEmail: actorEmail,
      requesterEmail: await this.resolveEmailSnapshot(initial.requesterId, emails) ?? 'unknown',
      eventId: nanoid(), action, now: this.clock.now(),
    });
    if (result.kind === 'NOT_FOUND') throw new AppError('NOT_FOUND', 404, 'Swap request not found');
    if (result.kind === 'NOT_TARGET') throw new AppError('FORBIDDEN', 403, 'Only the offered team member can respond to this swap.');
    if (result.kind === 'ALREADY_RESOLVED') {
      throw new AppError('ALREADY_RESOLVED', 409, action === 'decline'
        ? 'This swap was already decided. Ask the requester to cancel if you accepted it.'
        : SWAP_ALREADY_RESOLVED_MESSAGE);
    }
    if (result.kind === 'SHIFT_ENDED') {
      throw new AppError('VALIDATION_ERROR', 400, SHIFT_ENDED_MESSAGE);
    }
    if (result.kind === 'OVERLAP') throw new AppError('SHIFT_OVERLAP', 409, SWAP_TARGET_OVERLAP_MESSAGE);
    if (result.kind !== 'OK') throw new Error('Unexpected swap response');
    return toSwapDto(result.swap, result.shift);
  }
}
