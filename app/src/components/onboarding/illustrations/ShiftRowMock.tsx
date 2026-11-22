/**
 * ROTA — ShiftRowMock Component
 * Reusable visual mock for an individual shift card used across onboarding illustrations.
 * Built only from Views and design tokens with no real text (gray text bars).
 * Marked as decorative and hidden from screen readers.
 */

import React from 'react';
import { View, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { useTheme } from '../../../theme';

export interface ShiftRowMockProps {
  /** Color of the accent bar on the left edge */
  barColor?: string;
  /** Whether this mock is rendered at an enlarged scale (e.g. for page 3) */
  large?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function ShiftRowMock({
  barColor,
  large = false,
  style,
  testID,
}: ShiftRowMockProps): React.ReactElement {
  const { theme } = useTheme();

  const accent = barColor ?? theme.colors.primary;
  const barWidth = large ? 6 : 4;
  const avatarSize = large ? 36 : 28;
  const titleHeight = large ? 10 : 8;
  const subtitleHeight = large ? 8 : 6;
  const titleWidth = large ? '65%' : '55%';
  const subtitleWidth = large ? '45%' : '35%';

  return (
    <View
      testID={testID}
      accessible={false}
      accessibilityElementsHidden={true}
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.outlineVariant,
          borderRadius: large ? 16 : 12,
          padding: large ? 16 : 10,
        },
        style,
      ]}
    >
      <View
        style={[
          styles.leftBar,
          {
            width: barWidth,
            backgroundColor: accent,
            borderRadius: barWidth / 2,
          },
        ]}
      />

      <View style={styles.content}>
        <View
          style={[
            styles.textBar,
            {
              width: titleWidth,
              height: titleHeight,
              backgroundColor: theme.colors.outlineVariant,
            },
          ]}
        />
        <View
          style={[
            styles.textBar,
            {
              width: subtitleWidth,
              height: subtitleHeight,
              marginTop: large ? 8 : 6,
              backgroundColor: theme.colors.outlineVariant,
              opacity: 0.7,
            },
          ]}
        />
      </View>

      <View
        style={[
          styles.avatar,
          {
            width: avatarSize,
            height: avatarSize,
            borderRadius: avatarSize / 2,
            backgroundColor: theme.colors.surfaceContainerHigh,
            borderColor: theme.colors.outlineVariant,
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    overflow: 'hidden',
  },
  leftBar: {
    alignSelf: 'stretch',
    marginRight: 10,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
  },
  textBar: {
    borderRadius: 4,
  },
  avatar: {
    borderWidth: 1,
    marginLeft: 10,
  },
});
