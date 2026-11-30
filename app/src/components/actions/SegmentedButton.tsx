/**
 * ROTA — SegmentedButton Component
 * Ported from docs/design-system/components/actions/SegmentedButton.d.ts & .jsx,
 * with owner-approved 1 dp `outlineVariant` outer stroke and divider, `surface` unselected fill
 * matching TextField, and segment fills clipped inside the stroke.
 * Ensures >= 48dp touch height for compact single-select or multi-select toggles.
 */

import React from 'react';
import { Pressable, Text, View, StyleSheet } from 'react-native';
import { Icon } from '../core/Icon';
import { useTheme } from '../../theme';

export interface SegmentedOption {
  value: string;
  label: string;
  icon?: string;
  disabled?: boolean;
  testID?: string;
}

export interface SegmentedButtonProps {
  options: SegmentedOption[];
  value: string | string[];
  onChange?: (value: string) => void;
  ariaLabel?: string;
  testID?: string;
}

export function SegmentedButton({
  options,
  value,
  onChange,
  ariaLabel,
  testID,
}: SegmentedButtonProps): React.ReactElement {
  const { theme } = useTheme();
  const isSelected = (optValue: string) =>
    Array.isArray(value) ? value.includes(optValue) : value === optValue;

  return (
    <View
      testID={testID}
      accessibilityRole="radiogroup"
      accessibilityLabel={ariaLabel}
      style={[
        styles.group,
        {
          minHeight: Math.max(48, theme.components.segmentedHeight),
          borderRadius: theme.shape.full,
          borderColor: theme.colors.outlineVariant,
        },
      ]}
    >
      {options.map((opt, idx) => {
        const selected = isSelected(opt.value);
        const first = idx === 0;
        const last = idx === options.length - 1;
        const fg = opt.disabled
          ? theme.colors.onSurfaceVariant
          : selected
            ? theme.colors.onSecondaryContainer
            : theme.colors.onSurface;

        return (
          <React.Fragment key={opt.value}>
            {idx > 0 ? (
              <View
                testID={
                  testID ? `${testID}-divider-${idx}` : `segmented-divider-${idx}`
                }
                style={[
                  styles.divider,
                  { backgroundColor: theme.colors.outlineVariant },
                ]}
              />
            ) : null}
            <Pressable
              testID={opt.testID ?? `segment-${opt.value}`}
              accessibilityRole="radio"
              accessibilityState={{
                checked: selected,
                disabled: Boolean(opt.disabled),
              }}
              disabled={opt.disabled}
              onPress={() => onChange?.(opt.value)}
              style={({ pressed }) => [
                styles.segment,
                {
                  minHeight: Math.max(48, theme.components.segmentedHeight),
                  borderTopLeftRadius: first ? theme.shape.full : 0,
                  borderBottomLeftRadius: first ? theme.shape.full : 0,
                  borderTopRightRadius: last ? theme.shape.full : 0,
                  borderBottomRightRadius: last ? theme.shape.full : 0,
                  backgroundColor: selected
                    ? theme.colors.secondaryContainer
                    : pressed
                      ? theme.colors.surfaceContainerHigh
                      : theme.colors.surface,
                  opacity: opt.disabled ? 0.38 : 1,
                },
              ]}
            >
              {selected ? (
                <Icon name="check" size={theme.components.buttonIconSize} color={fg} />
              ) : opt.icon ? (
                <Icon name={opt.icon} size={theme.components.buttonIconSize} color={fg} />
              ) : null}
              <Text
                numberOfLines={1}
                style={{
                  fontFamily: theme.typography.labelLarge.fontFamily,
                  fontSize: theme.typography.labelLarge.fontSize,
                  lineHeight: theme.typography.labelLarge.lineHeight,
                  letterSpacing: theme.typography.labelLarge.letterSpacing,
                  color: fg,
                }}
              >
                {opt.label}
              </Text>
            </Pressable>
          </React.Fragment>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    flexDirection: 'row',
    width: '100%',
    borderWidth: 1,
    overflow: 'hidden',
  },
  divider: {
    width: 1,
    alignSelf: 'stretch',
  },
  segment: {
    flex: 1,
    minWidth: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 0,
  },
});
