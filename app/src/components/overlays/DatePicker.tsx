/**
 * ROTA - DatePicker Component (JS-only M3 Calendar Grid)
 * Ported from docs/design-system/components/overlays/DatePicker.d.ts & .jsx.
 * Works purely in team-timezone YYYY-MM-DD calendar keys (Monday week start).
 * Uses fill-only selection without ticks and requires zero native modules.
 */

import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { DateTime } from 'luxon';
import { useTheme } from '../../theme';
import { Button } from '../actions/Button';
import { IconButton } from '../actions/IconButton';
import { formatDateKeyLabel, parseDateKeyInZone, resolveTeamTimeZone } from '../../lib/shiftTime';

export interface DatePickerProps {
  value: string;
  onChange?: (dateKey: string) => void;
  teamTimeZone: string;
  todayDateKey?: string;
  markedDateKeys?: readonly string[];
  headline?: string;
  onCancel?: () => void;
  onConfirm?: (dateKey: string) => void;
  modal?: boolean;
  open?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const WEEKDAY_HEADERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;

export function DatePicker(props: DatePickerProps): React.ReactElement | null {
  if (props.modal && !props.open) {
    return null;
  }
  const remountKey = props.modal
    ? `${props.value}:${props.teamTimeZone}:open`
    : `${props.value}:${props.teamTimeZone}:inline`;
  return <DatePickerContent key={remountKey} {...props} />;
}

function DatePickerContent({
  value,
  onChange,
  teamTimeZone,
  todayDateKey,
  markedDateKeys = [],
  headline = 'Select date',
  onCancel,
  onConfirm,
  modal = false,
  style,
  testID,
}: DatePickerProps): React.ReactElement {
  const { theme } = useTheme();
  const { timeZone } = resolveTeamTimeZone(teamTimeZone);

  const [draftDateKey, setDraftDateKey] = useState(value);
  const initialDt = parseDateKeyInZone(value, timeZone);
  const [viewYear, setViewYear] = useState(initialDt.year);
  const [viewMonth, setViewMonth] = useState(initialDt.month);

  const markedSet = useMemo(() => new Set(markedDateKeys), [markedDateKeys]);

  const monthDt = useMemo(() => {
    const candidate = DateTime.fromObject(
      { year: viewYear, month: viewMonth, day: 1 },
      { zone: timeZone },
    );
    return candidate.isValid ? candidate : parseDateKeyInZone(value, timeZone).startOf('month');
  }, [viewYear, viewMonth, timeZone, value]);

  const cells = useMemo(() => {
    const daysInMonth = monthDt.daysInMonth ?? 30;
    // Fixed Monday week start: weekday 1 (Mon) -> 0 leading blanks, 7 (Sun) -> 6 leading blanks.
    const leadingBlanks = Math.max(0, monthDt.weekday - 1);
    const items: { key: string; dateKey: string | null; dayNumber?: number }[] = [];
    for (let i = 0; i < leadingBlanks; i += 1) {
      items.push({ key: `blank-${i}`, dateKey: null });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      const dateKey = `${monthDt.year}-${String(monthDt.month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      items.push({ key: dateKey, dateKey, dayNumber: d });
    }
    return items;
  }, [monthDt]);

  const shiftMonth = (delta: number) => {
    const next = monthDt.plus({ months: delta });
    setViewYear(next.year);
    setViewMonth(next.month);
  };

  const monthLabel = monthDt.setLocale('en-GB').toFormat('LLLL yyyy');
  const selectedLabel = formatDateKeyLabel(draftDateKey, timeZone, false);

  const card = (
    <View
      testID={testID}
      accessibilityViewIsModal={modal}
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surfaceContainerHigh,
          borderRadius: theme.shape.extraLarge,
        },
        style,
      ]}
    >
      <View
        style={[
          styles.header,
          {
            borderBottomColor: theme.colors.outlineVariant,
            paddingHorizontal: theme.spacing.space24,
            paddingTop: theme.spacing.space16,
            paddingBottom: theme.spacing.space12,
          },
        ]}
      >
        <Text
          style={{
            fontFamily: theme.typography.labelLarge.fontFamily,
            fontSize: theme.typography.labelLarge.fontSize,
            lineHeight: theme.typography.labelLarge.lineHeight,
            color: theme.colors.onSurfaceVariant,
          }}
        >
          {headline}
        </Text>
        <Text
          testID={testID ? `${testID}-selected-label` : 'date-picker-selected-label'}
          style={[
            styles.selectedHeadline,
            {
              fontFamily: theme.typography.headlineSmall.fontFamily,
              fontSize: theme.typography.headlineSmall.fontSize,
              lineHeight: theme.typography.headlineSmall.lineHeight,
              color: theme.colors.onSurface,
              marginTop: theme.spacing.space12,
            },
          ]}
        >
          {selectedLabel}
        </Text>
      </View>

      <View style={styles.monthBar}>
        <Text
          testID={testID ? `${testID}-month-label` : 'date-picker-month-label'}
          style={{
            fontFamily: theme.typography.labelLarge.fontFamily,
            fontSize: theme.typography.labelLarge.fontSize,
            lineHeight: theme.typography.labelLarge.lineHeight,
            color: theme.colors.onSurfaceVariant,
            flex: 1,
          }}
        >
          {monthLabel}
        </Text>
        <IconButton
          testID={testID ? `${testID}-prev-month` : 'date-picker-prev-month'}
          icon="chevron_left"
          label="Previous month"
          onPress={() => shiftMonth(-1)}
        />
        <IconButton
          testID={testID ? `${testID}-next-month` : 'date-picker-next-month'}
          icon="chevron_right"
          label="Next month"
          onPress={() => shiftMonth(1)}
        />
      </View>

      <View style={styles.grid}>
        {WEEKDAY_HEADERS.map((wd, idx) => (
          <View key={`wd-${idx}`} style={styles.weekdayCell}>
            <Text
              style={{
                fontFamily: theme.typography.bodyMedium.fontFamily,
                fontSize: theme.typography.bodyMedium.fontSize,
                lineHeight: theme.typography.bodyMedium.lineHeight,
                color: theme.colors.onSurfaceVariant,
              }}
            >
              {wd}
            </Text>
          </View>
        ))}

        {cells.map((cell) => {
          if (!cell.dateKey || !cell.dayNumber) {
            return <View key={cell.key} style={styles.dayCellSlot} />;
          }
          const cellKey = cell.dateKey;
          const isSelected = cellKey === draftDateKey;
          const isToday = Boolean(todayDateKey && cellKey === todayDateKey);
          const isMarked = markedSet.has(cellKey);

          return (
            <View key={cell.key} style={styles.dayCellSlot}>
              <Pressable
                testID={testID ? `${testID}-day-${cellKey}` : `date-picker-day-${cellKey}`}
                accessibilityRole="button"
                accessibilityLabel={formatDateKeyLabel(cellKey, timeZone, true)}
                accessibilityState={{ selected: isSelected }}
                onPress={() => {
                  setDraftDateKey(cellKey);
                  if (!onConfirm) {
                    onChange?.(cellKey);
                  }
                }}
                style={({ pressed }) => [
                  styles.dayTouchTarget,
                  { opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <View
                  style={[
                    styles.dayCircle,
                    {
                      borderRadius: theme.shape.full,
                      backgroundColor: isSelected
                        ? theme.colors.buttonFilledBgAccessible
                        : 'transparent',
                      borderWidth: isToday && !isSelected ? 1 : 0,
                      borderColor: theme.colors.textPrimaryAccessible,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontFamily:
                        isSelected || isToday
                          ? theme.typography.labelLarge.fontFamily
                          : theme.typography.bodyMedium.fontFamily,
                      fontSize: theme.typography.bodyMedium.fontSize,
                      lineHeight: theme.typography.bodyMedium.lineHeight,
                      color: isSelected
                        ? theme.colors.onPrimary
                        : isToday
                          ? theme.colors.textPrimaryAccessible
                          : theme.colors.onSurface,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {cell.dayNumber}
                  </Text>
                  {isMarked ? (
                    <View
                      style={[
                        styles.markDot,
                        {
                          backgroundColor: isSelected
                            ? theme.colors.onPrimary
                            : theme.colors.textPrimaryAccessible,
                        },
                      ]}
                    />
                  ) : null}
                </View>
              </Pressable>
            </View>
          );
        })}
      </View>

      {onCancel || onConfirm ? (
        <View style={styles.actions}>
          {onCancel ? (
            <Button
              testID={testID ? `${testID}-cancel` : 'date-picker-cancel'}
              variant="text"
              onPress={onCancel}
            >
              Cancel
            </Button>
          ) : null}
          {onConfirm ? (
            <Button
              testID={testID ? `${testID}-ok` : 'date-picker-ok'}
              variant="text"
              onPress={() => {
                onChange?.(draftDateKey);
                onConfirm(draftDateKey);
              }}
            >
              OK
            </Button>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  if (!modal) {
    return card;
  }

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <View style={styles.modalRoot}>
        <Pressable
          testID={testID ? `${testID}-backdrop` : 'date-picker-backdrop'}
          accessibilityLabel="Close date picker"
          onPress={onCancel}
          style={[StyleSheet.absoluteFill, styles.scrim, { backgroundColor: theme.colors.scrim }]}
        />
        {card}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  scrim: {
    opacity: 0.32,
  },
  card: {
    width: '100%',
    maxWidth: 344,
    overflow: 'hidden',
  },
  header: {
    borderBottomWidth: 1,
  },
  selectedHeadline: {},
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 20,
    paddingRight: 8,
    paddingTop: 4,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  weekdayCell: {
    width: '14.2857%',
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCellSlot: {
    width: '14.2857%',
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayTouchTarget: {
    minWidth: 44,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCircle: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    position: 'absolute',
    bottom: 4,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 12,
    paddingTop: 4,
  },
});
