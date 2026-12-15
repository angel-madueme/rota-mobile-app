/**
 * ROTA — TextField Component
 * M3 text field (outlined · filled) for all Rota form inputs.
 * Matches docs/design-system/components/inputs/TextField.d.ts.
 * Preserves AX-02 exception, includes password show/hide toggle, and requires visible labels.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TextInputProps,
  Pressable,
  StyleSheet,
  StyleProp,
  ViewStyle,
  KeyboardTypeOptions,
  InputModeOptions,
} from 'react-native';
import { Icon } from '../core/Icon';
import { useTheme } from '../../theme';

export interface TextFieldProps {
  variant?: 'outlined' | 'filled';
  label?: string;
  value?: string;
  defaultValue?: string;
  onChangeText?: (text: string) => void;
  onChange?: (v: string, e?: unknown) => void;
  placeholder?: string;
  type?: string;
  inputMode?: InputModeOptions;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  autoComplete?: TextInputProps['autoComplete'];
  textContentType?: TextInputProps['textContentType'];
  secureTextEntry?: boolean;
  leadingIcon?: string;
  trailingIcon?: string;
  onTrailingClick?: () => void;
  trailingLabel?: string;
  prefix?: string;
  suffix?: string;
  supportingText?: string;
  error?: boolean | string | null;
  maxLength?: number;
  showCounter?: boolean;
  required?: boolean;
  optional?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  multiline?: boolean;
  numberOfLines?: number;
  rows?: number;
  autoFocus?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  /** Opt-in high-contrast color (onPrimaryContainer) for text outside the input box over GradientBackground */
  onGradient?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function TextField({
  variant = 'outlined',
  label,
  value,
  defaultValue,
  onChangeText,
  onChange,
  placeholder,
  type = 'text',
  inputMode,
  keyboardType,
  autoCapitalize,
  autoComplete,
  textContentType,
  secureTextEntry,
  leadingIcon,
  trailingIcon,
  onTrailingClick,
  trailingLabel,
  prefix,
  suffix,
  supportingText,
  error,
  maxLength,
  showCounter = false,
  required = false,
  optional = false,
  disabled = false,
  readOnly = false,
  multiline = false,
  numberOfLines,
  rows,
  autoFocus = false,
  onFocus,
  onBlur,
  onGradient = false,
  style,
  testID,
}: TextFieldProps): React.ReactElement | null {
  const { theme } = useTheme();
  const [isFocused, setIsFocused] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const isPassword = type === 'password';
  const effectiveSecure = isPassword ? !showPassword : (secureTextEntry ?? false);

  const isError = Boolean(error);
  const errorMessage = typeof error === 'string' ? error : undefined;

  const handleChange = (text: string) => {
    onChangeText?.(text);
    onChange?.(text);
  };

  const restingOuterTextColor = onGradient
    ? theme.colors.onPrimaryContainer
    : theme.colors.onSurfaceVariant;

  // Determine border and label colors
  let borderColor = theme.colors.outlineVariant; // AX-02 resting border
  let borderWidth = 1;
  let labelColor = restingOuterTextColor;

  if (isError) {
    borderColor = theme.colors.error;
    borderWidth = 2;
    labelColor = theme.colors.textError;
  } else if (isFocused) {
    borderColor = theme.colors.textPrimaryAccessible;
    borderWidth = 2;
    labelColor = theme.colors.textPrimaryAccessible;
  }

  const containerBg = readOnly
    ? theme.colors.surfaceContainerLow
    : variant === 'filled'
    ? theme.colors.surfaceContainerHigh
    : theme.colors.surface;

  // Auto-keyboard type based on type
  let resolvedKeyboardType: KeyboardTypeOptions = keyboardType ?? 'default';
  if (type === 'email') resolvedKeyboardType = 'email-address';
  if (type === 'tel') resolvedKeyboardType = 'phone-pad';
  if (type === 'number') resolvedKeyboardType = 'numeric';

  const charCount = (value ?? defaultValue ?? '').length;

  return (
    <View style={[styles.wrapper, style]}>
      {/* Visible Label (AX-02 requirement) */}
      {label && (
        <View style={styles.labelRow}>
          <Text
            style={[
              styles.label,
              {
                fontFamily: theme.typography.labelMedium.fontFamily,
                fontSize: theme.typography.labelMedium.fontSize,
                lineHeight: theme.typography.labelMedium.lineHeight,
                color: labelColor,
              },
            ]}
          >
            {label}
            {required && <Text style={{ color: theme.colors.textError }}> *</Text>}
            {optional && (
              <Text style={{ color: restingOuterTextColor }}> (optional)</Text>
            )}
          </Text>
        </View>
      )}

      {/* Input container */}
      <View
        style={[
          styles.container,
          {
            minHeight: theme.components.textfieldHeight, // 56dp
            borderRadius: theme.components.textfieldRadius, // 12dp
            backgroundColor: containerBg,
            borderColor,
            borderWidth,
            paddingHorizontal: theme.components.textfieldPaddingX, // 16dp
            opacity: disabled ? 0.38 : 1,
          },
        ]}
      >
        {leadingIcon && (
          <Icon
            name={leadingIcon}
            size={theme.spacing.iconSize}
            color={
              isError
                ? theme.colors.textError
                : isFocused
                ? theme.colors.textPrimaryAccessible
                : theme.colors.onSurfaceVariant
            }
            style={{ marginRight: theme.components.textfieldIconGap }}
          />
        )}

        {prefix && (
          <Text
            style={[
              styles.prefixSuffix,
              {
                fontFamily: theme.typography.bodyLarge.fontFamily,
                color: theme.colors.onSurfaceVariant,
              },
            ]}
          >
            {prefix}
          </Text>
        )}

        <TextInput
          testID={testID}
          value={value}
          defaultValue={defaultValue}
          onChangeText={handleChange}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.onSurfaceVariant}
          secureTextEntry={effectiveSecure}
          editable={!disabled && !readOnly}
          autoFocus={autoFocus}
          multiline={multiline}
          numberOfLines={numberOfLines ?? rows}
          maxLength={maxLength}
          inputMode={inputMode}
          keyboardType={resolvedKeyboardType}
          autoCapitalize={autoCapitalize ?? (type === 'email' || isPassword ? 'none' : undefined)}
          autoComplete={autoComplete ?? (type === 'email' ? 'email' : isPassword ? 'current-password' : undefined)}
          textContentType={textContentType ?? (type === 'email' ? 'emailAddress' : isPassword ? 'password' : undefined)}
          aria-invalid={isError}
          accessibilityLabel={label}
          onFocus={() => {
            setIsFocused(true);
            onFocus?.();
          }}
          onBlur={() => {
            setIsFocused(false);
            onBlur?.();
          }}
          style={[
            styles.input,
            {
              fontFamily: theme.typography.bodyLarge.fontFamily,
              fontSize: theme.typography.bodyLarge.fontSize,
              lineHeight: theme.typography.bodyLarge.lineHeight,
              color: theme.colors.onSurface,
            },
          ]}
        />

        {suffix && (
          <Text
            style={[
              styles.prefixSuffix,
              {
                fontFamily: theme.typography.bodyLarge.fontFamily,
                color: theme.colors.onSurfaceVariant,
              },
            ]}
          >
            {suffix}
          </Text>
        )}

        {/* Password toggle icon */}
        {isPassword && (
          <Pressable
            testID={testID ? `${testID}-toggle-password` : undefined}
            accessibilityRole="button"
            accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            onPress={() => setShowPassword((prev) => !prev)}
            style={styles.trailingAction}
          >
            <Icon
              name={showPassword ? 'visibility_off' : 'visibility'}
              size={theme.spacing.iconSize}
              color={theme.colors.onSurfaceVariant}
            />
          </Pressable>
        )}

        {/* Custom trailing icon */}
        {!isPassword && trailingIcon && (
          <Pressable
            testID={testID ? `${testID}-trailing-icon` : undefined}
            accessibilityRole="button"
            accessibilityLabel={trailingLabel ?? 'Action'}
            disabled={!onTrailingClick}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            onPress={onTrailingClick}
            style={styles.trailingAction}
          >
            <Icon
              name={trailingIcon}
              size={theme.spacing.iconSize}
              color={theme.colors.onSurfaceVariant}
            />
          </Pressable>
        )}
      </View>

      {/* Helper and error text row */}
      {(errorMessage || supportingText || (maxLength && showCounter)) && (
        <View style={styles.footerRow}>
          <Text
            accessibilityRole={isError ? 'alert' : undefined}
            accessibilityLiveRegion={isError ? 'polite' : undefined}
            aria-live={isError ? 'polite' : undefined}
            style={[
              styles.supportingText,
              {
                fontFamily: theme.typography.bodySmall.fontFamily,
                fontSize: theme.typography.bodySmall.fontSize,
                lineHeight: theme.typography.bodySmall.lineHeight,
                color: isError
                  ? theme.colors.textError
                  : restingOuterTextColor,
              },
            ]}
          >
            {errorMessage ?? supportingText}
          </Text>

          {maxLength && showCounter && (
            <Text
              style={[
                styles.counterText,
                {
                  fontFamily: theme.typography.bodySmall.fontFamily,
                  fontSize: theme.typography.bodySmall.fontSize,
                  lineHeight: theme.typography.bodySmall.lineHeight,
                  color: restingOuterTextColor,
                },
              ]}
            >
              {charCount}/{maxLength}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    marginVertical: 4,
  },
  labelRow: {
    marginBottom: 4,
  },
  label: {
    includeFontPadding: false,
  },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  input: {
    flex: 1,
    paddingVertical: 12,
    includeFontPadding: false,
  },
  prefixSuffix: {
    marginHorizontal: 4,
    includeFontPadding: false,
  },
  trailingAction: {
    padding: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
    paddingHorizontal: 4,
  },
  supportingText: {
    flex: 1,
    includeFontPadding: false,
  },
  counterText: {
    marginLeft: 8,
    includeFontPadding: false,
  },
});
