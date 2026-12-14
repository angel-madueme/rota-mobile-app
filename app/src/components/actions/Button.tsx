/**
 * ROTA — Button Component
 * M3 common button (filled · tonal · elevated · outlined · text) for every Rota action.
 * Matches docs/design-system/components/actions/Button.d.ts.
 * Preserves AX-01 exception and enforces 48dp touch targets.
 */

import React from 'react';
import {
  Pressable,
  Text,
  StyleSheet,
  View,
  StyleProp,
  ViewStyle,
  GestureResponderEvent,
  type TextProps,
} from 'react-native';
import { Icon } from '../core/Icon';
import { CircularProgress } from '../feedback/CircularProgress';
import { useTheme } from '../../theme';

export interface ButtonProps {
  variant?: 'filled' | 'tonal' | 'elevated' | 'outlined' | 'text';
  size?: 'small' | 'medium' | 'large' | 'sheet';
  children: React.ReactNode;
  leadingIcon?: string;
  trailingIcon?: string;
  loading?: boolean;
  disabled?: boolean;
  destructive?: boolean;
  fullWidth?: boolean;
  onPress?: (event?: GestureResponderEvent) => void;
  onClick?: () => void;
  type?: 'button' | 'submit';
  ariaLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** Let constrained action labels wrap and grow instead of truncating. */
  wrapLabel?: boolean;
  onLabelTextLayout?: TextProps['onTextLayout'];
}

export function Button({
  variant = 'filled',
  size = 'medium',
  children,
  leadingIcon,
  trailingIcon,
  loading = false,
  disabled = false,
  destructive = false,
  fullWidth = false,
  onPress,
  onClick,
  ariaLabel,
  style,
  testID,
  wrapLabel = false,
  onLabelTextLayout,
}: ButtonProps): React.ReactElement | null {
  const { theme } = useTheme();
  const handlePress = onPress ?? onClick;
  const isInteractive = !disabled && !loading;
  const shouldWrapLabel = wrapLabel || size === 'sheet';

  // Determine container and content colors
  let containerBg = 'transparent';
  let pressedBg: string | undefined;
  let contentColor = theme.colors.textPrimaryAccessible;
  let borderColor: string | undefined;

  if (variant === 'filled') {
    if (destructive) {
      containerBg = theme.colors.buttonDestructiveBg;
      contentColor = theme.colors.buttonDestructiveLabel;
      pressedBg = theme.isDark ? '#E3515A' : '#8E0F23';
    } else {
      // AX-01 exception preserved
      containerBg = theme.colors.buttonFilledBg;
      contentColor = theme.colors.buttonFilledLabel;
      pressedBg = theme.colors.buttonFilledBgPressed;
    }
  } else if (variant === 'tonal') {
    containerBg = theme.colors.secondaryContainer;
    contentColor = destructive
      ? theme.colors.textError
      : theme.colors.onSecondaryContainer;
    pressedBg = theme.isDark ? '#5044A5' : '#DCD5FF';
  } else if (variant === 'elevated') {
    containerBg = theme.colors.surfaceContainerLow;
    contentColor = destructive
      ? theme.colors.textError
      : theme.colors.textPrimaryAccessible;
    pressedBg = theme.colors.surfaceContainerHigh;
  } else if (variant === 'outlined') {
    borderColor = theme.colors.outlineVariant;
    contentColor = destructive
      ? theme.colors.textError
      : theme.colors.textPrimaryAccessible;
    pressedBg = theme.colors.surfaceContainerHigh;
  } else if (variant === 'text') {
    contentColor = destructive
      ? theme.colors.textError
      : theme.colors.textPrimaryAccessible;
    pressedBg = theme.colors.surfaceContainerLow;
  }

  // Size attributes
  let height: number = theme.components.buttonHeight; // 40
  let hitSlop = { top: 4, bottom: 4, left: 0, right: 0 };
  let paddingHorizontal: number =
    leadingIcon || trailingIcon
      ? theme.components.buttonPaddingXIcon
      : theme.components.buttonPaddingX;
  let textStyle = theme.typography.labelLarge;

  if (size === 'small') {
    height = 36;
    hitSlop = { top: 6, bottom: 6, left: 4, right: 4 };
    paddingHorizontal = theme.spacing.space16;
    textStyle = theme.typography.labelMedium;
  } else if (size === 'sheet') {
    height = theme.components.buttonHeightCta;
    hitSlop = { top: 0, bottom: 0, left: 0, right: 0 };
    paddingHorizontal = theme.components.buttonPaddingX;
  } else if (size === 'large') {
    height = theme.components.buttonHeightForm; // 56dp (matches textfieldHeight exception)
    hitSlop = { top: 0, bottom: 0, left: 0, right: 0 };
    paddingHorizontal = theme.components.buttonPaddingX;
    textStyle = theme.typography.labelLarge;
  }

  const accessibleLabel =
    ariaLabel || (typeof children === 'string' ? children : undefined);

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibleLabel}
      accessibilityState={{ disabled: !isInteractive, busy: loading }}
      disabled={!isInteractive}
      hitSlop={hitSlop}
      onPress={isInteractive ? handlePress : undefined}
      style={({ pressed }) => [
        styles.base,
        {
          height: shouldWrapLabel ? undefined : height,
          minHeight: shouldWrapLabel ? height : undefined,
          paddingVertical: shouldWrapLabel ? theme.spacing.space8 : undefined,
          paddingHorizontal,
          borderRadius: theme.components.buttonRadius,
          backgroundColor:
            pressed && pressedBg && isInteractive ? pressedBg : containerBg,
          borderColor: borderColor ?? 'transparent',
          borderWidth: 1,
          opacity: disabled ? 0.38 : 1,
        },
        variant === 'elevated' && {
          elevation: theme.elevation.level1,
        },
        fullWidth && styles.fullWidth,
        style,
      ]}
    >
      <View style={[styles.contentRow, shouldWrapLabel && { flexShrink: 1 }]}>
        {loading ? (
          <CircularProgress size={18} stroke={2.5} color={contentColor} />
        ) : (
          <>
            {leadingIcon && (
              <Icon
                name={leadingIcon}
                size={theme.components.buttonIconSize}
                color={contentColor}
                style={{ marginRight: theme.components.buttonIconGap }}
              />
            )}
            <Text
              style={[
                styles.label,
                shouldWrapLabel && { flexShrink: 1 },
                {
                  fontFamily: textStyle.fontFamily,
                  fontSize: textStyle.fontSize,
                  lineHeight: textStyle.lineHeight,
                  letterSpacing: textStyle.letterSpacing,
                  color: contentColor,
                },
              ]}
              numberOfLines={shouldWrapLabel ? undefined : 1}
              onTextLayout={onLabelTextLayout}
            >
              {children}
            </Text>
            {trailingIcon && (
              <Icon
                name={trailingIcon}
                size={theme.components.buttonIconSize}
                color={contentColor}
                style={{ marginLeft: theme.components.buttonIconGap }}
              />
            )}
          </>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  fullWidth: {
    width: '100%',
    alignSelf: 'stretch',
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    textAlign: 'center',
    includeFontPadding: false,
  },
});
