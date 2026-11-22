/**
 * ROTA — ScheduleIllustration Component (Onboarding Page 1)
 * A large schedule card with a row of 5 day chips (one highlighted), 3 shift rows,
 * and an overlapping CalendarDays icon badge. The card is anchored to the bottom and runs off the right edge.
 * Swappable file for onboarding illustration.
 */

import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useTheme } from '../../../theme';
import { Icon } from '../../core/Icon';
import { ShiftRowMock } from './ShiftRowMock';

export interface ScheduleIllustrationProps {
  testID?: string;
}

export function ScheduleIllustration({
  testID = 'onboarding-illustration-schedule',
}: ScheduleIllustrationProps): React.ReactElement {
  const { theme } = useTheme();

  return (
    <View
      testID={testID}
      accessible={true}
      accessibilityRole="image"
      accessibilityLabel="Weekly team schedule preview showing shifts and day chips"
      style={styles.wrapper}
    >
      <View
        accessible={false}
        accessibilityElementsHidden={true}
        importantForAccessibility="no-hide-descendants"
        style={styles.innerContainer}
      >
        {/* Main schedule card bleeding off the right */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.outlineVariant,
            },
          ]}
        >
          {/* CalendarDays icon badge overlapping the top-left */}
          <View
            style={[
              styles.badge,
              {
                backgroundColor: theme.colors.primary,
                borderColor: theme.colors.surface,
              },
            ]}
          >
            <Icon name="CalendarDays" size={20} color="#FFFFFF" />
          </View>

          {/* Row of 5 day chips */}
          <View style={styles.chipRow}>
            {[0, 1, 2, 3, 4].map((i) => {
              const isHighlighted = i === 1; // Tuesday highlighted
              return (
                <View
                  key={i}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: isHighlighted
                        ? theme.colors.primary
                        : theme.colors.surfaceContainerHigh,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.chipBar,
                      {
                        backgroundColor: isHighlighted
                          ? '#FFFFFF'
                          : theme.colors.outlineVariant,
                      },
                    ]}
                  />
                </View>
              );
            })}
          </View>

          {/* 3 shift rows */}
          <View style={styles.shiftList}>
            <ShiftRowMock
              barColor={theme.colors.primary}
              style={styles.shiftMargin}
            />
            <ShiftRowMock
              barColor={theme.colors.secondary}
              style={styles.shiftMargin}
            />
            <ShiftRowMock
              barColor={theme.colors.tertiary}
            />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    height: '100%',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  innerContainer: {
    width: '100%',
    alignItems: 'flex-start',
    paddingLeft: 20,
    paddingBottom: 0,
  },
  card: {
    width: 330,
    borderRadius: 20,
    borderWidth: 1,
    padding: 16,
    paddingTop: 24,
    marginLeft: 4,
    marginBottom: -8, // Anchor to bottom
    elevation: 3,
  },
  badge: {
    position: 'absolute',
    top: -14,
    left: 16,
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  chipRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 14,
    marginTop: 4,
  },
  chip: {
    width: 44,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipBar: {
    width: 20,
    height: 6,
    borderRadius: 3,
  },
  shiftList: {
    gap: 8,
  },
  shiftMargin: {
    marginBottom: 0,
  },
});
