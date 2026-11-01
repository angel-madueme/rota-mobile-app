/**
 * ROTA — Icon Component
 * Material Symbols Outlined glyph wrapper for React Native.
 * Matches docs/design-system/components/core/Icon.d.ts.
 */

import React from 'react';
import { Text, StyleSheet, StyleProp, TextStyle } from 'react-native';
import { GLYPH_MAP } from './glyphMap';
import { useTheme } from '../../theme';

export interface IconProps {
  name: string;
  size?: number;
  fill?: boolean;
  weight?: number;
  grade?: number;
  color?: string;
  label?: string;
  style?: StyleProp<TextStyle>;
  testID?: string;
}

export function Icon({
  name,
  size,
  color,
  label,
  style,
  testID,
}: IconProps): React.ReactElement | null {
  const { theme } = useTheme();
  const iconSize = size ?? theme.spacing.iconSize;
  const iconColor = color ?? theme.colors.onSurface;

  const glyph = GLYPH_MAP[name] ?? '?';

  return (
    <Text
      testID={testID}
      accessible={Boolean(label)}
      accessibilityRole={label ? 'image' : undefined}
      accessibilityLabel={label}
      aria-hidden={!label}
      style={[
        styles.icon,
        {
          fontSize: iconSize,
          lineHeight: iconSize,
          color: iconColor,
          width: iconSize,
          height: iconSize,
        },
        style,
      ]}
    >
      {glyph}
    </Text>
  );
}

const styles = StyleSheet.create({
  icon: {
    fontFamily: 'MaterialSymbolsOutlined',
    textAlign: 'center',
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
});
