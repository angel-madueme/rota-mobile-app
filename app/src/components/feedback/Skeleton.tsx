/**
 * ROTA — Skeleton Component
 * Ported from docs/design-system/components/feedback/Skeleton.prompt.md & .jsx.
 * Provides accessible, reduced-motion-safe placeholder geometry during loading states.
 */

import React from 'react';
import { DimensionValue, StyleProp, View, ViewStyle } from 'react-native';
import { useTheme } from '../../theme';

export interface SkeletonProps {
  width?: DimensionValue;
  height?: number;
  radius?: number;
  circle?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function Skeleton({
  width = '100%',
  height = 16,
  radius = 4,
  circle = false,
  style,
  testID,
}: SkeletonProps): React.ReactElement {
  const { theme } = useTheme();

  return (
    <View
      testID={testID}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[
        {
          width: circle ? height : width,
          height,
          borderRadius: circle ? height : radius,
          backgroundColor: theme.colors.surfaceContainerHigh,
        },
        style,
      ]}
    />
  );
}
