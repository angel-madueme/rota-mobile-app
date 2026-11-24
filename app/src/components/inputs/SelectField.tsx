/**
 * ROTA — SelectField Component
 * M3 exposed dropdown menu; searchable makes it an autocomplete.
 * Matches docs/design-system/components/inputs/SelectField.d.ts.
 * Requires visible label, searchable list, selected state, minimum 48dp touch targets,
 * and accessibility roles/labels.
 */

import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../../theme';
import { Icon } from '../core/Icon';
import { TextField } from './TextField';

export interface SelectOption {
  value: string;
  label: string;
  icon?: string;
}

export interface SelectFieldProps {
  label?: string;
  options: (string | SelectOption)[];
  value?: string;
  onChange?: (v: string) => void;
  variant?: 'outlined' | 'filled';
  leadingIcon?: string;
  supportingText?: string;
  error?: boolean | string | null;
  disabled?: boolean;
  searchable?: boolean;
  placeholder?: string;
  containerColor?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function SelectField({
  label,
  options = [],
  value,
  onChange,
  variant = 'outlined',
  leadingIcon,
  supportingText,
  error,
  disabled = false,
  searchable = false,
  placeholder,
  containerColor,
  style,
  testID,
}: SelectFieldProps): React.ReactElement | null {
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');

  // Normalize options into { value, label, icon? }
  const normalizedOptions = useMemo<SelectOption[]>(() => {
    return options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
  }, [options]);

  const selectedOption = useMemo(() => {
    return normalizedOptions.find((o) => o.value === value);
  }, [normalizedOptions, value]);

  // Filter list when searchable and query present
  const filteredList = useMemo(() => {
    if (!searchable || !q.trim()) return normalizedOptions;
    const lower = q.toLowerCase();
    return normalizedOptions.filter(
      (o) => o.label.toLowerCase().includes(lower) || o.value.toLowerCase().includes(lower),
    );
  }, [normalizedOptions, searchable, q]);

  const handleSelect = (val: string) => {
    onChange?.(val);
    setQ('');
    setOpen(false);
  };

  const handleToggle = () => {
    if (disabled) return;
    setOpen((prev) => {
      const next = !prev;
      if (!next) setQ('');
      return next;
    });
  };

  const inputValue = searchable && open ? q : selectedOption ? selectedOption.label : '';

  return (
    <View
      testID={testID}
      style={[styles.wrapper, { zIndex: open ? 100 : 1 }, style]}
    >
      <TextField
        testID={testID ? `${testID}-input` : undefined}
        variant={variant}
        label={label}
        leadingIcon={leadingIcon}
        supportingText={supportingText}
        error={error}
        disabled={disabled}
        readOnly={!searchable}
        value={inputValue}
        placeholder={placeholder}
        onChangeText={(text) => {
          setQ(text);
          if (!open) setOpen(true);
        }}
        onFocus={() => {
          if (searchable && !disabled) setOpen(true);
        }}
        trailingIcon={open ? 'arrow_drop_up' : 'arrow_drop_down'}
        onTrailingClick={handleToggle}
        trailingLabel={open ? 'Close options' : 'Show options'}
      />

      {/* Touch interceptor for non-searchable mode so clicking anywhere on the field opens dropdown */}
      {!searchable && !disabled && (
        <Pressable
          testID={testID ? `${testID}-trigger` : undefined}
          style={StyleSheet.absoluteFill}
          onPress={handleToggle}
          accessibilityRole="combobox"
          accessibilityLabel={label}
          accessibilityState={{ expanded: open }}
        />
      )}

      {open && (
        <View
          testID={testID ? `${testID}-dropdown` : undefined}
          style={[
            styles.dropdown,
            {
              backgroundColor: containerColor ?? theme.colors.surfaceContainer,
              borderColor: theme.colors.outlineVariant,
              borderRadius: theme.shape.medium, // 12dp
            },
          ]}
        >
          <ScrollView
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            style={styles.scrollList}
          >
            {filteredList.length === 0 ? (
              <View style={styles.emptyItem} testID={testID ? `${testID}-no-matches` : undefined}>
                <Text
                  style={[
                    styles.emptyText,
                    {
                      fontFamily: theme.typography.bodyMedium.fontFamily,
                      fontSize: theme.typography.bodyMedium.fontSize,
                      color: theme.colors.onSurfaceVariant,
                    },
                  ]}
                >
                  No matches for &ldquo;{q}&rdquo;
                </Text>
              </View>
            ) : (
              filteredList.map((item) => {
                const isSelected = item.value === value;
                return (
                  <Pressable
                    key={item.value}
                    testID={testID ? `${testID}-option-${item.value}` : undefined}
                    onPress={() => handleSelect(item.value)}
                    accessibilityRole="button"
                    accessibilityLabel={item.label}
                    accessibilityState={{ selected: isSelected }}
                    style={({ pressed }) => [
                      styles.optionItem,
                      {
                        backgroundColor: isSelected
                          ? theme.colors.secondaryContainer
                          : pressed
                          ? theme.colors.surfaceContainerHigh
                          : 'transparent',
                      },
                    ]}
                  >
                    {item.icon && (
                      <Icon
                        name={item.icon}
                        size={theme.spacing.iconSize}
                        color={
                          isSelected
                            ? theme.colors.onSecondaryContainer
                            : theme.colors.onSurfaceVariant
                        }
                        style={styles.optionIcon}
                      />
                    )}
                    <Text
                      style={[
                        styles.optionLabel,
                        {
                          fontFamily: theme.typography.bodyLarge.fontFamily,
                          fontSize: theme.typography.bodyLarge.fontSize,
                          color: isSelected
                            ? theme.colors.onSecondaryContainer
                            : theme.colors.onSurface,
                        },
                      ]}
                    >
                      {item.label}
                    </Text>
                    {isSelected && (
                      <Icon
                        name="check"
                        size={20}
                        color={theme.colors.onSecondaryContainer}
                        testID={testID ? `${testID}-check-${item.value}` : undefined}
                      />
                    )}
                  </Pressable>
                );
              })
            )}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'relative',
    width: '100%',
  },
  dropdown: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '100%',
    marginTop: 4,
    maxHeight: 260,
    borderWidth: 1,
    overflow: 'hidden',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
  },
  scrollList: {
    maxHeight: 260,
  },
  optionItem: {
    minHeight: 48, // Touch target requirement (minimum 48dp)
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  optionIcon: {
    marginRight: 12,
  },
  optionLabel: {
    flex: 1,
  },
  emptyItem: {
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  emptyText: {
    textAlign: 'center',
  },
});
