/**
 * ROTA — Screen Component & useScreenInsets Hook
 * Reusable layout wrapper providing theme background, theme-driven status bar
 * icon style (light icons on dark, dark icons on light), and safe-area insets.
 */

import React, { useContext } from 'react';
import {
  View,
  ScrollView,
  StyleSheet,
  StyleProp,
  ViewStyle,
  ScrollViewProps,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaInsetsContext, EdgeInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme';

const DEFAULT_INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * Returns active safe-area insets, gracefully falling back to zero insets
 * when rendered outside a SafeAreaProvider (e.g. in standalone unit tests).
 */
export function useScreenInsets(): EdgeInsets {
  const insets = useContext(SafeAreaInsetsContext);
  return insets ?? DEFAULT_INSETS;
}

export interface ScreenProps {
  children?: React.ReactNode;
  /**
   * Optional TopAppBar to render fixed at the top, outside of any scroll container.
   * TopAppBar internally applies the top safe-area inset as extra top padding.
   */
  topAppBar?: React.ReactNode;
  /**
   * If true, wraps children in a ScrollView whose contentContainerStyle automatically
   * includes the bottom safe-area inset so content is never hidden behind the navigation bar.
   */
  scrollable?: boolean;
  /** Additional style for the outer screen container */
  style?: StyleProp<ViewStyle>;
  /** Content container style for ScrollView (when scrollable is true) */
  contentContainerStyle?: StyleProp<ViewStyle>;
  /** Whether to include the bottom safe-area inset in padding. Defaults to true. */
  includeBottomInset?: boolean;
  /** Base bottom padding before the bottom safe-area inset is added. Defaults to 24. */
  baseBottomPadding?: number;
  testID?: string;
  scrollViewProps?: Omit<ScrollViewProps, 'contentContainerStyle'>;
}

export function Screen({
  children,
  topAppBar,
  scrollable = false,
  style,
  contentContainerStyle,
  includeBottomInset = true,
  baseBottomPadding,
  testID,
  scrollViewProps,
}: ScreenProps): React.ReactElement {
  const { theme, isDark } = useTheme();
  const insets = useScreenInsets();

  const bottomInset = includeBottomInset ? insets.bottom : 0;
  const bottomPadding = (baseBottomPadding ?? theme.spacing.screenPadding) + bottomInset;

  return (
    <View
      testID={testID}
      style={[
        styles.root,
        { backgroundColor: theme.colors.background },
        style,
      ]}
    >
      {/* Set status bar icon style from active theme: light on dark, dark on light */}
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {topAppBar}
      {scrollable ? (
        <ScrollView
          {...scrollViewProps}
          contentContainerStyle={[
            contentContainerStyle,
            { paddingBottom: bottomPadding },
          ]}
        >
          {children}
        </ScrollView>
      ) : (
        <View
          style={[
            styles.content,
            includeBottomInset && { paddingBottom: bottomInset },
          ]}
        >
          {children}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
});
