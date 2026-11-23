/**
 * ROTA — AvatarSlot Component
 *
 * Renders a circular avatar unit used across onboarding illustration artboards.
 * If a real image source is configured in avatars.ts, it renders an Image.
 * If source is null, it renders a vector placeholder (Lucide User icon on a soft
 * tinted token container circle), with a distinct tint per slot.
 *
 * Enclosed by a crisp ring border token (white on light mode, surface/white on dark).
 * Marked as decorative and hidden from screen readers.
 */

import React from 'react';
import {
  View,
  Image,
  StyleSheet,
  StyleProp,
  ViewStyle,
  ImageSourcePropType,
} from 'react-native';
import { useTheme } from '../../theme';
import { Icon } from '../core/Icon';
import { ONBOARDING_AVATAR_SLOTS } from './avatars';

export interface AvatarSlotProps {
  /** Identifier of the avatar slot (e.g. 'avatar-1' to 'avatar-8') */
  slotId: string;
  /** Diameter of the avatar in dp (defaults to 36dp) */
  size?: number;
  /** Explicit override for image source (useful for testing or dynamic assets) */
  source?: ImageSourcePropType | null;
  /** Border ring color token (defaults to white surface) */
  ringColor?: string;
  /** Border ring thickness in dp (defaults to 2dp) */
  ringWidth?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function AvatarSlot({
  slotId,
  size = 36,
  source,
  ringColor,
  ringWidth = 2,
  style,
  testID,
}: AvatarSlotProps): React.ReactElement {
  const { theme, isDark } = useTheme();

  const slotConfig = ONBOARDING_AVATAR_SLOTS[slotId] ?? {
    id: slotId,
    source: null,
    paletteIndex: 0,
  };

  const imageSource = source !== undefined ? source : slotConfig.source;

  // 8 deterministic semantic token tints for placeholder states
  const placeholderTints = [
    { bg: theme.colors.primaryContainer, fg: theme.colors.onPrimaryContainer },
    { bg: theme.colors.secondaryContainer, fg: theme.colors.onSecondaryContainer },
    { bg: theme.colors.tertiaryContainer, fg: theme.colors.onTertiaryContainer },
    { bg: theme.colors.warningContainer, fg: theme.colors.onWarningContainer },
    { bg: theme.colors.successContainer, fg: theme.colors.onSuccessContainer },
    { bg: theme.colors.infoContainer, fg: theme.colors.onInfoContainer },
    { bg: theme.colors.surfaceVariant, fg: theme.colors.onSurfaceVariant },
    { bg: theme.colors.primaryContainer, fg: theme.colors.onPrimaryContainer },
  ];

  const currentTint =
    placeholderTints[slotConfig.paletteIndex % placeholderTints.length];

  const finalRingColor =
    ringColor ?? (isDark ? '#FFFFFF' : theme.colors.surface);

  const outerSize = size + ringWidth * 2;
  const iconSize = Math.max(14, Math.round(size * 0.52));

  return (
    <View
      testID={testID ?? `avatar-slot-${slotId}`}
      accessible={false}
      accessibilityElementsHidden={true}
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.ringContainer,
        {
          width: outerSize,
          height: outerSize,
          borderRadius: outerSize / 2,
          borderWidth: ringWidth,
          borderColor: finalRingColor,
          backgroundColor: currentTint.bg,
        },
        style,
      ]}
    >
      {imageSource ? (
        <Image
          source={imageSource}
          testID={`avatar-image-${slotId}`}
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
          }}
          resizeMode="cover"
        />
      ) : (
        <View
          testID={`avatar-placeholder-${slotId}`}
          style={[
            styles.placeholder,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: currentTint.bg,
            },
          ]}
        >
          <Icon name="User" size={iconSize} color={currentTint.fg} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  ringContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
