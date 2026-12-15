/**
 * ROTA — EmptyState Component
 * Empty / no-results / error-recovery / offline state display.
 * Matches docs/design-system/components/feedback/Skeleton.jsx (EmptyState).
 */

import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { Icon } from '../core/Icon';
import { useTheme } from '../../theme';

export interface EmptyStateProps {
  icon?: string;
  title: string;
  children?: React.ReactNode;
  actions?: React.ReactNode;
  tone?: 'neutral' | 'primary' | 'error';
  compact?: boolean;
  /** Opt-in high-contrast styling when rendered directly over GradientBackground wash */
  onGradient?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function EmptyState({
  icon = 'event_busy',
  title,
  children,
  actions,
  tone = 'neutral',
  compact = false,
  onGradient = false,
  style,
  testID,
}: EmptyStateProps): React.ReactElement | null {
  const { theme } = useTheme();

  // Tone colors for circle container and icon
  const toneMap = {
    neutral: {
      bg: onGradient ? theme.colors.cardSurface : theme.colors.surfaceContainerHigh,
      fg: theme.colors.onSurfaceVariant,
    },
    primary: {
      bg: theme.colors.primaryContainer,
      fg: theme.colors.onPrimaryContainer,
    },
    error: {
      bg: theme.colors.errorContainer,
      fg: theme.colors.onErrorContainer,
    },
  };

  const selectedTone = toneMap[tone];
  const circleSize = compact ? 56 : 72;
  const iconSize = compact ? 28 : 36;
  const titleStyle = compact
    ? theme.typography.titleMedium
    : theme.typography.titleLarge;

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        {
          paddingVertical: compact ? 24 : 48,
          paddingHorizontal: compact ? 16 : 24,
          gap: compact ? 8 : 12,
        },
        style,
      ]}
    >
      {/* Tonal circle icon */}
      <View
        testID={testID ? `${testID}-icon-circle` : undefined}
        style={[
          styles.circle,
          {
            width: circleSize,
            height: circleSize,
            borderRadius: circleSize / 2,
            backgroundColor: selectedTone.bg,
          },
        ]}
      >
        <Icon name={icon} size={iconSize} color={selectedTone.fg} />
      </View>

      {/* Title */}
      <Text
        style={[
          styles.title,
          {
            fontFamily: titleStyle.fontFamily,
            fontSize: titleStyle.fontSize,
            lineHeight: titleStyle.lineHeight,
            color: theme.colors.onSurface,
          },
        ]}
      >
        {title}
      </Text>

      {/* Children / Description */}
      {children && (
        <Text
          style={[
            styles.description,
            {
              fontFamily: theme.typography.bodyMedium.fontFamily,
              fontSize: theme.typography.bodyMedium.fontSize,
              lineHeight: theme.typography.bodyMedium.lineHeight,
              color: onGradient
                ? theme.colors.onPrimaryContainer
                : theme.colors.onSurfaceVariant,
            },
          ]}
        >
          {children}
        </Text>
      )}

      {/* Actions */}
      {actions && <View style={styles.actionsRow}>{actions}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  title: {
    textAlign: 'center',
    includeFontPadding: false,
  },
  description: {
    textAlign: 'center',
    maxWidth: 300,
    includeFontPadding: false,
  },
  actionsRow: {
    width: '100%',
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
});
