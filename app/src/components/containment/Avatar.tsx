/**
 * ROTA - Avatar Component
 * Ported from docs/design-system/components/containment/Avatar.d.ts & .jsx.
 * Derives 1 to 2 initials from an email address or name with deterministic tonal container fill.
 * Availability dots remain omitted per Scope Limits and N-16.
 */

import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useTheme } from '../../theme';

export type AvatarSize = 24 | 32 | 40 | 56;

export interface AvatarProps {
  name: string;
  size?: AvatarSize;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function deriveAvatarInitials(identifier: string): string {
  const trimmed = identifier.trim();
  if (!trimmed) {
    return '?';
  }
  const localPart = trimmed.includes('@') ? trimmed.split('@')[0] : trimmed;
  const parts = localPart
    .split(/[^a-zA-Z0-9]+/)
    .filter((p) => p.length > 0);
  if (parts.length === 0) {
    return trimmed.slice(0, 1).toUpperCase();
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 1).toUpperCase();
  }
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function Avatar({
  name,
  size = 40,
  style,
  testID,
}: AvatarProps): React.ReactElement {
  const { theme } = useTheme();

  const tones = [
    { bg: theme.colors.primaryContainer, fg: theme.colors.onPrimaryContainer },
    { bg: theme.colors.secondaryContainer, fg: theme.colors.onSecondaryContainer },
    { bg: theme.colors.successContainer, fg: theme.colors.onSuccessContainer },
    { bg: theme.colors.warningContainer, fg: theme.colors.onWarningContainer },
    { bg: theme.colors.infoContainer, fg: theme.colors.onInfoContainer },
    { bg: theme.colors.tertiaryContainer, fg: theme.colors.onTertiaryContainer },
  ];

  const hash = [...name].reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const selectedTone = tones[hash % tones.length];
  const initials = deriveAvatarInitials(name);

  const labelStyle =
    size >= 56
      ? theme.typography.titleLarge
      : size >= 40
        ? theme.typography.titleMedium
        : size >= 32
          ? theme.typography.labelLarge
          : theme.typography.labelSmall;

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={name}
      style={[
        styles.circle,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: selectedTone.bg,
        },
        style,
      ]}
    >
      <Text
        style={{
          fontFamily: theme.typography.labelLarge.fontFamily,
          fontSize: labelStyle.fontSize,
          lineHeight: labelStyle.lineHeight,
          color: selectedTone.fg,
        }}
      >
        {initials}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
