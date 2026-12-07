/**
 * ROTA - IconButton Component
 * Ported from docs/design-system/components/actions/IconButton.d.ts & .jsx.
 * M3 icon button (standard, filled, tonal, outlined), 40dp visual size inside a 48dp touch target.
 */

import React from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { Icon } from '../core/Icon';
import { useTheme } from '../../theme';

export interface IconButtonProps {
  icon: string;
  selectedIcon?: string;
  variant?: 'standard' | 'filled' | 'tonal' | 'outlined';
  selected?: boolean;
  disabled?: boolean;
  label: string;
  onPress?: () => void;
  onClick?: () => void;
  size?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function IconButton({
  icon,
  selectedIcon,
  variant = 'standard',
  selected,
  disabled = false,
  label,
  onPress,
  onClick,
  size,
  style,
  testID,
}: IconButtonProps): React.ReactElement {
  const { theme } = useTheme();
  const handlePress = onPress ?? onClick;
  const visualSize = size ?? theme.components.iconButtonSize;
  const touchSize = Math.max(48, visualSize);
  const isToggle = typeof selected === 'boolean';
  const active = Boolean(isToggle && selected);

  let bgColor = 'transparent';
  let fgColor = theme.colors.onSurfaceVariant;
  let borderWidth = 0;
  let borderColor: string | undefined;

  if (variant === 'standard') {
    fgColor = active ? theme.colors.textPrimaryAccessible : theme.colors.onSurfaceVariant;
  } else if (variant === 'filled') {
    if (isToggle && !selected) {
      bgColor = theme.colors.surfaceContainerHighest;
      fgColor = theme.colors.textPrimaryAccessible;
    } else {
      bgColor = theme.colors.buttonFilledBg;
      fgColor = theme.colors.buttonFilledLabel;
    }
  } else if (variant === 'tonal') {
    if (isToggle && !selected) {
      bgColor = theme.colors.surfaceContainerHighest;
      fgColor = theme.colors.onSurfaceVariant;
    } else {
      bgColor = theme.colors.secondaryContainer;
      fgColor = theme.colors.onSecondaryContainer;
    }
  } else if (variant === 'outlined') {
    if (active) {
      bgColor = theme.colors.inverseSurface;
      fgColor = theme.colors.inverseOnSurface;
    } else {
      borderWidth = 1;
      borderColor = theme.colors.outline;
    }
  }

  const iconName = active && selectedIcon ? selectedIcon : icon;

  return (
    <View
      style={[
        styles.wrapper,
        {
          width: touchSize,
          height: touchSize,
        },
        style,
      ]}
    >
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={
          isToggle ? { selected: active, disabled } : { disabled }
        }
        disabled={disabled}
        onPress={disabled ? undefined : handlePress}
        hitSlop={4}
        style={({ pressed }) => [
          styles.button,
          {
            width: visualSize,
            height: visualSize,
            borderRadius: theme.shape.full,
            backgroundColor: bgColor,
            borderWidth,
            borderColor,
            opacity: disabled ? 0.38 : pressed ? 0.85 : 1,
          },
        ]}
      >
        <Icon name={iconName} size={24} fill={active} color={fgColor} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
