/**
 * ROTA — KeyboardAwareScreen Component (Decision 0027)
 * JS-only scrollable screen wrapper ensuring inputs and action buttons remain reachable
 * and scrollable above the soft keyboard on Android edge-to-edge layouts.
 * Subscribes to keyboardDidShow/keyboardDidHide, dynamically offsets bottom padding,
 * and scrolls the focused input into view with a safety margin.
 */

import React, { useState, useEffect, useRef, useCallback, createContext, useContext } from 'react';
import {
  View,
  ScrollView,
  Keyboard,
  Platform,
  Dimensions,
  StyleSheet,
  StyleProp,
  ViewStyle,
  ScrollViewProps,
  TextInput,
  KeyboardEvent,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useScreenInsets } from '../layout/Screen';
import { useTheme } from '../../theme';

export interface DropdownScrollRequest {
  fieldTop: number;
  textFieldHeight: number;
  minRowsHeight: number;
  maxRowsHeight: number;
  desiredRowsHeight: number;
  onCapHeight?: (cappedMaxHeight: number) => void;
}

export interface KeyboardAwareContextValue {
  scrollToFocusedInput: (extraOffset?: number) => void;
  scrollToTop: () => void;
  ensureDropdownVisible: (request: DropdownScrollRequest) => void;
  setDropdownOpen: (open: boolean) => void;
  keyboardHeight: number;
}

export const KeyboardAwareContext = createContext<KeyboardAwareContextValue>({
  scrollToFocusedInput: () => {},
  scrollToTop: () => {},
  ensureDropdownVisible: () => {},
  setDropdownOpen: () => {},
  keyboardHeight: 0,
});

export function useKeyboardAware() {
  return useContext(KeyboardAwareContext);
}

export interface UseKeyboardControllerOptions {
  enabled?: boolean;
  extraKeyboardMargin?: number;
}

export function useKeyboardController({
  enabled = true,
  extraKeyboardMargin = 24,
}: UseKeyboardControllerOptions = {}) {
  const insets = useScreenInsets();
  const scrollViewRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const scrollYRef = useRef(0);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const topTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dropdownOpenRef = useRef(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const setDropdownOpen = useCallback((open: boolean) => {
    dropdownOpenRef.current = open;
  }, []);

  const scrollFocusedIntoView = useCallback(
    (extraOffset = extraKeyboardMargin) => {
      if (focusTimerRef.current) {
        clearTimeout(focusTimerRef.current);
      }
      focusTimerRef.current = setTimeout(() => {
        focusTimerRef.current = null;
        if (dropdownOpenRef.current) {
          // SelectField handles its own dropdown-aware scroll
          return;
        }
        try {
          const focused = TextInput.State?.currentlyFocusedInput?.();
          if (focused && scrollViewRef.current) {
            (scrollViewRef.current as any).scrollResponderScrollNativeHandleToKeyboard?.(
              focused,
              extraOffset,
              true
            );
          }
        } catch {
          // Safe fallback in test or non-native environments
        }
      }, 50);
    },
    [extraKeyboardMargin]
  );

  const scrollToTop = useCallback(() => {
    if (topTimerRef.current) {
      clearTimeout(topTimerRef.current);
    }
    topTimerRef.current = setTimeout(() => {
      topTimerRef.current = null;
      try {
        scrollViewRef.current?.scrollTo?.({ y: 0, animated: true });
      } catch {
        // Safe fallback in test or non-native environments
      }
    }, 50);
  }, []);

  const ensureDropdownVisible = useCallback(
    (req: DropdownScrollRequest) => {
      try {
        const sv = scrollViewRef.current as unknown as {
          measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void;
          scrollTo?: (opts: { y: number; animated?: boolean }) => void;
        } | null;

        if (!sv?.measureInWindow) {
          return;
        }

        sv.measureInWindow((_sx, sy, _sw, sh) => {
          const windowHeight = Dimensions.get('window').height;
          const insetsTop = insets.top ?? 0;
          const insetsBottom = insets.bottom ?? 0;

          // Keep at least 24dp below top safe area (and top of ScrollView)
          const minAllowedTop = Math.max(sy, insetsTop) + 24;
          const visibleBottom =
            keyboardHeight > 0
              ? Math.min(sy + sh, windowHeight - keyboardHeight) - 8
              : sy + sh - insetsBottom - 8;

          const maxScrollDelta = Math.max(0, req.fieldTop - minAllowedTop);
          const dropdownTop = req.fieldTop + req.textFieldHeight + 4;
          const maxAchievableRoomBelow = Math.max(
            0,
            visibleBottom - (minAllowedTop + req.textFieldHeight + 4)
          );

          // At tight heights/large fonts, cap to as many rows as fit (minimum 3 when >= 3 rows exist)
          const effectiveMaxHeight =
            req.desiredRowsHeight <= req.minRowsHeight
              ? req.maxRowsHeight
              : Math.max(
                  req.minRowsHeight,
                  Math.min(req.maxRowsHeight, maxAchievableRoomBelow)
                );

          req.onCapHeight?.(effectiveMaxHeight);

          const targetListHeight = Math.min(req.desiredRowsHeight, effectiveMaxHeight);
          const neededDelta = dropdownTop + targetListHeight - visibleBottom;

          // Scroll only as needed; if there is already enough room, do not scroll
          if (neededDelta > 0) {
            const delta = Math.min(neededDelta, maxScrollDelta);
            if (delta > 0) {
              sv.scrollTo?.({
                y: Math.max(0, scrollYRef.current + delta),
                animated: true,
              });
            }
          }
        });
      } catch {
        // Safe fallback in test or non-native environments
      }
    },
    [insets.top, insets.bottom, keyboardHeight]
  );

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const onShow = (e: KeyboardEvent) => {
      const height = e.endCoordinates?.height ?? 0;
      setKeyboardHeight(height);
      scrollFocusedIntoView();
    };

    const onHide = () => {
      setKeyboardHeight(0);
    };

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, onShow);
    const hideSub = Keyboard.addListener(hideEvent, onHide);

    return () => {
      showSub.remove();
      hideSub.remove();
      if (focusTimerRef.current) {
        clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
      if (topTimerRef.current) {
        clearTimeout(topTimerRef.current);
        topTimerRef.current = null;
      }
    };
  }, [enabled, scrollFocusedIntoView]);

  return {
    insets,
    scrollViewRef,
    scrollYRef,
    keyboardHeight,
    scrollFocusedIntoView,
    scrollToTop,
    ensureDropdownVisible,
    setDropdownOpen,
  };
}

export interface KeyboardAwareScreenProps {
  children?: React.ReactNode;
  /**
   * Optional TopAppBar to render fixed at top, outside of scrollable container.
   */
  topAppBar?: React.ReactNode;
  /**
   * Optional footer pinned to the bottom above the safe area and lifted above the soft keyboard.
   */
  footer?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  footerStyle?: StyleProp<ViewStyle>;
  baseBottomPadding?: number;
  extraKeyboardMargin?: number;
  testID?: string;
  scrollViewProps?: Omit<ScrollViewProps, 'contentContainerStyle'>;
}

export function KeyboardAwareScreen({
  children,
  topAppBar,
  footer,
  style,
  contentContainerStyle,
  footerStyle,
  baseBottomPadding,
  extraKeyboardMargin = 24,
  testID,
  scrollViewProps,
}: KeyboardAwareScreenProps): React.ReactElement {
  const { theme, isDark } = useTheme();
  const {
    insets,
    scrollViewRef,
    scrollYRef,
    keyboardHeight,
    scrollFocusedIntoView,
    scrollToTop,
    ensureDropdownVisible,
    setDropdownOpen,
  } = useKeyboardController({ enabled: true, extraKeyboardMargin });

  const handleScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollYRef.current = e.nativeEvent.contentOffset.y;
      scrollViewProps?.onScroll?.(e);
    },
    [scrollViewProps, scrollYRef]
  );

  const bottomInset = insets.bottom ?? 0;
  const basePadding = baseBottomPadding ?? theme.spacing.screenPadding;
  const hasFooter = footer !== undefined && footer !== null && footer !== false;
  const bottomPadding = hasFooter
    ? basePadding
    : keyboardHeight > 0
    ? basePadding + keyboardHeight + extraKeyboardMargin
    : basePadding + bottomInset;
  const footerBottomPadding =
    keyboardHeight > 0
      ? keyboardHeight + bottomInset + theme.spacing.space16
      : Math.max(theme.spacing.space24, bottomInset + theme.spacing.space16);

  return (
    <KeyboardAwareContext.Provider
      value={{
        scrollToFocusedInput: scrollFocusedIntoView,
        scrollToTop,
        ensureDropdownVisible,
        setDropdownOpen,
        keyboardHeight,
      }}
    >
      <View
        testID={testID}
        style={[
          styles.root,
          { backgroundColor: theme.colors.background },
          style,
        ]}
      >
        <StatusBar style={isDark ? 'light' : 'dark'} />
        {topAppBar}
        <ScrollView
          ref={scrollViewRef}
          style={styles.scrollView}
          scrollEnabled
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          {...scrollViewProps}
          onScroll={handleScroll}
          contentContainerStyle={[
            contentContainerStyle,
            { paddingBottom: bottomPadding },
          ]}
        >
          {children}
        </ScrollView>
        {hasFooter && (
          <View
            testID={testID ? `${testID}-footer` : 'keyboard-aware-footer'}
            style={[
              styles.footer,
              {
                paddingHorizontal: theme.spacing.screenPadding,
                paddingTop: theme.spacing.space12,
                paddingBottom: footerBottomPadding,
              },
              footerStyle,
            ]}
          >
            {footer}
          </View>
        )}
      </View>
    </KeyboardAwareContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  footer: {
    width: '100%',
  },
});
