import { nanoid } from 'nanoid';
import { AppError } from '../../lib/errors.js';
import { Clock, systemClock } from '../../lib/clock.js';
import {
  CALENDAR_CACHE_TTL_SECONDS,
  type CacheOptions,
  buildCalendarCacheKey,
  buildCalendarVersionKey,
  bumpCacheVersion,
  getCacheVersion,
  getCachedJson,
  setCachedJson,
} from '../../lib/cache.js';
import type { TeamScope } from '../../lib/shard-routing.js';
import {
  NON_MEMBER_ASSIGNEE_MESSAGE,
  SHIFT_OVERLAP_MESSAGE,
} from './shifts.constants.js';
import { ShiftsRepository, type ShiftRecord } from './shifts.repository.js';
import type { CreateShiftInput, UpdateShiftInput } from './shifts.schema.js';

export interface ShiftDto {
  id: string;
  teamId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  assigneeUserId: string | null;
  note: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

function toShiftDto(shift: ShiftRecord): ShiftDto {
  return {
    id: shift.id,
    teamId: shift.teamId,
    title: shift.title,
    startsAt: shift.startsAt.toISOString(),
    endsAt: shift.endsAt.toISOString(),
    assigneeUserId: shift.assigneeUserId,
    note: shift.note,
    createdBy: shift.createdBy,
    createdAt: shift.createdAt.toISOString(),
    updatedAt: shift.updatedAt.toISOString(),
  };
}

export class ShiftsService {
  constructor(
    private readonly repo: ShiftsRepository = new ShiftsRepository(),
    private readonly clock: Clock = systemClock,
    private readonly cacheOptions: CacheOptions = {},
  ) {}

  /**
   * Lists the full team shift calendar overlapping [from, to), backed by Redis versioned cache.
   */
  async listShifts(scope: TeamScope, from: Date, to: Date): Promise<ShiftDto[]> {
    const versionKey = buildCalendarVersionKey(scope.teamId);
    const version = await getCacheVersion(versionKey, this.cacheOptions);
    const cacheKey =
      version !== null ? buildCalendarCacheKey(scope.teamId, version, from, to) : null;

    if (cacheKey !== null) {
      const cached = await getCachedJson<ShiftDto[]>(cacheKey, this.cacheOptions);
      if (cached !== null) {
        return cached;
      }
    }

    const rows = await this.repo.listShiftsInRange(scope, from, to);
    const dtos = rows.map(toShiftDto);

    if (cacheKey !== null) {
      await setCachedJson(cacheKey, dtos, CALENDAR_CACHE_TTL_SECONDS, this.cacheOptions);
    }

    return dtos;
  }

  /**
   * Creates a shift in the team's shard and records SHIFT_CREATED in the same transaction,
   * then bumps the team calendar cache version counter after commit.
   */
  async createShift(
    scope: TeamScope,
    actorUserId: string,
    input: CreateShiftInput,
  ): Promise<ShiftDto> {
    const memberEmails = await this.repo.findTeamMemberEmailMap(scope.teamId);
    const actorEmail =
      memberEmails.get(actorUserId) ?? (await this.repo.findUserEmailById(actorUserId));
    if (!actorEmail) {
      throw new AppError('UNAUTHENTICATED', 401, 'User not found');
    }

    const assigneeUserId = input.assigneeUserId ?? null;
    let assigneeEmail: string | null = null;
    if (assigneeUserId !== null) {
      const email = memberEmails.get(assigneeUserId);
      if (!email) {
        throw new AppError('VALIDATION_ERROR', 400, NON_MEMBER_ASSIGNEE_MESSAGE);
      }
      assigneeEmail = email;
    }

    const now = this.clock.now();
    const result = await this.repo.createShiftWithActivity({
      scope,
      shiftId: nanoid(),
      eventId: nanoid(),
      title: input.title,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      assigneeUserId,
      note: input.note ?? null,
      createdBy: actorUserId,
      actorEmail,
      assigneeEmail,
      now,
    });

    if (result.kind === 'OVERLAP') {
      throw new AppError('SHIFT_OVERLAP', 409, SHIFT_OVERLAP_MESSAGE);
    }

    // Invalidate calendar cache strictly after transaction commit.
    await bumpCacheVersion(buildCalendarVersionKey(scope.teamId), this.cacheOptions);

    return toShiftDto(result.shift);
  }

  /**
   * Partially updates a shift in the team's shard and records SHIFT_UPDATED in the same transaction,
   * then bumps the team calendar cache version counter after commit.
   */
  async updateShift(
    scope: TeamScope,
    actorUserId: string,
    shiftId: string,
    input: UpdateShiftInput,
  ): Promise<ShiftDto> {
    const existing = await this.repo.findShiftById(scope, shiftId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 404, 'Shift not found');
    }

    const nextStartsAt = input.startsAt !== undefined ? input.startsAt : existing.startsAt;
    const nextEndsAt = input.endsAt !== undefined ? input.endsAt : existing.endsAt;
    const durationMs = nextEndsAt.getTime() - nextStartsAt.getTime();
    if (durationMs <= 0) {
      throw new AppError('VALIDATION_ERROR', 400, 'endsAt must be after startsAt');
    }
    if (durationMs > 24 * 60 * 60 * 1000) {
      throw new AppError('VALIDATION_ERROR', 400, 'Shift cannot exceed 24 hours');
    }

    const memberEmails = await this.repo.findTeamMemberEmailMap(scope.teamId);
    const actorEmail =
      memberEmails.get(actorUserId) ?? (await this.repo.findUserEmailById(actorUserId));
    if (!actorEmail) {
      throw new AppError('UNAUTHENTICATED', 401, 'User not found');
    }

    if (input.assigneeUserId !== undefined && input.assigneeUserId !== null) {
      if (!memberEmails.has(input.assigneeUserId)) {
        throw new AppError('VALIDATION_ERROR', 400, NON_MEMBER_ASSIGNEE_MESSAGE);
      }
    }

    if (existing.assigneeUserId !== null && !memberEmails.has(existing.assigneeUserId)) {
      const legacyEmail = await this.repo.findUserEmailById(existing.assigneeUserId);
      if (legacyEmail) {
        memberEmails.set(existing.assigneeUserId, legacyEmail);
      }
    }

    const pendingSwapUsers = await this.repo.findPendingSwapUsers(scope, shiftId);
    if (pendingSwapUsers) {
      for (const uid of [pendingSwapUsers.requesterId, pendingSwapUsers.targetUserId]) {
        if (!memberEmails.has(uid)) {
          const email = await this.repo.findUserEmailById(uid);
          if (email) {
            memberEmails.set(uid, email);
          }
        }
      }
    }

    const now = this.clock.now();
    const result = await this.repo.updateShiftWithActivity({
      scope,
      shiftId,
      eventId: nanoid(),
      cancelEventId: nanoid(),
      actorId: actorUserId,
      actorEmail,
      patch: {
        title: input.title,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        assigneeUserId: input.assigneeUserId,
        note: input.note,
      },
      knownEmails: memberEmails,
      now,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new AppError('NOT_FOUND', 404, 'Shift not found');
    }

    if (result.kind === 'INVALID_TIME_RANGE') {
      throw new AppError('VALIDATION_ERROR', 400, result.message);
    }

    if (result.kind === 'OVERLAP') {
      throw new AppError('SHIFT_OVERLAP', 409, SHIFT_OVERLAP_MESSAGE);
    }

    await bumpCacheVersion(buildCalendarVersionKey(scope.teamId), this.cacheOptions);

    return toShiftDto(result.shift);
  }

  /**
   * Hard-deletes a shift and records SHIFT_DELETED in the same transaction,
   * then bumps the team calendar cache version counter after commit.
   */
  async deleteShift(
    scope: TeamScope,
    actorUserId: string,
    shiftId: string,
  ): Promise<{ id: string; deleted: true }> {
    const existing = await this.repo.findShiftById(scope, shiftId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 404, 'Shift not found');
    }

    const memberEmails = await this.repo.findTeamMemberEmailMap(scope.teamId);
    const actorEmail =
      memberEmails.get(actorUserId) ?? (await this.repo.findUserEmailById(actorUserId));
    if (!actorEmail) {
      throw new AppError('UNAUTHENTICATED', 401, 'User not found');
    }

    if (existing.assigneeUserId !== null && !memberEmails.has(existing.assigneeUserId)) {
      const legacyEmail = await this.repo.findUserEmailById(existing.assigneeUserId);
      if (legacyEmail) {
        memberEmails.set(existing.assigneeUserId, legacyEmail);
      }
    }

    const pendingSwapUsers = await this.repo.findPendingSwapUsers(scope, shiftId);
    if (pendingSwapUsers) {
      for (const uid of [pendingSwapUsers.requesterId, pendingSwapUsers.targetUserId]) {
        if (!memberEmails.has(uid)) {
          const email = await this.repo.findUserEmailById(uid);
          if (email) {
            memberEmails.set(uid, email);
          }
        }
      }
    }

    const now = this.clock.now();
    const result = await this.repo.deleteShiftWithActivity({
      scope,
      shiftId,
      eventId: nanoid(),
      cancelEventId: nanoid(),
      actorId: actorUserId,
      actorEmail,
      knownEmails: memberEmails,
      now,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new AppError('NOT_FOUND', 404, 'Shift not found');
    }

    await bumpCacheVersion(buildCalendarVersionKey(scope.teamId), this.cacheOptions);

    return { id: result.id, deleted: true };
  }
}
