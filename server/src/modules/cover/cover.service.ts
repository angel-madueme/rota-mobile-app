import { nanoid } from 'nanoid';
import type { Role } from '../../generated/global/index.js';
import type { CoverOfferStatus } from '../../generated/shard/index.js';
import { buildCalendarVersionKey, bumpCacheVersion, type CacheOptions } from '../../lib/cache.js';
import { Clock, systemClock } from '../../lib/clock.js';
import { AppError } from '../../lib/errors.js';
import type { TeamScope } from '../../lib/shard-routing.js';
import { ShiftsRepository } from '../shifts/shifts.repository.js';
import type { ShiftDto } from '../shifts/shifts.service.js';
import {
  COVER_ALREADY_REQUESTED_MESSAGE,
  COVER_CUTOFF_PASSED_MESSAGE,
  COVER_NOT_ACTIVE_MESSAGE,
  COVER_NOT_ASSIGNEE_FORBIDDEN_MESSAGE,
  COVER_OFFER_OVERLAP_MESSAGE,
  COVER_OFFER_PENDING_MESSAGE,
  COVER_SHIFT_STARTED_MESSAGE,
  NON_MEMBER_OFFERER_MESSAGE,
  OFFER_ALREADY_RESOLVED_MESSAGE,
  OFFER_OWN_SHIFT_FORBIDDEN_MESSAGE,
  OFFER_WITHDRAW_FORBIDDEN_MESSAGE,
  SHIFT_HAS_PENDING_SWAP_MESSAGE,
  SHIFT_NOT_OPEN_MESSAGE,
} from './cover.constants.js';
import {
  CoverRepository,
  type CoverOfferRecord,
  type CoverOfferWithShiftRecord,
  type CoverShiftSummaryRecord,
} from './cover.repository.js';

export interface CoverOfferShiftSummaryDto {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  assigneeUserId: string | null;
  needsCover: boolean;
}

export interface CoverOfferDto {
  id: string;
  shiftId: string;
  offererUserId: string;
  status: CoverOfferStatus;
  createdAt: string;
  updatedAt: string;
  decidedAt: string | null;
  decidedByUserId: string | null;
  shift: CoverOfferShiftSummaryDto | null;
}

function toCoverShiftSummaryDto(shift: CoverShiftSummaryRecord): CoverOfferShiftSummaryDto {
  return {
    id: shift.id,
    title: shift.title,
    startsAt: shift.startsAt.toISOString(),
    endsAt: shift.endsAt.toISOString(),
    assigneeUserId: shift.assigneeUserId,
    needsCover: shift.coverRequestedAt !== null,
  };
}

function toCoverOfferDto(
  offer: CoverOfferRecord,
  shift: CoverShiftSummaryRecord | null,
): CoverOfferDto {
  return {
    id: offer.id,
    shiftId: offer.shiftId,
    offererUserId: offer.offererUserId,
    status: offer.status,
    createdAt: offer.createdAt.toISOString(),
    updatedAt: offer.updatedAt.toISOString(),
    decidedAt: offer.decidedAt ? offer.decidedAt.toISOString() : null,
    decidedByUserId: offer.decidedByUserId,
    shift: shift ? toCoverShiftSummaryDto(shift) : null,
  };
}

export class CoverService {
  constructor(
    private readonly repo: CoverRepository = new CoverRepository(),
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
   * Marks the caller's future assigned shift as Needs cover (at least 1 hour before startsAt).
   */
  async requestCover(scope: TeamScope, actorUserId: string, shiftId: string): Promise<ShiftDto> {
    const memberEmails = await this.shiftsRepo.findTeamMemberEmailMap(scope.teamId);
    const actorEmail =
      memberEmails.get(actorUserId) ?? (await this.shiftsRepo.findUserEmailById(actorUserId));
    if (!actorEmail) {
      throw new AppError('UNAUTHENTICATED', 401, 'User not found');
    }

    const result = await this.repo.requestCoverWithActivity({
      scope,
      shiftId,
      actorId: actorUserId,
      actorEmail,
      eventId: nanoid(),
      now: this.clock.now(),
    });

    if (result.kind === 'SHIFT_NOT_FOUND') {
      throw new AppError('NOT_FOUND', 404, 'Shift not found');
    }
    if (result.kind === 'NOT_ASSIGNEE') {
      throw new AppError('FORBIDDEN', 403, COVER_NOT_ASSIGNEE_FORBIDDEN_MESSAGE);
    }
    if (result.kind === 'ALREADY_STARTED') {
      throw new AppError('VALIDATION_ERROR', 400, COVER_SHIFT_STARTED_MESSAGE);
    }
    if (result.kind === 'CUTOFF_PASSED') {
      throw new AppError('VALIDATION_ERROR', 400, COVER_CUTOFF_PASSED_MESSAGE);
    }
    if (result.kind === 'COVER_ALREADY_REQUESTED') {
      throw new AppError('COVER_ALREADY_REQUESTED', 409, COVER_ALREADY_REQUESTED_MESSAGE);
    }
    if (result.kind === 'SHIFT_HAS_PENDING_SWAP') {
      throw new AppError('SHIFT_HAS_PENDING_SWAP', 409, SHIFT_HAS_PENDING_SWAP_MESSAGE);
    }

    await bumpCacheVersion(buildCalendarVersionKey(scope.teamId), this.cacheOptions);

    return {
      id: result.shift.id,
      teamId: result.shift.teamId,
      title: result.shift.title,
      startsAt: result.shift.startsAt.toISOString(),
      endsAt: result.shift.endsAt.toISOString(),
      assigneeUserId: result.shift.assigneeUserId,
      needsCover: true,
      pendingCoverOffer: null,
      note: result.shift.note,
      createdBy: result.shift.createdBy,
      createdAt: result.shift.createdAt.toISOString(),
      updatedAt: result.shift.updatedAt.toISOString(),
    };
  }

  /**
   * Cancels the caller's active cover request (and any pending offer held on it) before approval.
   */
  async cancelCoverRequest(
    scope: TeamScope,
    actorUserId: string,
    shiftId: string,
  ): Promise<ShiftDto> {
    const memberEmails = await this.shiftsRepo.findTeamMemberEmailMap(scope.teamId);
    const actorEmail =
      memberEmails.get(actorUserId) ?? (await this.shiftsRepo.findUserEmailById(actorUserId));
    if (!actorEmail) {
      throw new AppError('UNAUTHENTICATED', 401, 'User not found');
    }

    const pendingOffererId = await this.shiftsRepo.findPendingCoverOfferUser(scope, shiftId);
    if (pendingOffererId && !memberEmails.has(pendingOffererId)) {
      const email = await this.shiftsRepo.findUserEmailById(pendingOffererId);
      if (email) {
        memberEmails.set(pendingOffererId, email);
      }
    }

    const result = await this.repo.cancelCoverRequestWithActivity({
      scope,
      shiftId,
      actorId: actorUserId,
      actorEmail,
      knownEmails: memberEmails,
      eventId: nanoid(),
      now: this.clock.now(),
    });

    if (result.kind === 'SHIFT_NOT_FOUND') {
      throw new AppError('NOT_FOUND', 404, 'Shift not found');
    }
    if (result.kind === 'NOT_ASSIGNEE') {
      throw new AppError('FORBIDDEN', 403, COVER_NOT_ASSIGNEE_FORBIDDEN_MESSAGE);
    }
    if (result.kind === 'ALREADY_STARTED') {
      throw new AppError('VALIDATION_ERROR', 400, COVER_SHIFT_STARTED_MESSAGE);
    }
    if (result.kind === 'NOT_ACTIVE') {
      throw new AppError('ALREADY_RESOLVED', 409, COVER_NOT_ACTIVE_MESSAGE);
    }

    await bumpCacheVersion(buildCalendarVersionKey(scope.teamId), this.cacheOptions);

    return {
      id: result.shift.id,
      teamId: result.shift.teamId,
      title: result.shift.title,
      startsAt: result.shift.startsAt.toISOString(),
      endsAt: result.shift.endsAt.toISOString(),
      assigneeUserId: result.shift.assigneeUserId,
      needsCover: false,
      pendingCoverOffer: null,
      note: result.shift.note,
      createdBy: result.shift.createdBy,
      createdAt: result.shift.createdAt.toISOString(),
      updatedAt: result.shift.updatedAt.toISOString(),
    };
  }

  /**
   * Creates a single PENDING cover offer on an open future shift (unassigned or Needs cover).
   */
  async createCoverOffer(
    scope: TeamScope,
    actorUserId: string,
    shiftId: string,
  ): Promise<CoverOfferDto> {
    const shift = await this.shiftsRepo.findShiftById(scope, shiftId);
    if (!shift) {
      throw new AppError('NOT_FOUND', 404, 'Shift not found');
    }

    const memberEmails = await this.shiftsRepo.findTeamMemberEmailMap(scope.teamId);
    const offererEmail = await this.resolveEmailSnapshot(actorUserId, memberEmails);
    if (!offererEmail) {
      throw new AppError('UNAUTHENTICATED', 401, 'User not found');
    }
    const ownerEmail =
      shift.assigneeUserId !== null
        ? ((await this.resolveEmailSnapshot(shift.assigneeUserId, memberEmails)) ?? 'unknown')
        : null;

    const result = await this.repo.createCoverOfferWithActivity({
      scope,
      offerId: nanoid(),
      eventId: nanoid(),
      shiftId,
      offererUserId: actorUserId,
      offererEmail,
      ownerEmail,
      now: this.clock.now(),
    });

    if (result.kind === 'SHIFT_NOT_FOUND') {
      throw new AppError('NOT_FOUND', 404, 'Shift not found');
    }
    if (result.kind === 'ALREADY_STARTED') {
      throw new AppError('VALIDATION_ERROR', 400, COVER_SHIFT_STARTED_MESSAGE);
    }
    if (result.kind === 'OWN_SHIFT') {
      throw new AppError('FORBIDDEN', 403, OFFER_OWN_SHIFT_FORBIDDEN_MESSAGE);
    }
    if (result.kind === 'SHIFT_NOT_OPEN') {
      throw new AppError('SHIFT_NOT_OPEN', 409, SHIFT_NOT_OPEN_MESSAGE);
    }
    if (result.kind === 'SHIFT_HAS_PENDING_SWAP') {
      throw new AppError('SHIFT_HAS_PENDING_SWAP', 409, SHIFT_HAS_PENDING_SWAP_MESSAGE);
    }
    if (result.kind === 'COVER_OFFER_PENDING') {
      throw new AppError('COVER_OFFER_PENDING', 409, COVER_OFFER_PENDING_MESSAGE);
    }
    if (result.kind === 'OVERLAP') {
      throw new AppError('SHIFT_OVERLAP', 409, COVER_OFFER_OVERLAP_MESSAGE);
    }

    await bumpCacheVersion(buildCalendarVersionKey(scope.teamId), this.cacheOptions);

    return toCoverOfferDto(result.offer, result.shift);
  }

  /**
   * Lists cover offers newest first (hard cap 100); Managers/Owners see all, Staff see own only.
   */
  async listCoverOffers(
    scope: TeamScope,
    viewerUserId: string,
    viewerRole: Role,
    status?: CoverOfferStatus,
  ): Promise<CoverOfferDto[]> {
    const rows: CoverOfferWithShiftRecord[] = await this.repo.listCoverOffers(scope, {
      viewerUserId,
      viewerRole,
      status,
    });
    return rows.map((row) => toCoverOfferDto(row.offer, row.shift));
  }

  /**
   * Withdraws a PENDING cover offer (offerer only). Keeps the shift OPEN for teammates.
   */
  async withdrawCoverOffer(
    scope: TeamScope,
    actorUserId: string,
    offerId: string,
  ): Promise<CoverOfferDto> {
    const initialOffer = await this.repo.findOfferById(scope, offerId);
    if (!initialOffer) {
      throw new AppError('NOT_FOUND', 404, 'Cover offer not found');
    }
    if (initialOffer.offererUserId !== actorUserId) {
      throw new AppError('FORBIDDEN', 403, OFFER_WITHDRAW_FORBIDDEN_MESSAGE);
    }

    const shift = await this.shiftsRepo.findShiftById(scope, initialOffer.shiftId);
    const memberEmails = await this.shiftsRepo.findTeamMemberEmailMap(scope.teamId);
    const actorEmail = await this.resolveEmailSnapshot(actorUserId, memberEmails);
    if (!actorEmail) {
      throw new AppError('UNAUTHENTICATED', 401, 'User not found');
    }
    const ownerEmail =
      shift && shift.assigneeUserId !== null
        ? ((await this.resolveEmailSnapshot(shift.assigneeUserId, memberEmails)) ?? 'unknown')
        : null;

    const result = await this.repo.withdrawCoverOfferWithActivity({
      scope,
      offerId,
      shiftId: initialOffer.shiftId,
      actorId: actorUserId,
      actorEmail,
      ownerEmail,
      eventId: nanoid(),
      now: this.clock.now(),
    });

    if (result.kind === 'NOT_FOUND') {
      throw new AppError('NOT_FOUND', 404, 'Cover offer not found');
    }
    if (result.kind === 'NOT_OFFERER') {
      throw new AppError('FORBIDDEN', 403, OFFER_WITHDRAW_FORBIDDEN_MESSAGE);
    }
    if (result.kind === 'ALREADY_RESOLVED') {
      throw new AppError('ALREADY_RESOLVED', 409, OFFER_ALREADY_RESOLVED_MESSAGE);
    }
    if (result.kind === 'ALREADY_STARTED') {
      throw new AppError('VALIDATION_ERROR', 400, COVER_SHIFT_STARTED_MESSAGE);
    }

    await bumpCacheVersion(buildCalendarVersionKey(scope.teamId), this.cacheOptions);

    return toCoverOfferDto(result.offer, result.shift);
  }

  /**
   * Approves a PENDING cover offer (Owner/Manager only), transfers assignee, clears Needs cover,
   * writes COVER_APPROVED, and bumps calver after commit.
   */
  async approveCoverOffer(
    scope: TeamScope,
    actorUserId: string,
    offerId: string,
  ): Promise<CoverOfferDto> {
    const initialOffer = await this.repo.findOfferById(scope, offerId);
    if (!initialOffer) {
      throw new AppError('NOT_FOUND', 404, 'Cover offer not found');
    }

    const shift = await this.shiftsRepo.findShiftById(scope, initialOffer.shiftId);
    const memberEmails = await this.shiftsRepo.findTeamMemberEmailMap(scope.teamId);
    const actorEmail = await this.resolveEmailSnapshot(actorUserId, memberEmails);
    if (!actorEmail) {
      throw new AppError('UNAUTHENTICATED', 401, 'User not found');
    }
    const offererEmail =
      (await this.resolveEmailSnapshot(initialOffer.offererUserId, memberEmails)) ?? 'unknown';
    const ownerEmail =
      shift && shift.assigneeUserId !== null
        ? ((await this.resolveEmailSnapshot(shift.assigneeUserId, memberEmails)) ?? 'unknown')
        : null;

    const result = await this.repo.approveCoverOfferWithActivity({
      scope,
      offerId,
      shiftId: initialOffer.shiftId,
      offererUserId: initialOffer.offererUserId,
      actorId: actorUserId,
      actorEmail,
      offererEmail,
      ownerEmail,
      knownMemberIds: new Set(memberEmails.keys()),
      eventId: nanoid(),
      now: this.clock.now(),
    });

    if (result.kind === 'NOT_FOUND') {
      throw new AppError('NOT_FOUND', 404, 'Cover offer not found');
    }
    if (result.kind === 'ALREADY_RESOLVED') {
      throw new AppError('ALREADY_RESOLVED', 409, OFFER_ALREADY_RESOLVED_MESSAGE);
    }
    if (result.kind === 'ALREADY_STARTED') {
      throw new AppError('VALIDATION_ERROR', 400, COVER_SHIFT_STARTED_MESSAGE);
    }
    if (result.kind === 'OFFERER_NOT_MEMBER') {
      throw new AppError('VALIDATION_ERROR', 400, NON_MEMBER_OFFERER_MESSAGE);
    }
    if (result.kind === 'SHIFT_NOT_OPEN') {
      throw new AppError('SHIFT_NOT_OPEN', 409, SHIFT_NOT_OPEN_MESSAGE);
    }
    if (result.kind === 'OVERLAP') {
      throw new AppError('SHIFT_OVERLAP', 409, COVER_OFFER_OVERLAP_MESSAGE);
    }

    // Invalidate calendar cache strictly after transaction commit (rosterver stays untouched).
    await bumpCacheVersion(buildCalendarVersionKey(scope.teamId), this.cacheOptions);

    return toCoverOfferDto(result.offer, result.shift);
  }

  /**
   * Declines a PENDING cover offer (Owner/Manager only), keeping the shift OPEN for teammates.
   */
  async declineCoverOffer(
    scope: TeamScope,
    actorUserId: string,
    offerId: string,
  ): Promise<CoverOfferDto> {
    const initialOffer = await this.repo.findOfferById(scope, offerId);
    if (!initialOffer) {
      throw new AppError('NOT_FOUND', 404, 'Cover offer not found');
    }

    const shift = await this.shiftsRepo.findShiftById(scope, initialOffer.shiftId);
    const memberEmails = await this.shiftsRepo.findTeamMemberEmailMap(scope.teamId);
    const actorEmail = await this.resolveEmailSnapshot(actorUserId, memberEmails);
    if (!actorEmail) {
      throw new AppError('UNAUTHENTICATED', 401, 'User not found');
    }
    const offererEmail =
      (await this.resolveEmailSnapshot(initialOffer.offererUserId, memberEmails)) ?? 'unknown';
    const ownerEmail =
      shift && shift.assigneeUserId !== null
        ? ((await this.resolveEmailSnapshot(shift.assigneeUserId, memberEmails)) ?? 'unknown')
        : null;

    const result = await this.repo.declineCoverOfferWithActivity({
      scope,
      offerId,
      shiftId: initialOffer.shiftId,
      actorId: actorUserId,
      actorEmail,
      offererEmail,
      ownerEmail,
      eventId: nanoid(),
      now: this.clock.now(),
    });

    if (result.kind === 'NOT_FOUND') {
      throw new AppError('NOT_FOUND', 404, 'Cover offer not found');
    }
    if (result.kind === 'ALREADY_RESOLVED') {
      throw new AppError('ALREADY_RESOLVED', 409, OFFER_ALREADY_RESOLVED_MESSAGE);
    }
    if (result.kind === 'ALREADY_STARTED') {
      throw new AppError('VALIDATION_ERROR', 400, COVER_SHIFT_STARTED_MESSAGE);
    }

    await bumpCacheVersion(buildCalendarVersionKey(scope.teamId), this.cacheOptions);

    return toCoverOfferDto(result.offer, result.shift);
  }
}
