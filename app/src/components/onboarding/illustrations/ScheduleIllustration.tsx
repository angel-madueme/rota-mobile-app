/**
 * ROTA — ScheduleIllustration Component (Onboarding Page 1)
 *
 * Visual illustration for "Build the week in minutes."
 * Structure:
 * - Large white card (28dp rounded corners) with soft shadow.
 * - Round teal CalendarDays badge with a white ring overlapping top-left.
 * - Row of 7 day chips: Mon, Tue (highlighted teal), Wed, Thu, Fri, Sat, Sun.
 * - 3 shift rows with accent bars, clock times, and assigned avatar groups.
 *
 * Accessible image role with one descriptive label; all inner elements hidden.
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../../../theme';
import { Icon } from '../../core/Icon';
import { AvatarSlot } from '../AvatarSlot';
import { ShiftRowMock } from './ShiftRowMock';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function ScheduleIllustration(): React.ReactElement {
  const { theme, isDark } = useTheme();

  return (
    <View
      testID="onboarding-illustration-schedule"
      accessible={true}
      accessibilityRole="image"
      accessibilityLabel="Weekly schedule with shifts and assigned staff"
      style={styles.artboard}
    >
      <View
        accessible={false}
        accessibilityElementsHidden={true}
        importantForAccessibility="no-hide-descendants"
        style={styles.cardWrapper}
      >
        {/* Overlapping CalendarDays Badge */}
        <View
          style={[
            styles.calendarBadge,
            {
              backgroundColor: theme.colors.primary,
              borderColor: isDark ? '#FFFFFF' : theme.colors.surface,
            },
          ]}
        >
          <Icon name="CalendarDays" size={22} color="#FFFFFF" />
        </View>

        {/* Main Schedule Card */}
        <View
          style={[
            styles.mainCard,
            {
              backgroundColor: isDark
                ? theme.colors.surfaceContainerHigh
                : theme.colors.surface,
              borderColor: theme.colors.outlineVariant,
              borderRadius: theme.shape.extraLarge, // 28dp
              shadowColor: theme.shadowColor,
            },
          ]}
        >
          {/* Day Chips Row */}
          <View style={styles.daysRow}>
            {DAYS.map((day) => {
              const isSelected = day === 'Tue';
              return (
                <View
                  key={day}
                  style={[
                    styles.dayChip,
                    {
                      backgroundColor: isSelected
                        ? theme.colors.primary
                        : theme.colors.surfaceContainer,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.dayText,
                      {
                        color: isSelected
                          ? '#FFFFFF'
                          : theme.colors.onSurfaceVariant,
                        fontWeight: isSelected ? '700' : '500',
                      },
                    ]}
                  >
                    {day}
                  </Text>
                </View>
              );
            })}
          </View>

          {/* 3 Shift Rows */}
          <View style={styles.shiftsContainer}>
            {/* Shift Row 1: 09:00 – 17:00 (Teal accent, 2 avatars + "+2") */}
            <ShiftRowMock
              barColor={theme.colors.primary}
              timeText="09:00 – 17:00"
              style={styles.shiftRow}
              rightElement={
                <View style={styles.avatarsGroup}>
                  <AvatarSlot slotId="avatar-1" size={24} ringWidth={1.5} />
                  <AvatarSlot
                    slotId="avatar-2"
                    size={24}
                    ringWidth={1.5}
                    style={{ marginLeft: -8 }}
                  />
                  <View
                    style={[
                      styles.plusChip,
                      { backgroundColor: theme.colors.surfaceContainer },
                    ]}
                  >
                    <Text
                      style={[
                        styles.plusText,
                        { color: theme.colors.onSurfaceVariant },
                      ]}
                    >
                      +2
                    </Text>
                  </View>
                </View>
              }
            />

            {/* Shift Row 2: 12:00 – 20:00 (Purple accent, 2 avatars) */}
            <ShiftRowMock
              barColor={theme.colors.secondary}
              timeText="12:00 – 20:00"
              style={styles.shiftRow}
              rightElement={
                <View style={styles.avatarsGroup}>
                  <AvatarSlot slotId="avatar-3" size={24} ringWidth={1.5} />
                  <AvatarSlot
                    slotId="avatar-4"
                    size={24}
                    ringWidth={1.5}
                    style={{ marginLeft: -8 }}
                  />
                </View>
              }
            />

            {/* Shift Row 3: 08:00 – 16:00 (Navy accent, 1 avatar) */}
            <ShiftRowMock
              barColor={isDark ? '#89919E' : '#1E293B'}
              timeText="08:00 – 16:00"
              style={styles.shiftRow}
              rightElement={
                <View style={styles.avatarsGroup}>
                  <AvatarSlot slotId="avatar-5" size={24} ringWidth={1.5} />
                </View>
              }
            />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  artboard: {
    width: 328,
    height: 400,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardWrapper: {
    width: 300,
    position: 'relative',
  },
  calendarBadge: {
    position: 'absolute',
    top: -16,
    left: 16,
    zIndex: 10,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 4,
  },
  mainCard: {
    paddingHorizontal: 14,
    paddingTop: 36,
    paddingBottom: 16,
    borderWidth: 1,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 3,
  },
  daysRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  dayChip: {
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 999,
  },
  dayText: {
    fontSize: 11,
  },
  shiftsContainer: {
    gap: 10,
  },
  shiftRow: {
    width: '100%',
  },
  avatarsGroup: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  plusChip: {
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 999,
    marginLeft: 4,
  },
  plusText: {
    fontSize: 10,
    fontWeight: '700',
  },
});
