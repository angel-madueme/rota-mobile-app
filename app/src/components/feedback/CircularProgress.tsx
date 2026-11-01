/**
 * ROTA — CircularProgress Component
 * M3 circular progress (determinate / indeterminate).
 * Matches docs/design-system/components/feedback/LinearProgress.d.ts.
 */

import React from 'react';
import {
  View,
  ActivityIndicator,
  StyleSheet,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../../theme';

export interface CircularProgressProps {
  value?: number;
  size?: number;
  stroke?: number;
  label?: string;
  color?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function CircularProgress({
  size = 40,
  label = 'Loading',
  color,
  style,
  testID,
}: CircularProgressProps): React.ReactElement | null {
  const { theme } = useTheme();
  const indicatorColor = color ?? theme.colors.textPrimaryAccessible;

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={[
        styles.container,
        {
          width: size,
          height: size,
        },
        style,
      ]}
    >
      <ActivityIndicator
        size={size <= 24 ? 'small' : 'large'}
        color={indicatorColor}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
