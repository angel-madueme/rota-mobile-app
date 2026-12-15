/**
 * ROTA - Shared Entry Screen Header
 * Matches the title position (insets.top + 72dp), typography, and contrast tokens
 * used on the first-run choice screen (/start), with an optional right-aligned 48dp circular close X button.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../../theme';
import { Icon } from '../../core/Icon';
import { useScreenInsets } from '../../layout/Screen';

export interface FirstRunHeaderProps {
  title: string;
  subtitle?: string;
  onClose?: () => void;
  closeDisabled?: boolean;
  closeTestID?: string;
  titleTestID?: string;
  subtitleTestID?: string;
}

export function FirstRunHeader({
  title,
  subtitle,
  onClose,
  closeDisabled = false,
  closeTestID,
  titleTestID,
  subtitleTestID,
}: FirstRunHeaderProps): React.ReactElement {
  const { theme } = useTheme();
  const insets = useScreenInsets();
  const topInset = insets.top ?? 0;

  return (
    <View
      style={{
        // Match /start vertical position (insets.top + 72dp):
        // With right X button: topInset + 16dp + 48dp button + 8dp gap = topInset + 72dp.
        // Without X button: topInset + 24dp + 48dp = topInset + 72dp.
        paddingTop: onClose
          ? topInset + theme.spacing.space16
          : topInset + theme.spacing.space24 + theme.spacing.space48,
        gap: theme.spacing.space8,
      }}
    >
      {onClose && (
        <View style={styles.closeRow}>
          <Pressable
            testID={closeTestID}
            accessibilityRole="button"
            accessibilityLabel="Close"
            disabled={closeDisabled}
            onPress={onClose}
            style={({ pressed }) => [
              styles.closeButton,
              {
                width: theme.spacing.touchTarget,
                height: theme.spacing.touchTarget,
                borderRadius: theme.shape.full,
                backgroundColor: pressed
                  ? theme.colors.surfaceContainerHigh
                  : theme.colors.cardSurface,
                borderColor: theme.colors.outlineVariant,
                opacity: closeDisabled ? 0.5 : 1,
              },
            ]}
          >
            <Icon name="close" size={theme.spacing.iconSize} color={theme.colors.onSurface} />
          </Pressable>
        </View>
      )}

      <View style={{ gap: theme.spacing.space8 }}>
        <Text
          testID={titleTestID}
          accessibilityRole="header"
          style={{
            fontFamily: theme.typography.headlineLarge.fontFamily,
            fontSize: theme.typography.headlineLarge.fontSize,
            lineHeight: theme.typography.headlineLarge.lineHeight,
            color: theme.colors.onBackground,
          }}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            testID={subtitleTestID}
            style={{
              fontFamily: theme.typography.bodyLarge.fontFamily,
              fontSize: theme.typography.bodyLarge.fontSize,
              lineHeight: theme.typography.bodyLarge.lineHeight,
              color: theme.colors.onPrimaryContainer,
            }}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  closeRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  closeButton: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
