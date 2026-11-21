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
  StyleSheet,
  StyleProp,
  ViewStyle,
  ScrollViewProps,
  TextInput,
  KeyboardEvent,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useScreenInsets } from '../layout/Screen';
import { useTheme } from '../../theme';

export interface KeyboardAwareContextValue {
  scrollToFocusedInput: (extraOffset?: number) => void;
  keyboardHeight: number;
}

export const KeyboardAwareContext = createContext<KeyboardAwareContextValue>({
  scrollToFocusedInput: () => {},
  keyboardHeight: 0,
});

export function useKeyboardAware() {
  return useContext(KeyboardAwareContext);
}

export interface KeyboardAwareScreenProps {
  children?: React.ReactNode;
  /**
   * Optional TopAppBar to render fixed at top, outside of scrollable container.
   */
  topAppBar?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  baseBottomPadding?: number;
  extraKeyboardMargin?: number;
  testID?: string;
  scrollViewProps?: Omit<ScrollViewProps, 'contentContainerStyle'>;
}

export function KeyboardAwareScreen({
  children,
  topAppBar,
  style,
  contentContainerStyle,
  baseBottomPadding,
  extraKeyboardMargin = 24,
  testID,
  scrollViewProps,
}: KeyboardAwareScreenProps): React.ReactElement {
  const { theme, isDark } = useTheme();
  const insets = useScreenInsets();
  const scrollViewRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const scrollFocusedIntoView = useCallback(
    (extraOffset = extraKeyboardMargin) => {
      setTimeout(() => {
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

  useEffect(() => {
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
    };
  }, [scrollFocusedIntoView]);

  const bottomInset = insets.bottom ?? 0;
  const basePadding = baseBottomPadding ?? theme.spacing.screenPadding;
  const bottomPadding =
    keyboardHeight > 0
      ? basePadding + keyboardHeight + extraKeyboardMargin
      : basePadding + bottomInset;

  return (
    <KeyboardAwareContext.Provider
      value={{
        scrollToFocusedInput: scrollFocusedIntoView,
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
          keyboardShouldPersistTaps="handled"
          {...scrollViewProps}
          contentContainerStyle={[
            contentContainerStyle,
            { paddingBottom: bottomPadding },
          ]}
        >
          {children}
        </ScrollView>
      </View>
    </KeyboardAwareContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
