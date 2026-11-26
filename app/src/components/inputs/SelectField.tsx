/**
 * ROTA — SelectField Component
 * M3 exposed dropdown menu; searchable makes it an autocomplete.
 * Renders the open list in normal layout flow capped at 6 rows (min 3 rows when space is constrained),
 * enforces 48dp minimum touch targets that scale with font size, and scrolls into view above the keyboard.
 */

import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  PixelRatio,
  Keyboard,
  StyleSheet,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../../theme';
import { Icon } from '../core/Icon';
import { TextField } from './TextField';
import { useKeyboardAware } from '../core/KeyboardAwareScreen';

export interface SelectOption {
  value: string;
  label: string;
  icon?: string;
  keywords?: string[];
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

const MAX_VISIBLE_ROWS = 6;
const MIN_VISIBLE_ROWS = 3;
const DROPDOWN_BORDER_ALLOWANCE = 2;

function normalizeTokens(input: string): string[] {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function fieldMatchesTokens(fieldText: string, queryTokens: string[]): boolean {
  const words = normalizeTokens(fieldText);
  if (queryTokens.length === 0 || words.length < queryTokens.length) return false;
  for (let i = 0; i <= words.length - queryTokens.length; i++) {
    let matched = true;
    for (let j = 0; j < queryTokens.length; j++) {
      if (!words[i + j].startsWith(queryTokens[j])) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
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
  const { ensureDropdownVisible, setDropdownOpen, keyboardHeight } = useKeyboardAware();

  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [textFieldHeight, setTextFieldHeight] = useState(76);
  const [measuredRowHeight, setMeasuredRowHeight] = useState<number | null>(null);

  const estimatedRowHeight = Math.max(
    48,
    Math.round(theme.typography.bodyLarge.lineHeight * PixelRatio.getFontScale() + 24),
  );
  const rowHeight = Math.max(48, measuredRowHeight ?? estimatedRowHeight);

  const maxRowsHeight = rowHeight * MAX_VISIBLE_ROWS + DROPDOWN_BORDER_ALLOWANCE;
  const minRowsHeight = rowHeight * MIN_VISIBLE_ROWS + DROPDOWN_BORDER_ALLOWANCE;

  const [cappedHeight, setCappedHeight] = useState<number | null>(null);

  const wrapperRef = useRef<React.ElementRef<typeof View>>(null);
  const innerScrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const hasScrolledToSelectedRef = useRef(false);

  // Normalize options into { value, label, icon?, keywords? }
  const normalizedOptions = useMemo<SelectOption[]>(() => {
    return options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
  }, [options]);

  const selectedOption = useMemo(() => {
    return normalizedOptions.find((o) => o.value === value);
  }, [normalizedOptions, value]);

  // Filter list when searchable and query present (case/accent-insensitive word-start matching)
  const filteredList = useMemo(() => {
    const trimmed = q.trim();
    if (!searchable || !trimmed) return normalizedOptions;
    const queryTokens = normalizeTokens(trimmed);
    if (queryTokens.length === 0) return [];
    return normalizedOptions.filter((o) => {
      if (fieldMatchesTokens(o.label, queryTokens)) return true;
      if (fieldMatchesTokens(o.value, queryTokens)) return true;
      if (o.keywords?.some((kw) => fieldMatchesTokens(kw, queryTokens))) return true;
      return false;
    });
  }, [normalizedOptions, searchable, q]);

  const desiredRowsHeight =
    filteredList.length === 0
      ? rowHeight + DROPDOWN_BORDER_ALLOWANCE
      : Math.min(filteredList.length, MAX_VISIBLE_ROWS) * rowHeight + DROPDOWN_BORDER_ALLOWANCE;

  // Notify KeyboardAwareScreen of open state & scroll just enough for the open list
  useEffect(() => {
    setDropdownOpen(open);
    if (!open) {
      hasScrolledToSelectedRef.current = false;
      return;
    }

    const timer = setTimeout(() => {
      try {
        const wrapperNode = wrapperRef.current as unknown as {
          measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void;
        } | null;
        wrapperNode?.measureInWindow?.((_x, fieldTop) => {
          ensureDropdownVisible({
            fieldTop,
            textFieldHeight,
            minRowsHeight,
            maxRowsHeight,
            desiredRowsHeight,
            onCapHeight: setCappedHeight,
          });
        });
      } catch {
        // Safe fallback in test or non-native environments
      }
    }, 80);

    return () => {
      clearTimeout(timer);
    };
  }, [
    open,
    keyboardHeight,
    textFieldHeight,
    minRowsHeight,
    maxRowsHeight,
    desiredRowsHeight,
    ensureDropdownVisible,
    setDropdownOpen,
  ]);

  useEffect(() => {
    return () => {
      setDropdownOpen(false);
    };
  }, [setDropdownOpen]);

  const handleSelect = (val: string) => {
    onChange?.(val);
    setQ('');
    setOpen(false);
    Keyboard.dismiss?.();
  };

  const handleToggle = () => {
    if (disabled) return;
    setOpen((prev) => {
      const next = !prev;
      if (!next) {
        setQ('');
        Keyboard.dismiss?.();
      }
      return next;
    });
  };

  // Display selected label when closed, or raw value fallback if current value is outside the list
  const inputValue =
    searchable && open ? q : selectedOption ? selectedOption.label : value ?? '';
  const activePlaceholder =
    searchable && open && selectedOption ? selectedOption.label : placeholder;

  const effectiveMaxListHeight =
    filteredList.length <= MIN_VISIBLE_ROWS
      ? maxRowsHeight
      : Math.max(minRowsHeight, Math.min(maxRowsHeight, cappedHeight ?? maxRowsHeight));

  return (
    <View
      ref={wrapperRef}
      testID={testID}
      style={[styles.wrapper, style]}
    >
      <View
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h > 0) setTextFieldHeight(h);
        }}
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
          placeholder={activePlaceholder}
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
      </View>

      {open && (
        <View
          testID={testID ? `${testID}-dropdown` : undefined}
          style={[
            styles.dropdown,
            {
              maxHeight: effectiveMaxListHeight,
              backgroundColor: containerColor ?? theme.colors.surfaceContainer,
              borderColor: theme.colors.outlineVariant,
              borderRadius: theme.shape.medium, // 12dp
              elevation: theme.elevation.level2,
              shadowColor: theme.shadowColor,
            },
          ]}
        >
          <ScrollView
            ref={innerScrollRef}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            style={{ maxHeight: effectiveMaxListHeight - DROPDOWN_BORDER_ALLOWANCE }}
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
              filteredList.map((item, idx) => {
                const isSelected = item.value === value;
                return (
                  <Pressable
                    key={item.value}
                    testID={testID ? `${testID}-option-${item.value}` : undefined}
                    onPress={() => handleSelect(item.value)}
                    onLayout={(e) => {
                      const h = e.nativeEvent.layout.height;
                      if (idx === 0 && h >= 48 && (!measuredRowHeight || Math.abs(h - measuredRowHeight) > 2)) {
                        setMeasuredRowHeight(h);
                      }
                      if (open && isSelected && !q.trim() && !hasScrolledToSelectedRef.current) {
                        hasScrolledToSelectedRef.current = true;
                        const y = Math.max(0, e.nativeEvent.layout.y - rowHeight);
                        innerScrollRef.current?.scrollTo?.({ y, animated: false });
                      }
                    }}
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
    width: '100%',
  },
  dropdown: {
    width: '100%',
    marginTop: 4,
    borderWidth: 1,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
  },
  optionItem: {
    minHeight: 48, // Touch target requirement (minimum 48dp); grows with font scale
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
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  emptyText: {
    textAlign: 'center',
  },
});
