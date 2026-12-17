export const MAX_SHIFT_TITLE_LENGTH = 120;
export const MAX_SHIFT_NOTE_LENGTH = 500;

export const MAX_SHIFT_DURATION_HOURS = 24;
export const MAX_SHIFT_DURATION_MS = MAX_SHIFT_DURATION_HOURS * 60 * 60 * 1000;

export const MAX_CALENDAR_RANGE_DAYS = 31;
export const MAX_CALENDAR_RANGE_MS = MAX_CALENDAR_RANGE_DAYS * 24 * 60 * 60 * 1000;

/**
 * Lookback lower bound on starts_at for range/overlap queries using the (team_id, starts_at)
 * and (team_id, assignee_user_id, starts_at) indexes. Enforced safe by the database CHECK
 * constraint requiring ends_at - starts_at <= 24 hours.
 */
export const SHIFT_OVERLAP_LOOKBACK_MS = MAX_SHIFT_DURATION_MS;

export const NON_MEMBER_ASSIGNEE_MESSAGE = 'Assignee must be a current member of this team';
export const SHIFT_OVERLAP_MESSAGE = 'This member already has an overlapping shift';
export const SHIFT_ENDED_MESSAGE = 'This shift has ended.';

/**
 * A shift has ended once endsAt <= now; in-progress shifts (startsAt <= now < endsAt) are not ended.
 */
export function hasShiftEnded(endsAt: Date, now: Date): boolean {
  return endsAt.getTime() <= now.getTime();
}
