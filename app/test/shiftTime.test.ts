/**
 * ROTA - Shift Time Zone, DST, Overnight, 31-Day Cap & Error Mapping Tests (Phase 20)
 * Covers Decision 0046 and Ruling 1 without depending on React Native UI rendering.
 */

import { DateTime } from 'luxon';
import { ApiError } from '../src/lib/apiClient';
import { mapShiftLoadError, mapShiftMutationError } from '../src/lib/shiftErrors';
import { isValidCalendarQueryRange } from '../src/lib/shifts';
import {
  MAX_CALENDAR_RANGE_DAYS,
  buildLocalDateTimeInZone,
  clampCalendarRangeUtc,
  countShiftsByDayInWeek,
  doesShiftOverlapDay,
  formatDateKeyLabel,
  formatDurationMinutes,
  formatHm,
  formatShiftFullDate,
  formatShiftRangeInZone,
  formatTime24h,
  formatWeekdayDate,
  formatWeekRangeLabel,
  getDeviceTimeZone,
  getMondayWeekStartDateKey,
  getShiftsForDay,
  getTeamTodayDateKey,
  getWeekDayKeys,
  getWeekQueryRangeUtc,
  parseHmParts,
  resolveShiftFormRange,
  resolveTeamTimeZone,
  shiftToFormValues,
} from '../src/lib/shiftTime';

describe('Phase 20: shiftTime & D-14 team time zone helpers', () => {
  describe('resolveTeamTimeZone and fallback behavior', () => {
    it('uses active team IANA zone when valid and falls back to device zone when missing or invalid', () => {
      const explicit = resolveTeamTimeZone('America/New_York');
      expect(explicit).toEqual({
        timeZone: 'America/New_York',
        usedFallback: false,
      });

      const deviceTz = getDeviceTimeZone();
      expect(DateTime.now().setZone(deviceTz).isValid).toBe(true);

      expect(resolveTeamTimeZone(undefined)).toEqual({
        timeZone: deviceTz,
        usedFallback: true,
      });
      expect(resolveTeamTimeZone('   ')).toEqual({
        timeZone: deviceTz,
        usedFallback: true,
      });
      expect(resolveTeamTimeZone('Not/A_Real_Zone')).toEqual({
        timeZone: deviceTz,
        usedFallback: true,
      });
    });
  });

  describe('Team time zone offsets independent of device clock', () => {
    it('formats dates, week boundaries, and 24h times in different team zones for the same UTC instant', () => {
      // 2026-12-08 02:00 UTC is still Mon 2026-12-07 21:00 in New York (UTC-5),
      // while already Tue 2026-12-08 11:00 in Tokyo (UTC+9) and 15:00 in Auckland (UTC+13).
      const instantIso = '2026-12-08T02:00:00.000Z';
      const now = new Date(instantIso);

      expect(getTeamTodayDateKey('America/New_York', now)).toBe('2026-12-07');
      expect(getTeamTodayDateKey('Asia/Tokyo', now)).toBe('2026-12-08');
      expect(getTeamTodayDateKey('Pacific/Auckland', now)).toBe('2026-12-08');

      expect(formatTime24h(instantIso, 'America/New_York')).toBe('21:00');
      expect(formatTime24h(instantIso, 'Asia/Tokyo')).toBe('11:00');
      expect(formatTime24h(instantIso, 'Pacific/Auckland')).toBe('15:00');
    });

    it('starts weeks on Monday in the team time zone and formats Monday-Sunday week labels', () => {
      expect(getMondayWeekStartDateKey('2026-12-07', 'America/New_York')).toBe('2026-12-07');
      expect(getMondayWeekStartDateKey('2026-12-10', 'America/New_York')).toBe('2026-12-07');
      expect(getMondayWeekStartDateKey('2026-12-13', 'America/New_York')).toBe('2026-12-07');

      const days = getWeekDayKeys('2026-12-07', 'America/New_York');
      expect(days).toEqual([
        '2026-12-07',
        '2026-12-08',
        '2026-12-09',
        '2026-12-10',
        '2026-12-11',
        '2026-12-12',
        '2026-12-13',
      ]);
      expect(formatWeekRangeLabel('2026-12-07', 'America/New_York')).toBe('7 Dec - 13 Dec');
    });

    it('groups and sorts shifts by team-local day rather than UTC day', () => {
      const nyShiftLateMondayLocal = {
        id: 'sh_ny_1',
        // Mon 2026-12-07 20:00 - 23:00 in America/New_York (Tue 01:00 - 04:00 UTC)
        startsAt: '2026-12-08T01:00:00.000Z',
        endsAt: '2026-12-08T04:00:00.000Z',
      };
      const nyShiftTueMorning = {
        id: 'sh_ny_2',
        // Tue 2026-12-08 09:00 - 17:00 in America/New_York (14:00 - 22:00 UTC)
        startsAt: '2026-12-08T14:00:00.000Z',
        endsAt: '2026-12-08T22:00:00.000Z',
      };

      const weekKeys = getWeekDayKeys('2026-12-07', 'America/New_York');
      const counts = countShiftsByDayInWeek(
        [nyShiftTueMorning, nyShiftLateMondayLocal],
        weekKeys,
        'America/New_York',
      );
      expect(counts['2026-12-07']).toBe(1);
      expect(counts['2026-12-08']).toBe(1);

      expect(getShiftsForDay([nyShiftLateMondayLocal, nyShiftTueMorning], '2026-12-07', 'America/New_York').map((s) => s.id)).toEqual([
        'sh_ny_1',
      ]);

      // In UTC, sh_ny_1 falls on 2026-12-08 instead!
      expect(doesShiftOverlapDay(nyShiftLateMondayLocal.startsAt, nyShiftLateMondayLocal.endsAt, '2026-12-07', 'UTC')).toBe(false);
      expect(doesShiftOverlapDay(nyShiftLateMondayLocal.startsAt, nyShiftLateMondayLocal.endsAt, '2026-12-08', 'UTC')).toBe(true);
    });
  });

  describe('Daylight Saving Time transitions', () => {
    it('handles spring-forward nonexistent local time (gap) without crashing', () => {
      // America/New_York springs forward on 2026-03-08 at 02:00 -> 03:00
      const built = buildLocalDateTimeInZone('2026-03-08', '02:30', 'America/New_York');
      expect(built.dateTime.isValid).toBe(true);
      expect(built.adjustedForDst).toBe(true);

      const range = resolveShiftFormRange({
        startDateKey: '2026-03-08',
        startTimeHm: '01:30',
        endDateKey: '2026-03-08',
        endTimeHm: '09:30',
        teamTimeZone: 'America/New_York',
      });
      expect(range.valid).toBe(true);
      // 01:30 EST (UTC-5) = 06:30Z; 09:30 EDT (UTC-4) = 13:30Z => 7 elapsed hours across the gap
      expect(range.startsAtUtcIso).toBe('2026-03-08T06:30:00.000Z');
      expect(range.endsAtUtcIso).toBe('2026-03-08T13:30:00.000Z');
      expect(range.durationMs).toBe(7 * 60 * 60 * 1000);
    });

    it('handles fall-back repeated local time cleanly with exact elapsed duration', () => {
      // America/New_York falls back on 2026-11-01 at 02:00 EDT -> 01:00 EST
      const built = buildLocalDateTimeInZone('2026-11-01', '01:30', 'America/New_York');
      expect(built.dateTime.isValid).toBe(true);

      const range = resolveShiftFormRange({
        startDateKey: '2026-11-01',
        startTimeHm: '00:30',
        endDateKey: '2026-11-01',
        endTimeHm: '04:30',
        teamTimeZone: 'America/New_York',
      });
      expect(range.valid).toBe(true);
      // 00:30 EDT (UTC-4) = 04:30Z; 04:30 EST (UTC-5) = 09:30Z => 5 elapsed hours
      expect(range.startsAtUtcIso).toBe('2026-11-01T04:30:00.000Z');
      expect(range.endsAtUtcIso).toBe('2026-11-01T09:30:00.000Z');
      expect(range.durationMs).toBe(5 * 60 * 60 * 1000);

      const weekBounds = getWeekQueryRangeUtc('2026-10-26', 'America/New_York');
      expect(isValidCalendarQueryRange(weekBounds.fromUtcIso, weekBounds.toUtcIso)).toBe(true);
    });
  });

  describe('Overnight shifts and endsNextDay detection', () => {
    it('detects overnight shift when endTimeHm < startTimeHm on the same startDateKey', () => {
      const resolved = resolveShiftFormRange({
        startDateKey: '2026-12-10',
        startTimeHm: '22:00',
        endDateKey: '2026-12-10',
        endTimeHm: '06:00',
        teamTimeZone: 'America/Chicago',
      });

      expect(resolved.valid).toBe(true);
      expect(resolved.endsNextDay).toBe(true);
      expect(resolved.effectiveEndDateKey).toBe('2026-12-11');
      // 22:00 CST (UTC-6) = 2026-12-11T04:00Z; 06:00 CST next day = 2026-12-11T12:00Z
      expect(resolved.startsAtUtcIso).toBe('2026-12-11T04:00:00.000Z');
      expect(resolved.endsAtUtcIso).toBe('2026-12-11T12:00:00.000Z');
      expect(resolved.durationMs).toBe(8 * 60 * 60 * 1000);

      const startDayDisplay = formatShiftRangeInZone(
        resolved.startsAtUtcIso!,
        resolved.endsAtUtcIso!,
        'America/Chicago',
        '2026-12-10',
      );
      expect(startDayDisplay.rangeText).toBe('22:00 - 06:00');
      expect(startDayDisplay.durationText).toBe('8h');
      expect(startDayDisplay.endsNextDay).toBe(true);
      expect(startDayDisplay.startedBeforeDay).toBe(false);

      const nextDayDisplay = formatShiftRangeInZone(
        resolved.startsAtUtcIso!,
        resolved.endsAtUtcIso!,
        'America/Chicago',
        '2026-12-11',
      );
      expect(nextDayDisplay.startedBeforeDay).toBe(true);

      const roundTripped = shiftToFormValues(
        { startsAt: resolved.startsAtUtcIso!, endsAt: resolved.endsAtUtcIso! },
        'America/Chicago',
      );
      expect(roundTripped).toEqual({
        startDateKey: '2026-12-10',
        startTimeHm: '22:00',
        endDateKey: '2026-12-11',
        endTimeHm: '06:00',
      });
    });

    it('includes a Sunday-night overnight shift in Monday of the next week', () => {
      // Sun 2026-12-06 22:00 -> Mon 2026-12-07 06:00 Europe/London (UTC+0 in Dec)
      const overnight = {
        id: 'sh_sun_mon',
        startsAt: '2026-12-06T22:00:00.000Z',
        endsAt: '2026-12-07T06:00:00.000Z',
      };
      expect(doesShiftOverlapDay(overnight.startsAt, overnight.endsAt, '2026-12-06', 'Europe/London')).toBe(true);
      expect(doesShiftOverlapDay(overnight.startsAt, overnight.endsAt, '2026-12-07', 'Europe/London')).toBe(true);
      expect(doesShiftOverlapDay(overnight.startsAt, overnight.endsAt, '2026-12-08', 'Europe/London')).toBe(false);
    });

    it('does not overlap next day when a shift ends at exact midnight 00:00', () => {
      const endsAtMidnight = resolveShiftFormRange({
        startDateKey: '2026-12-10',
        startTimeHm: '16:00',
        endDateKey: '2026-12-11',
        endTimeHm: '00:00',
        teamTimeZone: 'Europe/London',
      });
      expect(endsAtMidnight.valid).toBe(true);

      const formatted = formatShiftRangeInZone(
        endsAtMidnight.startsAtUtcIso!,
        endsAtMidnight.endsAtUtcIso!,
        'Europe/London',
        '2026-12-10',
      );
      expect(formatted.endsNextDay).toBe(false);
      expect(doesShiftOverlapDay(endsAtMidnight.startsAtUtcIso!, endsAtMidnight.endsAtUtcIso!, '2026-12-10', 'Europe/London')).toBe(true);
      expect(doesShiftOverlapDay(endsAtMidnight.startsAtUtcIso!, endsAtMidnight.endsAtUtcIso!, '2026-12-11', 'Europe/London')).toBe(false);
    });

    it('rejects shifts equal to zero length or longer than 24 hours', () => {
      const equalTimes = resolveShiftFormRange({
        startDateKey: '2026-12-10',
        startTimeHm: '09:00',
        endDateKey: '2026-12-10',
        endTimeHm: '09:00',
        teamTimeZone: 'UTC',
      });
      expect(equalTimes.valid).toBe(false);
      expect(equalTimes.error).toBe('End time must be after start time.');

      const over24h = resolveShiftFormRange({
        startDateKey: '2026-12-10',
        startTimeHm: '09:00',
        endDateKey: '2026-12-11',
        endTimeHm: '10:00',
        teamTimeZone: 'UTC',
      });
      expect(over24h.valid).toBe(false);
      expect(over24h.error).toBe('Shift cannot exceed 24 hours.');
    });
  });

  describe('31-day UTC calendar query cap', () => {
    it('clamps oversized ranges to 31 UTC days and validates query bounds', () => {
      const from = DateTime.fromISO('2026-12-01T00:00:00.000Z', { zone: 'utc' });
      const fortyDaysLater = from.plus({ days: 40 });

      const clamped = clampCalendarRangeUtc(from, fortyDaysLater);
      expect(clamped.to.diff(clamped.from, 'days').days).toBe(MAX_CALENDAR_RANGE_DAYS);

      expect(
        isValidCalendarQueryRange('2026-12-01T00:00:00.000Z', '2026-12-08T00:00:00.000Z'),
      ).toBe(true);
      expect(
        isValidCalendarQueryRange('2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z'),
      ).toBe(true);
      expect(
        isValidCalendarQueryRange('2026-12-01T00:00:00.000Z', '2027-01-01T00:00:01.000Z'),
      ).toBe(false);
      expect(
        isValidCalendarQueryRange('2026-12-08T00:00:00.000Z', '2026-12-08T00:00:00.000Z'),
      ).toBe(false);
    });
  });

  describe('Formatting utilities', () => {
    it('formats durations, HH:mm bounds, and HM parsing cleanly', () => {
      expect(formatDurationMinutes(45)).toBe('45m');
      expect(formatDurationMinutes(120)).toBe('2h');
      expect(formatDurationMinutes(510)).toBe('8h 30m');
      expect(formatHm(9, 5)).toBe('09:05');
      expect(parseHmParts('23:45')).toEqual({ hours: 23, minutes: 45 });
      expect(parseHmParts('invalid')).toEqual({ hours: 9, minutes: 0 });
    });
  });
});

describe('Phase 20: shiftErrors plain-English mapping', () => {
  it('maps mutation HTTP statuses cleanly and never exposes raw error codes', () => {
    const overlap = mapShiftMutationError(
      new ApiError({ code: 'SHIFT_OVERLAP', message: 'SHIFT_OVERLAP conflict', status: 409 }),
      'create',
    );
    expect(overlap.kind).toBe('overlap');
    if (overlap.kind === 'overlap') {
      expect(overlap.message).not.toContain('SHIFT_OVERLAP');
      expect(overlap.message).toContain('already has a shift');
    }

    const safeValidation = mapShiftMutationError(
      new ApiError({
        code: 'VALIDATION_ERROR',
        message: 'Assignee must be a current member of this team',
        status: 400,
      }),
      'edit',
    );
    expect(safeValidation).toEqual({
      kind: 'validation',
      message: 'Assignee must be a current member of this team',
    });

    const leakyValidation = mapShiftMutationError(
      new ApiError({
        code: 'VALIDATION_ERROR',
        message: 'VALIDATION_ERROR: body.startsAt invalid',
        status: 400,
      }),
      'create',
    );
    expect(leakyValidation).toEqual({
      kind: 'validation',
      message: 'Check the shift details and try again.',
    });

    expect(
      mapShiftMutationError(
        new ApiError({ code: 'UNAUTHENTICATED', message: 'Unauthorized', status: 401 }),
        'create',
      ),
    ).toEqual({ kind: 'quiet' });

    expect(
      mapShiftMutationError(
        new ApiError({ code: 'FORBIDDEN', message: 'FORBIDDEN', status: 403 }),
        'delete',
      ),
    ).toEqual({
      kind: 'forbidden',
      message: 'You do not have permission to manage shifts.',
    });

    expect(
      mapShiftMutationError(
        new ApiError({ code: 'NOT_FOUND', message: 'NOT_FOUND', status: 404 }),
        'edit',
      ),
    ).toEqual({
      kind: 'not_found',
      message: 'That shift is no longer available.',
    });

    const rateLimited = mapShiftMutationError(
      new ApiError({ code: 'RATE_LIMITED', message: 'RATE_LIMITED', status: 429, retryAfter: 90 }),
      'create',
    );
    expect(rateLimited.kind).toBe('general');
    if (rateLimited.kind === 'general') {
      expect(rateLimited.message).toContain('Too many requests');
      expect(rateLimited.message).not.toContain('RATE_LIMITED');
    }

    expect(mapShiftMutationError(new Error('Network down'), 'delete')).toEqual({
      kind: 'general',
      message: 'Could not delete this shift. Try again.',
    });
  });

  it('maps calendar load errors cleanly without showing 401 alerts', () => {
    expect(
      mapShiftLoadError(
        new ApiError({ code: 'UNAUTHENTICATED', message: 'Expired', status: 401 }),
      ),
    ).toBeNull();
    expect(
      mapShiftLoadError(new ApiError({ code: 'INTERNAL', message: 'Booting', status: 503 })),
    ).toContain('waking up');
    expect(
      mapShiftLoadError(
        new ApiError({ code: 'RATE_LIMITED', message: 'Slow down', status: 429, retryAfter: 30 }),
      ),
    ).toContain('Too many requests');
    expect(mapShiftLoadError(new Error('Offline'))).toContain('Check your connection');
  });

  it('formats weekday dates with a comma after the weekday via the shared formatter', () => {
    const dt = DateTime.fromISO('2026-12-07T14:00:00.000Z', { zone: 'utc' }).setZone(
      'America/New_York',
    );
    expect(formatWeekdayDate(dt, 'shortWithYear')).toBe('Mon, 7 Dec 2026');
    expect(formatWeekdayDate(dt, 'fullNoYear')).toBe('Monday, 7 December');
    expect(formatWeekdayDate(dt, 'fullWithYear')).toBe('Monday, 7 December 2026');
    expect(formatDateKeyLabel('2026-12-07', 'America/New_York', true)).toBe('Mon, 7 Dec 2026');
    expect(formatDateKeyLabel('2026-12-07', 'America/New_York', false)).toBe('Monday, 7 December');
    expect(formatShiftFullDate('2026-12-07T14:00:00.000Z', 'America/New_York')).toBe(
      'Monday, 7 December 2026',
    );
  });
});
