/**
 * ROTA — Snackbar Component
 * Ported from docs/design-system/components/feedback/Snackbar.d.ts & .jsx.
 * Wrapping-safe confirmation toast on inverse surface with optional action and close button.
 */

import React, { useEffect } from 'react';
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

export interface SnackbarProps {
  open?: boolean;
  message: string;
  action?: string;
  onAction?: () => void;
  onClose?: () => void;
  durationMs?: number | null;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function Snackbar({
  open = true,
  message,
  action,
  onAction,
  onClose,
  durationMs = 5000,
  style,
  testID,
}: SnackbarProps): React.ReactElement | null {
  const { theme } = useTheme();

  useEffect(() => {
    if (!open || !onClose || !durationMs || durationMs <= 0) {
      return;
    }
    const timer = setTimeout(() => {
      onClose();
    }, durationMs);
    return () => {
      clearTimeout(timer);
    };
  }, [open, onClose, durationMs, message]);

  if (!open) {
    return null;
  }

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.overlayWrap,
        {
          paddingHorizontal: theme.spacing.screenPadding,
          bottom: theme.spacing.space16,
        },
      ]}
    >
      <View
        testID={testID}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={[
          styles.container,
          {
            minHeight: 48,
            borderRadius: theme.components.snackbarRadius,
            backgroundColor: theme.colors.inverseSurface,
          },
          style,
        ]}
      >
        <Text
          style={[
            styles.message,
            {
              fontFamily: theme.typography.bodyMedium.fontFamily,
              fontSize: theme.typography.bodyMedium.fontSize,
              lineHeight: theme.typography.bodyMedium.lineHeight,
              letterSpacing: theme.typography.bodyMedium.letterSpacing,
              color: theme.colors.inverseOnSurface,
              includeFontPadding: false,
              textAlignVertical: 'center',
            },
          ]}
        >
          {message}
        </Text>

        {action ? (
          <Pressable
            accessibilityRole="button"
            onPress={onAction}
            style={styles.actionBtn}
          >
            <Text
              style={{
                fontFamily: theme.typography.labelLarge.fontFamily,
                fontSize: theme.typography.labelLarge.fontSize,
                lineHeight: theme.typography.labelLarge.lineHeight,
                color: theme.colors.inversePrimary,
              }}
            >
              {action}
            </Text>
          </Pressable>
        ) : null}

        {onClose ? (
          <Pressable
            testID={testID ? `${testID}-close` : 'snackbar-close'}
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
            onPress={onClose}
            style={styles.closeBtn}
          >
            <Icon name="close" size={20} color={theme.colors.inverseOnSurface} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlayWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 20,
    elevation: 6,
  },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 16,
    paddingRight: 4,
    paddingVertical: 8,
    gap: 8,
    elevation: 6,
    maxWidth: 560,
    width: '100%',
  },
  message: {
    flex: 1,
    flexShrink: 1,
    paddingVertical: 4,
  },
  actionBtn: {
    minHeight: 48,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtn: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
