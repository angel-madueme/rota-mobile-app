/**
 * ROTA - WeekSelector & TimeRange Components
 * Ported from docs/design-system/components/rota/scheduling/WeekSelector.d.ts & .jsx.
 * Always starts weeks on Monday, displays 24-hour times in the active team time zone (D-14),
 * uses ASCII hyphens, and indicates selection via fill only (no ticks).
 */

import React, { useMemo } from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../../../theme';
import { IconButton } from '../../actions/IconButton';
import {
  formatShiftRangeInZone,
  formatWeekdayDate,
  formatWeekRangeLabel,
  getWeekDayKeys,
  parseDateKeyInZone,
} from '../../../lib/shiftTime';

export interface WeekSelectorProps {
  weekStartKey: string;
  selectedDateKey: string;
  todayDateKey?: string;
  counts?: Record<string, number>;
  teamTimeZone: string;
  onSelectDate?: (dateKey: string) => void;
  onPrevWeek?: () => void;
  onNextWeek?: () => void;
  status?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function WeekSelector({
  weekStartKey,
  selectedDateKey,
  todayDateKey,
  counts = {},
  teamTimeZone,
  onSelectDate,
  onPrevWeek,
  onNextWeek,
  status,
  style,
  testID,
}: WeekSelectorProps): React.ReactElement {
  const { theme } = useTheme();

  const dayKeys = useMemo(
    () => getWeekDayKeys(weekStartKey, teamTimeZone),
    [weekStartKey, teamTimeZone],
  );
  const rangeLabel = useMemo(
    () => formatWeekRangeLabel(weekStartKey, teamTimeZone),
    [weekStartKey, teamTimeZone],
  );

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.surface,
          paddingBottom: theme.spacing.space8,
        },
        style,
      ]}
    >
      <View style={styles.headerRow}>
        <View style={styles.rangeGroup}>
          <Text
            testID={testID ? `${testID}-range` : 'week-selector-range'}
            style={{
              fontFamily: theme.typography.titleMedium.fontFamily,
              fontSize: theme.typography.titleMedium.fontSize,
              lineHeight: theme.typography.titleMedium.lineHeight,
              letterSpacing: theme.typography.titleMedium.letterSpacing,
              color: theme.colors.onSurface,
              fontVariant: ['tabular-nums'],
            }}
          >
            {rangeLabel}
          </Text>
          {status}
        </View>
        <IconButton
          testID={testID ? `${testID}-prev` : 'week-selector-prev'}
          icon="chevron_left"
          label="Previous week"
          onPress={onPrevWeek}
        />
        <IconButton
          testID={testID ? `${testID}-next` : 'week-selector-next'}
          icon="chevron_right"
          label="Next week"
          onPress={onNextWeek}
        />
      </View>

      <View style={styles.stripRow} accessibilityRole="tablist">
        {dayKeys.map((dayKey) => {
          const dt = parseDateKeyInZone(dayKey, teamTimeZone).setLocale('en-GB');
          const weekdayLabel = dt.toFormat('ccc');
          const dayNum = String(dt.day);
          const selected = dayKey === selectedDateKey;
          const isToday = Boolean(todayDateKey && dayKey === todayDateKey);
          const count = counts[dayKey] ?? 0;

          const bgColor = selected
            ? theme.colors.buttonFilledBgAccessible
            : isToday
              ? theme.colors.primaryContainer
              : 'transparent';
          const fgColor = selected
            ? theme.colors.onPrimary
            : isToday
              ? theme.colors.onPrimaryContainer
              : theme.colors.onSurface;
          const dotColor = selected
            ? theme.colors.onPrimary
            : theme.colors.textPrimaryAccessible;

          const dotCount = Math.min(3, Math.max(0, count));

          return (
            <Pressable
              key={dayKey}
              testID={testID ? `${testID}-day-${dayKey}` : `week-day-${dayKey}`}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={`${formatWeekdayDate(dt, 'fullNoYear')}, ${
                count === 1 ? '1 shift' : count > 1 ? `${count} shifts` : 'no shifts'
              }${isToday ? ', today' : ''}`}
              onPress={() => onSelectDate?.(dayKey)}
              style={({ pressed }) => [
                styles.dayButton,
                {
                  borderRadius: theme.shape.large,
                  backgroundColor: bgColor,
                  opacity: pressed ? 0.88 : 1,
                },
              ]}
            >
              <Text
                numberOfLines={1}
                style={{
                  fontFamily: theme.typography.labelSmall.fontFamily,
                  fontSize: theme.typography.labelSmall.fontSize,
                  lineHeight: theme.typography.labelSmall.lineHeight,
                  color: fgColor,
                  opacity: selected ? 1 : 0.85,
                }}
              >
                {weekdayLabel}
              </Text>
              <Text
                style={{
                  fontFamily: theme.typography.titleMedium.fontFamily,
                  fontSize: theme.typography.titleMedium.fontSize,
                  lineHeight: theme.typography.titleMedium.lineHeight,
                  color: fgColor,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {dayNum}
              </Text>
              <View style={styles.dotsRow}>
                {Array.from({ length: dotCount }, (_, i) => (
                  <View
                    key={i}
                    style={[styles.dot, { backgroundColor: dotColor }]}
                  />
                ))}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export interface TimeRangeProps {
  startsAt: string;
  endsAt: string;
  teamTimeZone: string;
  contextDayKey?: string;
  showDuration?: boolean;
  size?: 'small' | 'medium' | 'large';
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function TimeRange({
  startsAt,
  endsAt,
  teamTimeZone,
  contextDayKey,
  showDuration = true,
  size = 'medium',
  style,
  testID,
}: TimeRangeProps): React.ReactElement {
  const { theme } = useTheme();
  const formatted = formatShiftRangeInZone(
    startsAt,
    endsAt,
    teamTimeZone,
    contextDayKey,
  );

  const rangeType =
    size === 'large'
      ? theme.typography.titleLarge
      : size === 'small'
        ? theme.typography.titleSmall
        : theme.typography.titleMedium;

  const overnightHint = formatted.startedBeforeDay
    ? 'Started previous day'
    : formatted.endsNextDay
      ? 'Ends next day'
      : null;

  return (
    <View testID={testID} style={[styles.timeRangeWrap, style]}>
      <Text
        style={{
          fontFamily: rangeType.fontFamily,
          fontSize: rangeType.fontSize,
          lineHeight: rangeType.lineHeight,
          letterSpacing: rangeType.letterSpacing,
          color: theme.colors.onSurface,
          fontVariant: ['tabular-nums'],
        }}
      >
        {formatted.rangeText}
      </Text>
      {showDuration ? (
        <Text
          style={{
            fontFamily: theme.typography.bodySmall.fontFamily,
            fontSize: theme.typography.bodySmall.fontSize,
            lineHeight: theme.typography.bodySmall.lineHeight,
            letterSpacing: theme.typography.bodySmall.letterSpacing,
            color: theme.colors.onSurfaceVariant,
            fontVariant: ['tabular-nums'],
          }}
        >
          {overnightHint ? `${formatted.durationText} · ${overnightHint}` : formatted.durationText}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {},
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingLeft: 16,
    paddingRight: 4,
  },
  rangeGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stripRow: {
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 12,
  },
  dayButton: {
    flex: 1,
    minHeight: 68,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: 6,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 6,
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  timeRangeWrap: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: 8,
  },
});
