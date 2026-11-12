/**
 * ROTA — Icon Component
 * Lucide SVG icon wrapper for React Native.
 * Matches docs/design-system/components/core/Icon.d.ts.
 */

import React from 'react';
import { View, StyleSheet, StyleProp, ViewStyle, TextStyle } from 'react-native';
import { iconMap } from './iconMap';
import { useTheme } from '../../theme';

export interface IconProps {
  name: string;
  size?: number;
  strokeWidth?: number;
  fill?: boolean;
  weight?: number;
  grade?: number;
  color?: string;
  label?: string;
  style?: StyleProp<ViewStyle | TextStyle>;
  testID?: string;
}

export function Icon({
  name,
  size,
  strokeWidth,
  color,
  label,
  style,
  testID,
}: IconProps): React.ReactElement | null {
  const { theme } = useTheme();
  const iconSize = size ?? theme.spacing.iconSize;
  const iconColor = color ?? theme.colors.onSurface;
  const iconStroke = strokeWidth ?? theme.components.iconStrokeWidth;

  const Component = iconMap[name];

  if (!Component) {
    if (__DEV__) {
      console.warn(`[Icon] Unknown icon name: "${name}"`);
    }
    return null;
  }

  return (
    <View
      testID={testID}
      accessible={Boolean(label)}
      accessibilityRole={label ? 'image' : undefined}
      accessibilityLabel={label}
      aria-hidden={!label}
      style={[
        styles.container,
        {
          width: iconSize,
          height: iconSize,
        },
        style as StyleProp<ViewStyle>,
      ]}
    >
      <Component
        size={iconSize}
        color={iconColor}
        strokeWidth={iconStroke}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
});
