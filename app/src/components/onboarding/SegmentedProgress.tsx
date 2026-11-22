/**
 * ROTA — SegmentedProgress Component
 * Animated 3-segment progress indicator for the onboarding flow.
 * Earliest and current segments are filled; later segments are dim.
 * Animates segment transitions using React Native Animated (JS-driven).
 * Skips animation if system reduce-motion is enabled.
 * Hidden from screen readers (not focusable).
 */

import React, { useEffect, useState } from 'react';
import { View, StyleSheet, Animated, AccessibilityInfo } from 'react-native';
import { useTheme } from '../../theme';

export interface SegmentedProgressProps {
  totalSegments?: number;
  currentIndex: number;
  activeColor?: string;
  inactiveColor?: string;
  testID?: string;
}

export function SegmentedProgress({
  totalSegments = 3,
  currentIndex,
  activeColor,
  inactiveColor,
  testID = 'segmented-progress-indicator',
}: SegmentedProgressProps): React.ReactElement {
  const { theme } = useTheme();
  const [reduceMotion, setReduceMotion] = useState(false);

  // Check system reduce motion accessibility setting
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted) {
        setReduceMotion(enabled);
      }
    });

    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      (enabled) => {
        setReduceMotion(enabled);
      }
    );

    return () => {
      mounted = false;
      subscription?.remove?.();
    };
  }, []);

  // One animated value per segment (0 = inactive, 1 = active)
  const [animValues] = useState(() =>
    Array.from({ length: totalSegments }, (_, i) => new Animated.Value(i <= currentIndex ? 1 : 0))
  );

  useEffect(() => {
    animValues.forEach((val, i) => {
      const target = i <= currentIndex ? 1 : 0;
      if (reduceMotion) {
        val.setValue(target);
      } else {
        Animated.timing(val, {
          toValue: target,
          duration: 250,
          useNativeDriver: false,
        }).start();
      }
    });
  }, [currentIndex, reduceMotion, animValues]);

  const filledColor = activeColor ?? theme.colors.primary;
  const dimColor = inactiveColor ?? (theme.isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.15)');

  return (
    <View
      testID={testID}
      accessible={false}
      accessibilityElementsHidden={true}
      importantForAccessibility="no-hide-descendants"
      style={styles.container}
    >
      {animValues.map((anim, idx) => {
        const backgroundColor = anim.interpolate({
          inputRange: [0, 1],
          outputRange: [dimColor, filledColor],
        });

        return (
          <View
            key={idx}
            testID={`progress-segment-${idx}`}
            style={[styles.segmentTrack, { backgroundColor: dimColor }]}
          >
            <Animated.View
              style={[
                styles.segmentFill,
                {
                  backgroundColor,
                },
              ]}
            />
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 48, // Aligns vertically with the 48dp Skip button
  },
  segmentTrack: {
    width: 28,
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  segmentFill: {
    width: '100%',
    height: '100%',
    borderRadius: 2,
  },
});
