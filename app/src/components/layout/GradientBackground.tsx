/**
 * ROTA - GradientBackground Component (Decision 0054)
 * Static edge-to-edge top wash fading into theme.colors.background by 45% height.
 * Renders behind content under the status bar using react-native-svg LinearGradient.
 */

import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../../theme';

export interface GradientBackgroundProps {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function GradientBackground({
  children,
  style,
  testID,
}: GradientBackgroundProps): React.ReactElement {
  const { theme, isDark } = useTheme();
  const gradientId = isDark ? 'rota-entry-wash-dark' : 'rota-entry-wash-light';

  return (
    <View
      testID={testID}
      style={[
        styles.root,
        { backgroundColor: theme.colors.entryWashEnd },
        style,
      ]}
    >
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View
        pointerEvents="none"
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        style={StyleSheet.absoluteFill}
      >
        <Svg
          testID="gradient-background-svg"
          width="100%"
          height="100%"
          preserveAspectRatio="none"
          accessible={false}
        >
          <Defs>
            <LinearGradient id={gradientId} x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor={theme.colors.entryWashStart} stopOpacity="1" />
              <Stop offset="45%" stopColor={theme.colors.entryWashEnd} stopOpacity="1" />
              <Stop offset="100%" stopColor={theme.colors.entryWashEnd} stopOpacity="1" />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradientId})`} />
        </Svg>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
