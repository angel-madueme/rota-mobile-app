/**
 * ROTA — IllustrationStage Component
 *
 * Full-height rounded container that frames onboarding vector illustrations.
 * Features:
 * - Rounded rectangle with theme extraLarge corner radius (28dp).
 * - Slightly deeper background tint token than the surrounding page.
 * - Faint vector dotted grid pattern rendered via react-native-svg Pattern.
 * - Measures its own layout dimensions via onLayout and uniformly scales
 *   the 328 x 400 dp reference artboard using fitScale (centered, never stretched).
 * - Fills all space (flex: 1) between body copy and bottom buttons with 24dp top
 *   and 16dp bottom gaps.
 */

import React, { useState, useCallback } from 'react';
import {
  View,
  StyleSheet,
  LayoutChangeEvent,
  StyleProp,
  ViewStyle,
} from 'react-native';
import Svg, { Defs, Pattern, Rect, Circle } from 'react-native-svg';
import { useTheme } from '../../theme';
import { fitScale, DEFAULT_ARTBOARD_WIDTH, DEFAULT_ARTBOARD_HEIGHT } from '../../lib/fitScale';

export interface IllustrationStageProps {
  /** Background stage tint token */
  stageBg: string;
  /** Dot pattern color token */
  dotsColor: string;
  /** Unique pattern ID to prevent SVG ID collisions across carousel pages */
  patternId: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function IllustrationStage({
  stageBg,
  dotsColor,
  patternId,
  children,
  style,
  testID,
}: IllustrationStageProps): React.ReactElement {
  const { theme, isDark } = useTheme();
  const [stageDims, setStageDims] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setStageDims({ width, height });
    }
  }, []);

  const scale = fitScale(
    stageDims.width,
    stageDims.height,
    DEFAULT_ARTBOARD_WIDTH,
    DEFAULT_ARTBOARD_HEIGHT
  );

  return (
    <View
      testID={testID ?? `illustration-stage-${patternId}`}
      onLayout={handleLayout}
      accessible={false}
      style={[
        styles.stage,
        {
          backgroundColor: stageBg,
          borderRadius: theme.shape.extraLarge, // 28dp
        },
        style,
      ]}
    >
      {/* SVG Dotted Grid Pattern Background */}
      <Svg
        width="100%"
        height="100%"
        style={StyleSheet.absoluteFill}
        accessible={false}
      >
        <Defs>
          <Pattern
            id={`stage-dots-${patternId}`}
            x="0"
            y="0"
            width="16"
            height="16"
            patternUnits="userSpaceOnUse"
          >
            <Circle
              cx="8"
              cy="8"
              r="1.25"
              fill={dotsColor}
              opacity={isDark ? 0.25 : 0.28}
            />
          </Pattern>
        </Defs>
        <Rect
          width="100%"
          height="100%"
          fill={`url(#stage-dots-${patternId})`}
        />
      </Svg>

      {/* Scaled & Centered Artboard */}
      <View
        style={[
          styles.artboardContainer,
          {
            width: DEFAULT_ARTBOARD_WIDTH,
            height: DEFAULT_ARTBOARD_HEIGHT,
            transform: [{ scale }],
          },
        ]}
        accessible={false}
      >
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    flex: 1,
    width: '100%',
    overflow: 'hidden',
    marginTop: 24,
    marginBottom: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  artboardContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
