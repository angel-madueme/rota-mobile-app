/**
 * ROTA — NavigationBar Component
 * Ported from docs/design-system/components/navigation/NavigationBar.d.ts & .jsx.
 * Compact M3 bottom navigation bar using active indicator pills and safe-area bottom insets.
 */

import React from 'react';
import { Pressable, Text, View, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../core/Icon';
import { useTheme } from '../../theme';

export interface NavigationBarItem {
  value: string;
  label: string;
  icon: string;
  badge?: number | true;
  testID?: string;
}

export interface NavigationBarProps {
  items: NavigationBarItem[];
  value: string;
  onChange?: (value: string) => void;
  testID?: string;
}

export function NavigationBar({
  items,
  value,
  onChange,
  testID,
}: NavigationBarProps): React.ReactElement {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      style={[
        styles.bar,
        {
          minHeight: theme.components.navBarHeight + insets.bottom,
          paddingBottom: Math.max(theme.spacing.space8, insets.bottom),
          paddingTop: theme.spacing.space8,
          backgroundColor: theme.colors.surfaceContainer,
          borderTopColor: theme.colors.outlineVariant,
        },
      ]}
    >
      {items.map((item) => {
        const active = item.value === value;
        const labelColor = active
          ? theme.colors.textPrimaryAccessible
          : theme.colors.onSurfaceVariant;
        const iconColor = active
          ? theme.colors.onPrimaryContainer
          : theme.colors.onSurfaceVariant;

        return (
          <Pressable
            key={item.value}
            testID={item.testID ?? `nav-tab-${item.value}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={
              item.badge && item.badge !== true
                ? `${item.label}, ${item.badge} new`
                : item.label
            }
            onPress={() => onChange?.(item.value)}
            style={({ pressed }) => [
              styles.item,
              {
                minHeight: 48,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            <View
              style={[
                styles.indicator,
                {
                  width: theme.components.navIndicatorWidth,
                  minHeight: theme.components.navIndicatorHeight,
                  borderRadius: theme.shape.full,
                  backgroundColor: active
                    ? theme.colors.primaryContainer
                    : 'transparent',
                },
              ]}
            >
              <Icon name={item.icon} size={24} fill={active} color={iconColor} />
            </View>
            <Text
              numberOfLines={1}
              style={[
                styles.label,
                {
                  fontFamily: theme.typography.labelMedium.fontFamily,
                  fontSize: theme.typography.labelMedium.fontSize,
                  lineHeight: theme.typography.labelMedium.lineHeight,
                  letterSpacing: theme.typography.labelMedium.letterSpacing,
                  color: labelColor,
                },
              ]}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderTopWidth: 1,
  },
  item: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  indicator: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  label: {
    textAlign: 'center',
  },
});
