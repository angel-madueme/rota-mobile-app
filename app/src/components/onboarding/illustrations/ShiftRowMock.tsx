/**
 * ROTA — ShiftRowMock Component
 *
 * Reusable visual mock for an individual shift card used across onboarding illustrations.
 * Built from design tokens, Lucide Clock icon, and decorative text.
 * Marked as decorative and hidden from screen readers.
 */

import React from 'react';
import { View, Text, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { useTheme } from '../../../theme';
import { Icon } from '../../core/Icon';

export interface ShiftRowMockProps {
  /** Color of the accent vertical bar on the left edge */
  barColor?: string;
  /** Shift time range string (e.g. "09:00 – 17:00") */
  timeText?: string;
  /** Custom element rendered on the right side (e.g. AvatarSlots, chips) */
  rightElement?: React.ReactNode;
  /** Whether the entire row is rendered at reduced opacity (e.g. page 3 faded row) */
  faded?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function ShiftRowMock({
  barColor,
  timeText = '09:00 – 17:00',
  rightElement,
  faded = false,
  style,
  testID,
}: ShiftRowMockProps): React.ReactElement {
  const { theme, isDark } = useTheme();

  const accent = barColor ?? theme.colors.primary;

  return (
    <View
      testID={testID}
      accessible={false}
      accessibilityElementsHidden={true}
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.container,
        {
          backgroundColor: isDark
            ? theme.colors.surfaceContainerHigh
            : theme.colors.surface,
          borderColor: theme.colors.outlineVariant,
          borderRadius: 14,
          opacity: faded ? 0.35 : 1,
          shadowColor: theme.shadowColor,
        },
        style,
      ]}
    >
      {/* Left accent color bar */}
      <View
        style={[
          styles.leftBar,
          {
            backgroundColor: accent,
            borderRadius: 2,
          },
        ]}
      />

      {/* Center content: placeholder bars + time row */}
      <View style={styles.centerContent}>
        <View style={styles.textBarsGroup}>
          <View
            style={[
              styles.textBarPrimary,
              { backgroundColor: theme.colors.outlineVariant },
            ]}
          />
          <View
            style={[
              styles.textBarSecondary,
              { backgroundColor: theme.colors.outlineVariant },
            ]}
          />
        </View>

        <View style={styles.timeRow}>
          <Icon
            name="Clock"
            size={11}
            color={theme.colors.onSurfaceVariant}
          />
          <Text
            style={[
              styles.timeText,
              {
                color: theme.colors.onSurfaceVariant,
                fontFamily: theme.typography.labelSmall.fontFamily,
              },
            ]}
          >
            {timeText}
          </Text>
        </View>
      </View>

      {/* Right side element (avatars or status badge) */}
      {rightElement && (
        <View style={styles.rightContainer}>{rightElement}</View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 1,
  },
  leftBar: {
    width: 4,
    height: 38,
    marginRight: 10,
  },
  centerContent: {
    flex: 1,
    justifyContent: 'center',
  },
  textBarsGroup: {
    marginBottom: 6,
  },
  textBarPrimary: {
    width: 90,
    height: 6,
    borderRadius: 3,
    marginBottom: 4,
  },
  textBarSecondary: {
    width: 60,
    height: 5,
    borderRadius: 2.5,
    opacity: 0.65,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  timeText: {
    fontSize: 11,
    fontWeight: '600',
    marginLeft: 4,
  },
  rightContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 8,
  },
});
