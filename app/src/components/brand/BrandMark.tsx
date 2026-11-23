/**
 * ROTA — BrandMark Component
 * Placeholder "R" brand mark rendered as a rounded square in the primary brand color
 * with a bold white "R" in Plus Jakarta Sans.
 * Sized by a prop. All styles come from design tokens.
 * This is the single source of truth for the brand mark placeholder until the real logo is ready.
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../../theme';

export interface BrandMarkProps {
  /** Size in dp (width and height). Defaults to 64. */
  size?: number;
  testID?: string;
}

export function BrandMark({ size = 64, testID = 'brand-mark' }: BrandMarkProps): React.ReactElement {
  const { theme } = useTheme();

  const borderRadius = Math.round(size * 0.22);
  const fontSize = Math.round(size * 0.55);

  return (
    <View
      testID={testID}
      accessible={true}
      accessibilityRole="image"
      accessibilityLabel="Rota brand logo"
      style={[
        styles.container,
        {
          width: size,
          height: size,
          borderRadius,
          backgroundColor: theme.colors.primary,
        },
      ]}
    >
      <Text
        style={[
          styles.text,
          {
            fontSize,
            lineHeight: Math.round(fontSize * 1.15),
            color: '#FFFFFF',
            fontFamily: theme.typography.headlineLarge.fontFamily,
          },
        ]}
      >
        R
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  text: {
    fontWeight: '700',
    textAlign: 'center',
    includeFontPadding: false,
  },
});
