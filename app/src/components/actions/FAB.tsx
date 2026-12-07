/**
 * ROTA - FAB Component
 * Ported from docs/design-system/components/actions/FAB.d.ts & .jsx.
 * Material 3 floating action button for the primary create action on a screen.
 */

import React from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  ViewStyle,
} from 'react-native';
import { Icon } from '../core/Icon';
import { useTheme } from '../../theme';

export interface FABProps {
  icon?: string;
  label?: string;
  size?: 'small' | 'regular' | 'large';
  color?: 'primary' | 'secondary' | 'tertiary' | 'surface';
  lowered?: boolean;
  ariaLabel?: string;
  onPress?: () => void;
  onClick?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function FAB({
  icon = 'add',
  label,
  size = 'regular',
  color = 'primary',
  lowered = false,
  ariaLabel,
  onPress,
  onClick,
  disabled = false,
  style,
  testID,
}: FABProps): React.ReactElement {
  const { theme } = useTheme();
  const handlePress = onPress ?? onClick;
  const isExtended = Boolean(label);

  const colorPair = {
    primary: {
      bg: theme.colors.primaryContainer,
      fg: theme.colors.onPrimaryContainer,
    },
    secondary: {
      bg: theme.colors.secondaryContainer,
      fg: theme.colors.onSecondaryContainer,
    },
    tertiary: {
      bg: theme.colors.tertiaryContainer,
      fg: theme.colors.onTertiaryContainer,
    },
    surface: {
      bg: theme.colors.surfaceContainerHigh,
      fg: theme.colors.textPrimaryAccessible,
    },
  }[color];

  const dimension =
    size === 'small'
      ? theme.components.fabSizeSmall
      : size === 'large'
        ? theme.components.fabSizeLarge
        : theme.components.fabSize;

  const borderRadius = isExtended
    ? theme.shape.large
    : size === 'small'
      ? theme.shape.medium
      : size === 'large'
        ? theme.shape.extraLarge
        : theme.shape.large;

  const iconSize = isExtended ? 24 : size === 'large' ? 36 : 24;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={ariaLabel ?? label ?? icon}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={disabled ? undefined : handlePress}
      style={({ pressed }) => [
        styles.base,
        {
          minHeight: Math.max(48, isExtended ? theme.components.fabSize : dimension),
          minWidth: isExtended ? 80 : Math.max(48, dimension),
          width: isExtended ? undefined : dimension,
          height: isExtended ? theme.components.fabSize : dimension,
          paddingLeft: isExtended ? theme.spacing.space16 : 0,
          paddingRight: isExtended ? theme.spacing.space20 : 0,
          borderRadius,
          backgroundColor: colorPair.bg,
          elevation: lowered ? theme.elevation.level1 : theme.elevation.level3,
          shadowColor: theme.shadowColor,
          opacity: disabled ? 0.38 : pressed ? 0.88 : 1,
        },
        style,
      ]}
    >
      <Icon name={icon} size={iconSize} color={colorPair.fg} />
      {isExtended ? (
        <Text
          numberOfLines={1}
          style={{
            fontFamily: theme.typography.titleMedium.fontFamily,
            fontSize: theme.typography.titleMedium.fontSize,
            lineHeight: theme.typography.titleMedium.lineHeight,
            letterSpacing: theme.typography.titleMedium.letterSpacing,
            color: colorPair.fg,
          }}
        >
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
  },
});
