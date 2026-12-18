/**
 * ROTA — ListItem & Divider Components
 * Ported from docs/design-system/components/containment/ListItem.d.ts & .jsx.
 * Uses minHeight so rows grow gracefully under large Android font scaling.
 */

import React from 'react';
import {
  Pressable,
  Text,
  View,
  StyleSheet,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { Icon } from '../core/Icon';
import { useTheme } from '../../theme';

export interface ListItemProps {
  headline: React.ReactNode;
  supporting?: React.ReactNode;
  overline?: string;
  leadingIcon?: string;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  trailingIcon?: string;
  onPress?: () => void;
  onClick?: () => void;
  selected?: boolean;
  disabled?: boolean;
  lines?: 1 | 2 | 3;
  divider?: boolean;
  headlineNumberOfLines?: number;
  supportingNumberOfLines?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  testID?: string;
}

export function ListItem({
  headline,
  supporting,
  overline,
  leadingIcon,
  leading,
  trailing,
  trailingIcon,
  onPress,
  onClick,
  selected,
  disabled = false,
  lines,
  divider = false,
  headlineNumberOfLines,
  supportingNumberOfLines,
  style,
  accessibilityLabel,
  testID,
}: ListItemProps): React.ReactElement {
  const { theme } = useTheme();
  const isSelected = Boolean(selected);
  const handlePress = onPress ?? onClick;
  const interactive = Boolean(handlePress) && !disabled;

  const lineCount = lines ?? (overline && supporting ? 3 : supporting ? 2 : 1);
  const minHeight =
    lineCount === 3
      ? theme.components.listItemHeight3
      : lineCount === 2
        ? theme.components.listItemHeight2
        : theme.components.listItemHeight1;

  const content = (
    <>
      {leadingIcon ? (
        <Icon name={leadingIcon} size={24} color={theme.colors.onSurfaceVariant} />
      ) : null}
      {leading}

      <View style={styles.textCol}>
        {overline ? (
          <Text
            style={{
              fontFamily: theme.typography.labelMedium.fontFamily,
              fontSize: theme.typography.labelMedium.fontSize,
              lineHeight: theme.typography.labelMedium.lineHeight,
              letterSpacing: theme.typography.labelMedium.letterSpacing,
              color: theme.colors.onSurfaceVariant,
            }}
          >
            {overline}
          </Text>
        ) : null}

        {typeof headline === 'string' || typeof headline === 'number' ? (
          <Text
            numberOfLines={headlineNumberOfLines}
            style={{
              fontFamily: theme.typography.bodyLarge.fontFamily,
              fontSize: theme.typography.bodyLarge.fontSize,
              lineHeight: theme.typography.bodyLarge.lineHeight,
              letterSpacing: theme.typography.bodyLarge.letterSpacing,
              color: theme.colors.onSurface,
              flexShrink: 1,
            }}
          >
            {headline}
          </Text>
        ) : (
          headline
        )}

        {supporting !== undefined && supporting !== null ? (
          typeof supporting === 'string' || typeof supporting === 'number' ? (
            <Text
              numberOfLines={supportingNumberOfLines}
              style={{
                fontFamily: theme.typography.bodyMedium.fontFamily,
                fontSize: theme.typography.bodyMedium.fontSize,
                lineHeight: theme.typography.bodyMedium.lineHeight,
                letterSpacing: theme.typography.bodyMedium.letterSpacing,
                color: theme.colors.onSurfaceVariant,
                flexShrink: 1,
              }}
            >
              {supporting}
            </Text>
          ) : (
            supporting
          )
        ) : null}
      </View>

      {typeof trailing === 'string' || typeof trailing === 'number' ? (
        <Text
          style={{
            fontFamily: theme.typography.labelSmall.fontFamily,
            fontSize: theme.typography.labelSmall.fontSize,
            lineHeight: theme.typography.labelSmall.lineHeight,
            letterSpacing: theme.typography.labelSmall.letterSpacing,
            color: theme.colors.onSurfaceVariant,
            fontVariant: ['tabular-nums'],
          }}
        >
          {trailing}
        </Text>
      ) : trailing !== undefined && trailing !== null ? (
        <View testID={testID ? `${testID}-trailing` : undefined} style={styles.trailing}>
          {trailing}
        </View>
      ) : null}

      {trailingIcon ? (
        <Icon name={trailingIcon} size={24} color={theme.colors.onSurfaceVariant} />
      ) : null}
    </>
  );

  const rowStyle: StyleProp<ViewStyle> = [
    styles.row,
    {
      minHeight,
      paddingVertical: lineCount === 3 ? 12 : 10,
      paddingHorizontal: theme.spacing.space16,
      gap: theme.spacing.space16,
      backgroundColor: isSelected ? theme.colors.secondaryContainer : 'transparent',
      borderBottomWidth: divider ? 1 : 0,
      borderBottomColor: theme.colors.outlineVariant,
      opacity: disabled ? 0.38 : 1,
    },
    style,
  ];

  const rowAccessibilityState =
    selected !== undefined || disabled
      ? {
          ...(selected !== undefined ? { selected: isSelected } : {}),
          ...(disabled ? { disabled: true } : {}),
        }
      : undefined;

  if (interactive) {
    return (
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={rowAccessibilityState}
        onPress={handlePress}
        style={({ pressed }) => [
          rowStyle,
          pressed ? { backgroundColor: theme.colors.surfaceContainerHigh } : undefined,
        ]}
      >
        {content}
      </Pressable>
    );
  }

  return (
    <View
      testID={testID}
      accessibilityState={rowAccessibilityState}
      style={rowStyle}
    >
      {content}
    </View>
  );
}

export interface DividerProps {
  inset?: 'none' | 'start' | 'middle';
  vertical?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Divider({
  inset = 'none',
  vertical = false,
  style,
}: DividerProps): React.ReactElement {
  const { theme } = useTheme();

  if (vertical) {
    return (
      <View
        style={[
          styles.verticalDivider,
          { backgroundColor: theme.colors.outlineVariant },
          style,
        ]}
      />
    );
  }

  return (
    <View
      style={[
        styles.horizontalDivider,
        {
          backgroundColor: theme.colors.outlineVariant,
          marginLeft: inset === 'none' ? 0 : theme.spacing.space16,
          marginRight: inset === 'middle' ? theme.spacing.space16 : 0,
        },
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
  },
  textCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  trailing: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  horizontalDivider: {
    height: 1,
    width: '100%',
  },
  verticalDivider: {
    width: 1,
    alignSelf: 'stretch',
  },
});
