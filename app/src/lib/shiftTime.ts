/**
 * ROTA - Shift Date, Time & Team Time Zone Helpers (Phase 20, Decision 0046, D-14)
 * Uses Luxon exclusively so all schedule views, week boundaries, and form inputs
 * operate in the active team's IANA time zone and convert cleanly to UTC ISO strings.
 */

import { DateTime } from 'luxon';

export const MAX_SHIFT_DURATION_HOURS = 24;
export const MAX_SHIFT_DURATION_MINUTES = MAX_SHIFT_DURATION_HOURS * 60;
export const MAX_SHIFT_DURATION_MS = MAX_SHIFT_DURATION_MINUTES * 60 * 1000;
export const MAX_CALENDAR_RANGE_DAYS = 31;
export const MAX_CALENDAR_RANGE_MS = MAX_CALENDAR_RANGE_DAYS * 24 * 60 * 60 * 1000;
export const DEFAULT_FALLBACK_TIME_ZONE = 'UTC';

export interface ResolvedTimeZone {
  timeZone: string;
  usedFallback: boolean;
}

export interface ShiftTimeLike {
  id: string;
  startsAt: string;
  endsAt: string;
}

export interface ShiftFormRangeInput {
  startDateKey: string;
  startTimeHm: string;
  endDateKey?: string | null;
  endTimeHm: string;
  teamTimeZone: string;
}

export interface ShiftFormRangeResult {
  valid: boolean;
  startsAtUtcIso: string | null;
  endsAtUtcIso: string | null;
  durationMs: number;
  effectiveEndDateKey: string;
  endsNextDay: boolean;
  error: string | null;
  adjustedForDst: boolean;
}

/**
 * Returns the device's valid IANA time zone name, or UTC if unavailable.
 */
export function getDeviceTimeZone(): string {
  const localZone = DateTime.local().zoneName;
  if (localZone && DateTime.now().setZone(localZone).isValid) {
    return localZone;
  }
  return DEFAULT_FALLBACK_TIME_ZONE;
}

/**
 * Resolves activeMembership.team.timeZone per D-14, falling back to the device
 * time zone only when the team zone is missing or invalid.
 */
export function resolveTeamTimeZone(teamTimeZone?: string | null): ResolvedTimeZone {
  const candidate = teamTimeZone?.trim();
  if (candidate && DateTime.now().setZone(candidate).isValid) {
    return { timeZone: candidate, usedFallback: false };
  }
  return { timeZone: getDeviceTimeZone(), usedFallback: true };
}

/**
 * Parses a YYYY-MM-DD calendar date key into the start of that day in `teamTimeZone`.
 */
export function parseDateKeyInZone(dateKey: string, teamTimeZone: string): DateTime {
  const { timeZone } = resolveTeamTimeZone(teamTimeZone);
  const parsed = DateTime.fromFormat(dateKey, 'yyyy-MM-dd', { zone: timeZone });
  if (!parsed.isValid) {
    return DateTime.now().setZone(timeZone).startOf('day');
  }
  return parsed.startOf('day');
}

/**
 * Returns today's YYYY-MM-DD calendar key in the team's IANA time zone.
 */
export function getTeamTodayDateKey(teamTimeZone: string, now: Date = new Date()): string {
  const { timeZone } = resolveTeamTimeZone(teamTimeZone);
  return DateTime.fromJSDate(now, { zone: 'utc' }).setZone(timeZone).toISODate() ?? '1970-01-01';
}

/**
 * Returns the Monday YYYY-MM-DD key for the week containing `dateKey` (Monday start).
 */
export function getMondayWeekStartDateKey(dateKey: string, teamTimeZone: string): string {
  const dt = parseDateKeyInZone(dateKey, teamTimeZone);
  return dt.minus({ days: dt.weekday - 1 }).toISODate() ?? dateKey;
}

/**
 * Shifts a YYYY-MM-DD key by `days` calendar days in the given time zone.
 */
export function addDaysToDateKey(
  dateKey: string,
  days: number,
  teamTimeZone: string,
): string {
  return parseDateKeyInZone(dateKey, teamTimeZone).plus({ days }).toISODate() ?? dateKey;
}

/**
 * Returns the 7 Monday..Sunday YYYY-MM-DD keys starting at `weekStartKey`.
 */
export function getWeekDayKeys(weekStartKey: string, teamTimeZone: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysToDateKey(weekStartKey, i, teamTimeZone));
}

/**
 * Clamps a [from, to) UTC query interval so it never exceeds the server's 31-day cap.
 */
export function clampCalendarRangeUtc(
  from: DateTime,
  to: DateTime,
): { from: DateTime; to: DateTime } {
  const fromUtc = from.toUTC();
  const toUtc = to.toUTC();
  if (toUtc.toMillis() <= fromUtc.toMillis()) {
    return {
      from: fromUtc,
      to: fromUtc.plus({ days: 7 }),
    };
  }
  if (toUtc.toMillis() - fromUtc.toMillis() > MAX_CALENDAR_RANGE_MS) {
    return {
      from: fromUtc,
      to: DateTime.fromMillis(fromUtc.toMillis() + MAX_CALENDAR_RANGE_MS, { zone: 'utc' }),
    };
  }
  return { from: fromUtc, to: toUtc };
}

/**
 * Computes the UTC ISO bounds for one Monday..Sunday week in `teamTimeZone`.
 * Always satisfies `to - from <= 31 days` in UTC.
 */
export function getWeekQueryRangeUtc(
  weekStartKey: string,
  teamTimeZone: string,
): { fromUtcIso: string; toUtcIso: string } {
  const { timeZone } = resolveTeamTimeZone(teamTimeZone);
  const startLocal = parseDateKeyInZone(weekStartKey, timeZone).startOf('day');
  const endKey = addDaysToDateKey(weekStartKey, 7, timeZone);
  const endLocal = parseDateKeyInZone(endKey, timeZone).startOf('day');
  const clamped = clampCalendarRangeUtc(startLocal, endLocal);
  return {
    fromUtcIso: clamped.from.toISO() ?? startLocal.toUTC().toISO()!,
    toUtcIso: clamped.to.toISO() ?? endLocal.toUTC().toISO()!,
  };
}

/**
 * Checks whether [shiftStart, shiftEnd) overlaps the calendar day [dayStart, nextDayStart)
 * in the team's time zone. Handles overnight shifts starting before midnight.
 */
export function doesShiftOverlapDay(
  startsAtIso: string,
  endsAtIso: string,
  dayKey: string,
  teamTimeZone: string,
): boolean {
  const shiftStart = DateTime.fromISO(startsAtIso, { zone: 'utc' });
  const shiftEnd = DateTime.fromISO(endsAtIso, { zone: 'utc' });
  if (!shiftStart.isValid || !shiftEnd.isValid) {
    return false;
  }
  const dayStart = parseDateKeyInZone(dayKey, teamTimeZone).startOf('day');
  const nextDayKey = addDaysToDateKey(dayKey, 1, teamTimeZone);
  const dayEnd = parseDateKeyInZone(nextDayKey, teamTimeZone).startOf('day');
  return (
    shiftStart.toMillis() < dayEnd.toMillis() &&
    shiftEnd.toMillis() > dayStart.toMillis()
  );
}

/**
 * Counts how many shifts overlap each day in `dayKeys`.
 */
export function countShiftsByDayInWeek<T extends ShiftTimeLike>(
  shifts: readonly T[],
  dayKeys: readonly string[],
  teamTimeZone: string,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const key of dayKeys) {
    counts[key] = 0;
  }
  for (const shift of shifts) {
    for (const key of dayKeys) {
      if (doesShiftOverlapDay(shift.startsAt, shift.endsAt, key, teamTimeZone)) {
        counts[key] += 1;
      }
    }
  }
  return counts;
}

/**
 * Filters and sorts shifts overlapping `dayKey` in `teamTimeZone` (startsAt asc, then id asc).
 */
export function getShiftsForDay<T extends ShiftTimeLike>(
  shifts: readonly T[],
  dayKey: string,
  teamTimeZone: string,
): T[] {
  return shifts
    .filter((s) => doesShiftOverlapDay(s.startsAt, s.endsAt, dayKey, teamTimeZone))
    .sort((a, b) => {
      const diff = Date.parse(a.startsAt) - Date.parse(b.startsAt);
      if (!Number.isNaN(diff) && diff !== 0) {
        return diff;
      }
      return a.id.localeCompare(b.id);
    });
}

/**
 * Formats an ISO instant as 24-hour HH:mm in `teamTimeZone`.
 */
export function formatTime24h(isoString: string, teamTimeZone: string): string {
  const { timeZone } = resolveTeamTimeZone(teamTimeZone);
  const dt = DateTime.fromISO(isoString, { zone: 'utc' }).setZone(timeZone);
  if (!dt.isValid) {
    return '--:--';
  }
  return dt.toFormat('HH:mm');
}

/**
 * Formats integer minutes into compact duration text such as "8h" or "8h 30m".
 */
export function formatDurationMinutes(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours === 0) {
    return `${mins}m`;
  }
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

/**
 * Formats shift range, duration, and overnight continuation hints in `teamTimeZone`
 * using 24-hour times and ASCII hyphens.
 */
export function formatShiftRangeInZone(
  startsAtIso: string,
  endsAtIso: string,
  teamTimeZone: string,
  contextDayKey?: string,
): {
  rangeText: string;
  durationText: string;
  startDateKey: string;
  endDateKey: string;
  endsNextDay: boolean;
  startedBeforeDay: boolean;
} {
  const { timeZone } = resolveTeamTimeZone(teamTimeZone);
  const startDt = DateTime.fromISO(startsAtIso, { zone: 'utc' }).setZone(timeZone);
  const endDt = DateTime.fromISO(endsAtIso, { zone: 'utc' }).setZone(timeZone);
  if (!startDt.isValid || !endDt.isValid) {
    return {
      rangeText: '--:-- - --:--',
      durationText: '0m',
      startDateKey: contextDayKey ?? '1970-01-01',
      endDateKey: contextDayKey ?? '1970-01-01',
      endsNextDay: false,
      startedBeforeDay: false,
    };
  }

  const startDateKey = startDt.toISODate() ?? '1970-01-01';
  const endDateKey = endDt.toISODate() ?? '1970-01-01';
  const mins = Math.round((endDt.toMillis() - startDt.toMillis()) / 60000);
  const rangeText = `${startDt.toFormat('HH:mm')} - ${endDt.toFormat('HH:mm')}`;
  const isExactMidnightEnd = endDt.hour === 0 && endDt.minute === 0 && endDt.second === 0;
  const endsNextDay =
    endDateKey > startDateKey && !(isExactMidnightEnd && addDaysToDateKey(startDateKey, 1, timeZone) === endDateKey);
  const startedBeforeDay = Boolean(contextDayKey && startDateKey < contextDayKey);

  return {
    rangeText,
    durationText: formatDurationMinutes(mins),
    startDateKey,
    endDateKey,
    endsNextDay,
    startedBeforeDay,
  };
}

/**
 * Formats a Monday week header label, e.g. "7 Dec - 13 Dec".
 */
export function formatWeekRangeLabel(weekStartKey: string, teamTimeZone: string): string {
  const startDt = parseDateKeyInZone(weekStartKey, teamTimeZone);
  const endDt = parseDateKeyInZone(addDaysToDateKey(weekStartKey, 6, teamTimeZone), teamTimeZone);
  return `${startDt.setLocale('en-GB').toFormat('d MMM')} - ${endDt.setLocale('en-GB').toFormat('d MMM')}`;
}

export type WeekdayDateStyle = 'shortNoYear' | 'shortWithYear' | 'fullNoYear' | 'fullWithYear';

const WEEKDAY_DATE_PATTERNS: Record<WeekdayDateStyle, string> = {
  shortNoYear: 'ccc, d MMM',
  shortWithYear: 'ccc, d MMM yyyy',
  fullNoYear: 'cccc, d MMMM',
  fullWithYear: 'cccc, d MMMM yyyy',
};

/**
 * Formats a luxon DateTime with a comma after the weekday so every screen stays consistent.
 */
export function formatWeekdayDate(dateTime: DateTime, style: WeekdayDateStyle): string {
  return dateTime.setLocale('en-GB').toFormat(WEEKDAY_DATE_PATTERNS[style]);
}

/**
 * Formats a YYYY-MM-DD key as a readable date label in `teamTimeZone`, e.g. "Fri, 16 Oct 2026".
 */
export function formatDateKeyLabel(
  dateKey: string,
  teamTimeZone: string,
  includeYear = true,
): string {
  const dt = parseDateKeyInZone(dateKey, teamTimeZone);
  return formatWeekdayDate(dt, includeYear ? 'shortWithYear' : 'fullNoYear');
}

/**
 * Formats an ISO timestamp's date in `teamTimeZone`, e.g. "Friday, 16 October 2026".
 */
export function formatShiftFullDate(isoString: string, teamTimeZone: string): string {
  const { timeZone } = resolveTeamTimeZone(teamTimeZone);
  const dt = DateTime.fromISO(isoString, { zone: 'utc' }).setZone(timeZone);
  if (!dt.isValid) {
    return isoString;
  }
  return formatWeekdayDate(dt, 'fullWithYear');
}

/**
 * Formats a swap shift date and 24-hour range in `teamTimeZone`,
 * e.g. "Wed, 9 Dec 2026 · 09:00 - 17:00".
 */
export function formatSwapShiftWhen(
  startsAtIso: string,
  endsAtIso: string,
  teamTimeZone: string,
): string {
  const { timeZone } = resolveTeamTimeZone(teamTimeZone);
  const startDt = DateTime.fromISO(startsAtIso, { zone: 'utc' }).setZone(timeZone);
  if (!startDt.isValid) {
    return startsAtIso;
  }
  const dateLabel = formatWeekdayDate(startDt, 'shortWithYear');
  const range = formatShiftRangeInZone(startsAtIso, endsAtIso, timeZone);
  const nextDaySuffix = range.endsNextDay ? ' (ends next day)' : '';
  return `${dateLabel} · ${range.rangeText}${nextDaySuffix}`;
}

/**
 * Formats an Activity sentence shift window in `teamTimeZone`,
 * e.g. "Wed 9 Dec, 09:00 - 17:00" (weekday, day, month, 24h range, no year).
 * Returns null if either timestamp is missing or invalid so callers can fall back cleanly.
 */
export function formatActivityShiftWhen(
  startsAtIso: unknown,
  endsAtIso: unknown,
  teamTimeZone: string,
): string | null {
  if (typeof startsAtIso !== 'string' || typeof endsAtIso !== 'string') {
    return null;
  }
  const { timeZone } = resolveTeamTimeZone(teamTimeZone);
  const startDt = DateTime.fromISO(startsAtIso, { zone: 'utc' }).setZone(timeZone);
  const endDt = DateTime.fromISO(endsAtIso, { zone: 'utc' }).setZone(timeZone);
  if (!startDt.isValid || !endDt.isValid) {
    return null;
  }
  const datePart = startDt.setLocale('en-GB').toFormat('ccc d MMM');
  const range = formatShiftRangeInZone(startsAtIso, endsAtIso, timeZone);
  return `${datePart}, ${range.rangeText}`;
}

/**
 * Formats a swap request creation timestamp in `teamTimeZone`,
 * e.g. "Requested Wed, 9 Dec 2026 · 12:30".
 */
export function formatSwapRequestedAt(createdAtIso: string, teamTimeZone: string): string {
  const { timeZone } = resolveTeamTimeZone(teamTimeZone);
  const dt = DateTime.fromISO(createdAtIso, { zone: 'utc' }).setZone(timeZone);
  if (!dt.isValid) {
    return 'Requested recently';
  }
  return `Requested ${formatWeekdayDate(dt, 'shortWithYear')} · ${dt.toFormat('HH:mm')}`;
}

/**
 * Converts a YYYY-MM-DD + HH:mm pair into a DateTime in `teamTimeZone`.
 * Safely handles DST gaps and fall-back repeated hours via Luxon without throwing.
 */
export function buildLocalDateTimeInZone(
  dateKey: string,
  timeHm: string,
  teamTimeZone: string,
): { dateTime: DateTime; adjustedForDst: boolean } {
  const { timeZone } = resolveTeamTimeZone(teamTimeZone);
  const match = /^([0-9]{2}):([0-9]{2})$/.exec(timeHm.trim());
  const dateParts = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(dateKey.trim());
  if (!match || !dateParts) {
    return {
      dateTime: DateTime.invalid('invalid input format'),
      adjustedForDst: false,
    };
  }

  const year = Number(dateParts[1]);
  const month = Number(dateParts[2]);
  const day = Number(dateParts[3]);
  const hour = Number(match[1]);
  const minute = Number(match[2]);

  if (hour > 23 || minute > 59) {
    return {
      dateTime: DateTime.invalid('hour or minute out of range'),
      adjustedForDst: false,
    };
  }

  const dt = DateTime.fromObject(
    { year, month, day, hour, minute, second: 0, millisecond: 0 },
    { zone: timeZone },
  );

  if (!dt.isValid) {
    return { dateTime: dt, adjustedForDst: false };
  }

  const adjustedForDst =
    dt.hour !== hour || dt.minute !== minute || dt.day !== day;
  return { dateTime: dt, adjustedForDst };
}

function parseHmMinutes(hm: string): number | null {
  const m = /^([0-9]{2}):([0-9]{2})$/.exec(hm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Formats integer hour (0..23) and minute (0..59) into zero-padded HH:mm.
 */
export function formatHm(hours: number, minutes: number): string {
  const clampedH = Math.max(0, Math.min(23, Math.trunc(hours)));
  const clampedM = Math.max(0, Math.min(59, Math.trunc(minutes)));
  return `${String(clampedH).padStart(2, '0')}:${String(clampedM).padStart(2, '0')}`;
}

/**
 * Parses an HH:mm string into { hours, minutes }.
 */
export function parseHmParts(hm: string): { hours: number; minutes: number } {
  const m = /^([0-9]{2}):([0-9]{2})$/.exec(hm.trim());
  if (!m) {
    return { hours: 9, minutes: 0 };
  }
  return {
    hours: Math.max(0, Math.min(23, Number(m[1]))),
    minutes: Math.max(0, Math.min(59, Number(m[2]))),
  };
}

/**
 * Resolves shift form dates and 24-hour times in `teamTimeZone` into UTC ISO bounds.
 * When `endDateKey` is missing or equals `startDateKey` and `endTimeHm < startTimeHm`,
 * automatically treats the end as the following day (`endsNextDay = true`).
 */
export function resolveShiftFormRange(input: ShiftFormRangeInput): ShiftFormRangeResult {
  const { timeZone } = resolveTeamTimeZone(input.teamTimeZone);
  const startDateKey = input.startDateKey.trim();
  let effectiveEndDateKey = (input.endDateKey ?? startDateKey).trim();
  let endsNextDay = false;

  const startMins = parseHmMinutes(input.startTimeHm);
  const endMins = parseHmMinutes(input.endTimeHm);

  if (
    effectiveEndDateKey === startDateKey &&
    startMins !== null &&
    endMins !== null &&
    endMins < startMins
  ) {
    effectiveEndDateKey = addDaysToDateKey(startDateKey, 1, timeZone);
    endsNextDay = true;
  } else if (effectiveEndDateKey === addDaysToDateKey(startDateKey, 1, timeZone)) {
    endsNextDay = true;
  }

  const startBuilt = buildLocalDateTimeInZone(startDateKey, input.startTimeHm, timeZone);
  const endBuilt = buildLocalDateTimeInZone(effectiveEndDateKey, input.endTimeHm, timeZone);

  if (!startBuilt.dateTime.isValid || !endBuilt.dateTime.isValid) {
    return {
      valid: false,
      startsAtUtcIso: null,
      endsAtUtcIso: null,
      durationMs: 0,
      effectiveEndDateKey,
      endsNextDay,
      error: 'Enter a valid date and 24-hour time.',
      adjustedForDst: startBuilt.adjustedForDst || endBuilt.adjustedForDst,
    };
  }

  const durationMs = endBuilt.dateTime.toMillis() - startBuilt.dateTime.toMillis();
  if (durationMs <= 0) {
    return {
      valid: false,
      startsAtUtcIso: null,
      endsAtUtcIso: null,
      durationMs,
      effectiveEndDateKey,
      endsNextDay,
      error: 'End time must be after start time.',
      adjustedForDst: startBuilt.adjustedForDst || endBuilt.adjustedForDst,
    };
  }

  if (durationMs > MAX_SHIFT_DURATION_MS) {
    return {
      valid: false,
      startsAtUtcIso: null,
      endsAtUtcIso: null,
      durationMs,
      effectiveEndDateKey,
      endsNextDay,
      error: 'Shift cannot exceed 24 hours.',
      adjustedForDst: startBuilt.adjustedForDst || endBuilt.adjustedForDst,
    };
  }

  return {
    valid: true,
    startsAtUtcIso: startBuilt.dateTime.toUTC().toISO(),
    endsAtUtcIso: endBuilt.dateTime.toUTC().toISO(),
    durationMs,
    effectiveEndDateKey,
    endsNextDay,
    error: null,
    adjustedForDst: startBuilt.adjustedForDst || endBuilt.adjustedForDst,
  };
}

/**
 * Extracts initial team-local date keys and HH:mm values from an existing shift for editing.
 */
export function shiftToFormValues(
  shift: { startsAt: string; endsAt: string },
  teamTimeZone: string,
): {
  startDateKey: string;
  startTimeHm: string;
  endDateKey: string;
  endTimeHm: string;
} {
  const { timeZone } = resolveTeamTimeZone(teamTimeZone);
  const startDt = DateTime.fromISO(shift.startsAt, { zone: 'utc' }).setZone(timeZone);
  const endDt = DateTime.fromISO(shift.endsAt, { zone: 'utc' }).setZone(timeZone);
  const fallbackToday = getTeamTodayDateKey(timeZone);
  return {
    startDateKey: startDt.isValid ? (startDt.toISODate() ?? fallbackToday) : fallbackToday,
    startTimeHm: startDt.isValid ? startDt.toFormat('HH:mm') : '09:00',
    endDateKey: endDt.isValid ? (endDt.toISODate() ?? fallbackToday) : fallbackToday,
    endTimeHm: endDt.isValid ? endDt.toFormat('HH:mm') : '17:00',
  };
}

/** Uses the same zone resolution and date formatter as Schedule. */
export function formatActivityOccurredAt(iso: string, teamTimeZone: string): string {
  const { timeZone } = resolveTeamTimeZone(teamTimeZone);
  const dt = DateTime.fromISO(iso, { zone: 'utc' }).setZone(timeZone);
  return dt.isValid
    ? `${formatWeekdayDate(dt, 'shortNoYear')}, ${formatTime24h(iso, timeZone)}`
    : 'Time unavailable';
}

export const SHIFT_ENDED_COPY = 'This shift has ended.';

/**
 * Returns true when startsAt is at or before the current clock time.
 */
export function hasShiftStarted(startsAtIso: string, now: Date = new Date()): boolean {
  const startMs = Date.parse(startsAtIso);
  return !Number.isNaN(startMs) && startMs <= now.getTime();
}

/**
 * Returns true when endsAt is at or before the current clock time.
 */
export function hasShiftEnded(endsAtIso: string, now: Date = new Date()): boolean {
  const endMs = Date.parse(endsAtIso);
  return !Number.isNaN(endMs) && endMs <= now.getTime();
}