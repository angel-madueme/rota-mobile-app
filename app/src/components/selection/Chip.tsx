/**
 * ROTA - Chip Component
 * Ported from docs/design-system/components/selection/Chip.d.ts & .jsx.
 * Enforces >= 48dp touch height and uses secondaryContainer fill only for selection (no tick).
 */

import React from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { Icon } from '../core/Icon';
import { useTheme } from '../../theme';

export interface ChipProps {
  type?: 'assist' | 'filter' | 'input' | 'suggestion';
  label: string;
  selected?: boolean;
  leadingIcon?: string;
  avatar?: React.ReactNode;
  onPress?: () => void;
  onClick?: () => void;
  onRemove?: () => void;
  elevated?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function Chip({
  type = 'assist',
  label,
  selected = false,
  leadingIcon,
  avatar,
  onPress,
  onClick,
  onRemove,
  elevated = false,
  disabled = false,
  style,
  testID,
}: ChipProps): React.ReactElement {
  const { theme } = useTheme();
  const handlePress = onPress ?? onClick;
  const isFilter = type === 'filter';
  const isSelected = (isFilter || type === 'input') && selected;

  const fgColor = disabled
    ? theme.colors.onSurfaceVariant
    : isSelected
      ? theme.colors.onSecondaryContainer
      : type === 'assist'
        ? theme.colors.onSurface
        : theme.colors.onSurfaceVariant;

  const bgColor = isSelected
    ? theme.colors.secondaryContainer
    : elevated
      ? theme.colors.surfaceContainerLow
      : theme.colors.surface;

  const borderWidth = isSelected || elevated ? 0 : 1;
  const borderColor = isFilter
    ? isSelected
      ? theme.colors.secondaryContainer
      : theme.colors.outlineVariant
    : theme.colors.outline;
  const chipBorderRadius = isFilter
    ? theme.shape.full
    : avatar
      ? theme.shape.large
      : theme.components.chipRadius;
  const iconColor = disabled
    ? fgColor
    : type === 'assist'
      ? theme.colors.textPrimaryAccessible
      : fgColor;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={
        type === 'filter' ? { selected: isSelected, disabled } : { disabled }
      }
      disabled={disabled || !handlePress}
      onPress={disabled ? undefined : handlePress}
      style={[styles.touchWrapper, style]}
    >
      {({ pressed }) => (
        <View
          style={[
            styles.chip,
            {
              minHeight: theme.components.chipHeight,
              borderRadius: chipBorderRadius,
              backgroundColor: bgColor,
              borderWidth,
              borderColor,
              paddingLeft: avatar
                ? theme.spacing.space4
                : leadingIcon
                  ? theme.spacing.space8
                  : theme.components.chipPaddingX,
              paddingRight: onRemove ? theme.spacing.space8 : theme.components.chipPaddingX,
              elevation: elevated ? theme.elevation.level1 : theme.elevation.level0,
              shadowColor: theme.shadowColor,
              opacity: disabled ? 0.38 : pressed ? 0.88 : 1,
            },
          ]}
        >
          {avatar ? <View style={styles.avatarWrap}>{avatar}</View> : null}
          {!avatar && leadingIcon ? (
            <Icon name={leadingIcon} size={18} color={iconColor} />
          ) : null}
          <Text
            numberOfLines={1}
            style={{
              fontFamily: theme.typography.labelLarge.fontFamily,
              fontSize: theme.typography.labelLarge.fontSize,
              lineHeight: theme.typography.labelLarge.lineHeight,
              letterSpacing: theme.typography.labelLarge.letterSpacing,
              color: fgColor,
            }}
          >
            {label}
          </Text>
          {onRemove ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove ${label}`}
              onPress={onRemove}
              hitSlop={8}
            >
              <Icon name="close" size={18} color={fgColor} />
            </Pressable>
          ) : null}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  touchWrapper: {
    minHeight: 48,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  avatarWrap: {
    width: 24,
    height: 24,
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
