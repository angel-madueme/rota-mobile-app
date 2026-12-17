/**
 * ROTA — Alert Component
 * Inline alert message with semantic tone styling.
 * Matches docs/design-system/components/feedback/Alert.d.ts.
 */

import React from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { Icon } from '../core/Icon';
import { useTheme } from '../../theme';

export interface AlertProps {
  tone?: 'success' | 'warning' | 'error' | 'info';
  title?: string;
  children?: React.ReactNode;
  action?: string;
  onAction?: () => void;
  onClose?: () => void;
  icon?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function Alert({
  tone = 'info',
  title,
  children,
  action,
  onAction,
  onClose,
  icon,
  style,
  testID,
}: AlertProps): React.ReactElement | null {
  const { theme } = useTheme();

  // Tone color mappings
  const toneConfigs = {
    success: {
      defaultIcon: 'check_circle',
      bg: theme.colors.successContainer,
      fg: theme.colors.onSuccessContainer,
      accent: theme.colors.textSuccess,
    },
    warning: {
      defaultIcon: 'warning',
      bg: theme.colors.warningContainer,
      fg: theme.colors.onWarningContainer,
      accent: theme.colors.textWarning,
    },
    error: {
      defaultIcon: 'error',
      bg: theme.colors.errorContainer,
      fg: theme.colors.onErrorContainer,
      accent: theme.colors.textError,
    },
    info: {
      defaultIcon: 'info',
      bg: theme.colors.infoContainer,
      fg: theme.colors.onInfoContainer,
      accent: theme.colors.textInfo,
    },
  };

  const config = toneConfigs[tone];
  const iconName = icon ?? config.defaultIcon;

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole={tone === 'error' || tone === 'warning' ? 'alert' : 'summary'}
      style={[
        styles.container,
        {
          backgroundColor: config.bg,
          borderRadius: theme.shape.medium, // 12dp
        },
        style,
      ]}
    >
      <Icon
        name={iconName}
        size={theme.spacing.iconSize}
        color={config.fg}
        style={styles.leadingIcon}
      />

      <View style={styles.bodyColumn}>
        {title && (
          <Text
            style={[
              styles.title,
              {
                fontFamily: theme.typography.labelLarge.fontFamily,
                fontSize: theme.typography.labelLarge.fontSize,
                lineHeight: theme.typography.labelLarge.lineHeight,
                color: config.fg,
              },
            ]}
          >
            {title}
          </Text>
        )}

        {children && (
          <Text
            style={[
              styles.message,
              {
                fontFamily: theme.typography.bodyMedium.fontFamily,
                fontSize: theme.typography.bodyMedium.fontSize,
                lineHeight: theme.typography.bodyMedium.lineHeight,
                color: config.fg,
              },
            ]}
          >
            {children}
          </Text>
        )}

        {action && onAction && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={action}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            onPress={onAction}
            style={styles.actionButton}
          >
            <Text
              style={[
                styles.actionText,
                {
                  fontFamily: theme.typography.labelLarge.fontFamily,
                  color: config.fg,
                },
              ]}
            >
              {action}
            </Text>
          </Pressable>
        )}
      </View>

      {onClose && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          onPress={onClose}
          style={styles.closeButton}
        >
          <Icon name="close" size={20} color={config.fg} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    padding: 12,
    alignItems: 'center',
    marginVertical: 4,
  },
  leadingIcon: {
    marginRight: 12,
  },
  bodyColumn: {
    flex: 1,
    justifyContent: 'center',
  },
  title: {
    fontWeight: '600',
    marginBottom: 2,
    includeFontPadding: false,
  },
  message: {
    includeFontPadding: false,
  },
  actionButton: {
    marginTop: 6,
    alignSelf: 'flex-start',
  },
  actionText: {
    textDecorationLine: 'underline',
    fontWeight: '600',
    includeFontPadding: false,
  },
  closeButton: {
    padding: 4,
    marginLeft: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
