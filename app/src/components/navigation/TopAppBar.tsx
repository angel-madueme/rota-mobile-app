/**
 * ROTA — TopAppBar Component
 * M3 top app bar (small · center · medium · large) incl. contextual-selection mode.
 * Matches docs/design-system/components/navigation/TopAppBar.d.ts.
 * Handles top safe-area inset as extra top padding, maintaining 64dp bar height.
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
import { useScreenInsets } from '../layout/Screen';
import { useTheme, componentTokens } from '../../theme';

/**
 * Standard M3 TopAppBar bar height (64dp) defined in design system component tokens.
 * Exported so screens without a TopAppBar (e.g. /login) can align their heading y-position
 * exactly with screens rendering a TopAppBar (e.g. /signup, /reset).
 */
export const TOP_APP_BAR_HEIGHT = componentTokens.topAppBarHeight;

export interface TopAppBarAction {
  icon: string;
  label: string;
  onClick?: () => void;
  onPress?: () => void;
}

export interface TopAppBarProps {
  title?: string;
  subtitle?: string;
  variant?: 'small' | 'center' | 'medium' | 'large';
  navIcon?: string | null;
  onNav?: () => void;
  navLabel?: string;
  navTestID?: string;
  actions?: TopAppBarAction[];
  scrolled?: boolean;
  selectionCount?: number;
  onClearSelection?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /**
   * Whether to include the top safe-area inset as extra top padding.
   * Defaults to true so the 64dp bar content sits below the status bar.
   */
  includeTopInset?: boolean;
}

export function TopAppBar({
  title,
  subtitle,
  variant = 'small',
  navIcon = 'arrow_back',
  onNav,
  navLabel = 'Back',
  navTestID,
  actions = [],
  scrolled = false,
  selectionCount,
  onClearSelection,
  style,
  testID,
  includeTopInset = true,
}: TopAppBarProps): React.ReactElement | null {
  const { theme } = useTheme();
  const insets = useScreenInsets();
  const topInset = includeTopInset ? (insets.top ?? 0) : 0;
  const isSelectionMode = typeof selectionCount === 'number' && selectionCount > 0;
  const hasSubtitle = Boolean(subtitle && !isSelectionMode);
  // Two-line bars need 80dp (28dp title + 16dp subtitle + 18dp top and bottom padding)
  // so the title starts 18dp below the status bar, matching single-line 64dp bars.
  const barHeight = hasSubtitle ? theme.spacing.space80 : theme.components.topAppBarHeight;

  const backgroundColor = isSelectionMode
    ? theme.colors.surfaceContainerHighest
    : scrolled
    ? theme.colors.surfaceContainer
    : theme.colors.surface;

  return (
    <View
      testID={testID}
      accessibilityRole="header"
      style={[
        styles.container,
        {
          height: barHeight + topInset,
          paddingTop: topInset,
          backgroundColor,
          elevation: scrolled ? theme.elevation.level1 : theme.elevation.level0,
        },
        style,
      ]}
    >
      <View style={[styles.row, { height: barHeight }]}>
        {/* Nav button or Clear Selection button */}
        {isSelectionMode ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear selection"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            onPress={onClearSelection}
            style={styles.iconButton}
          >
            <Icon
              name="close"
              size={theme.spacing.iconSize}
              color={theme.colors.onSurface}
            />
          </Pressable>
        ) : navIcon && onNav ? (
          <Pressable
            testID={navTestID ?? 'top-app-bar-back-button'}
            accessibilityRole="button"
            accessibilityLabel={navLabel}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            onPress={onNav}
            style={styles.iconButton}
          >
            <Icon
              name={navIcon}
              size={theme.spacing.iconSize}
              color={theme.colors.onSurface}
            />
          </Pressable>
        ) : null}

        {/* Title & subtitle container */}
        <View
          style={[
            styles.titleContainer,
            variant === 'center' && styles.titleCentered,
          ]}
        >
          {(isSelectionMode || Boolean(title)) && (
            <Text
              numberOfLines={1}
              style={[
                styles.titleText,
                {
                  fontFamily: theme.typography.titleLarge.fontFamily,
                  fontSize: theme.typography.titleLarge.fontSize,
                  lineHeight: theme.typography.titleLarge.lineHeight,
                  color: theme.colors.onSurface,
                },
              ]}
            >
              {isSelectionMode ? `${selectionCount} selected` : title}
            </Text>
          )}
          {subtitle && !isSelectionMode && (
            <Text
              numberOfLines={1}
              style={[
                styles.subtitleText,
                {
                  fontFamily: theme.typography.bodySmall.fontFamily,
                  fontSize: theme.typography.bodySmall.fontSize,
                  lineHeight: theme.typography.bodySmall.lineHeight,
                  color: theme.colors.onSurfaceVariant,
                },
              ]}
            >
              {subtitle}
            </Text>
          )}
        </View>

        {/* Action icons */}
        <View style={styles.actionsContainer}>
          {actions.map((action, index) => {
            const handleAction = action.onPress ?? action.onClick;
            return (
              <Pressable
                key={index}
                accessibilityRole="button"
                accessibilityLabel={action.label}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                onPress={handleAction}
                style={styles.iconButton}
              >
                <Icon
                  name={action.icon}
                  size={theme.spacing.iconSize}
                  color={theme.colors.onSurfaceVariant}
                />
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleContainer: {
    flex: 1,
    marginHorizontal: 8,
    justifyContent: 'center',
  },
  titleCentered: {
    alignItems: 'center',
  },
  titleText: {
    includeFontPadding: false,
  },
  subtitleText: {
    includeFontPadding: false,
  },
  actionsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
