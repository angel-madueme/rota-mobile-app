/**
 * ROTA — BottomSheet Component
 * Ported from docs/design-system/components/overlays/Dialog.jsx (BottomSheet) & Dialog.prompt.md.
 * Keyboard-aware modal sheet with scrim, drag handle, 28dp top corners, and scrollable body.
 * Reuses KeyboardAwareScreen's keyboard-height tracking because Android does not resize Modals.
 */

import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  KeyboardAwareContext,
  useKeyboardController,
} from '../core/KeyboardAwareScreen';
import { useTheme } from '../../theme';

export interface BottomSheetProps {
  open?: boolean;
  onClose?: () => void;
  title?: string;
  children?: React.ReactNode;
  handle?: boolean;
  actions?: React.ReactNode;
  testID?: string;
}

type BottomSheetModalProps = Omit<BottomSheetProps, 'open'>;

function BottomSheetModal({
  onClose,
  title,
  children,
  handle = true,
  actions,
  testID,
}: BottomSheetModalProps): React.ReactElement {
  const { theme } = useTheme();
  const { height: windowHeight } = useWindowDimensions();
  const {
    insets,
    scrollViewRef,
    scrollYRef,
    keyboardHeight,
    scrollFocusedIntoView,
    scrollToEnd,
    ensureDropdownVisible,
    setDropdownOpen,
  } = useKeyboardController({ enabled: true });

  // Leave at least 24dp free at the top of the screen (and below status bar when translucent).
  const topClearance = Math.max(24, (insets.top ?? 0) + 24);
  const maxClosedHeight = Math.max(
    0,
    Math.floor(Math.min(windowHeight * 0.92, windowHeight - topClearance)),
  );
  const maxSheetHeight =
    keyboardHeight > 0
      ? Math.max(0, Math.floor(windowHeight - keyboardHeight - topClearance))
      : maxClosedHeight;

  const sheetBottomPadding =
    keyboardHeight > 0
      ? theme.spacing.space24
      : Math.max(theme.spacing.space24, insets.bottom);

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View
        testID={testID ? `${testID}-container` : 'bottom-sheet-container'}
        style={[
          styles.root,
          {
            paddingBottom: keyboardHeight,
          },
        ]}
      >
        <Pressable
          testID={testID ? `${testID}-backdrop` : 'bottom-sheet-backdrop'}
          accessibilityLabel="Close sheet"
          onPress={onClose}
          style={[
            styles.scrim,
            {
              backgroundColor: theme.colors.scrim,
            },
          ]}
        />

        <View
          testID={testID}
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              backgroundColor: theme.colors.surfaceContainerLow,
              borderTopLeftRadius: theme.components.sheetRadius,
              borderTopRightRadius: theme.components.sheetRadius,
              maxHeight: maxSheetHeight,
              paddingBottom: sheetBottomPadding,
            },
          ]}
        >
          {handle ? (
            <View style={styles.handleRow}>
              <View
                style={[
                  styles.handleBar,
                  { backgroundColor: theme.colors.onSurfaceVariant },
                ]}
              />
            </View>
          ) : null}

          {title ? (
            <View
              style={[
                styles.titleWrap,
                {
                  paddingTop: handle ? theme.spacing.space8 : theme.spacing.space24,
                  paddingHorizontal: theme.spacing.space24,
                  paddingBottom: theme.spacing.space8,
                },
              ]}
            >
              <Text
                accessibilityRole="header"
                style={{
                  fontFamily: theme.typography.titleLarge.fontFamily,
                  fontSize: theme.typography.titleLarge.fontSize,
                  lineHeight: theme.typography.titleLarge.lineHeight,
                  color: theme.colors.onSurface,
                }}
              >
                {title}
              </Text>
            </View>
          ) : null}

          <KeyboardAwareContext.Provider
            value={{
              scrollToFocusedInput: scrollFocusedIntoView,
              scrollToEnd,
              ensureDropdownVisible,
              setDropdownOpen,
              keyboardHeight,
            }}
          >
            <ScrollView
              ref={scrollViewRef}
              style={styles.scrollView}
              scrollEnabled
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              scrollEventThrottle={16}
              onScroll={(e) => {
                scrollYRef.current = e.nativeEvent.contentOffset.y;
              }}
              contentContainerStyle={styles.scrollContent}
            >
              <View
                style={{
                  paddingHorizontal: theme.spacing.space24,
                  paddingTop: theme.spacing.space8,
                  paddingBottom: theme.spacing.space16,
                }}
              >
                {children}
              </View>

              {actions ? (
                <View
                  style={[
                    styles.actions,
                    {
                      paddingHorizontal: theme.spacing.space24,
                      paddingTop: theme.spacing.space16,
                      borderTopColor: theme.colors.outlineVariant,
                    },
                  ]}
                >
                  {actions}
                </View>
              ) : null}
            </ScrollView>
          </KeyboardAwareContext.Provider>
        </View>
      </View>
    </Modal>
  );
}

export function BottomSheet({
  open = true,
  ...props
}: BottomSheetProps): React.ReactElement | null {
  if (!open) {
    return null;
  }

  return <BottomSheetModal {...props} />;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  scrim: {
    ...StyleSheet.absoluteFill,
    opacity: 0.32,
  },
  sheet: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    elevation: 6,
  },
  handleRow: {
    alignItems: 'center',
    paddingTop: 16,
    paddingBottom: 8,
  },
  handleBar: {
    width: 32,
    height: 4,
    borderRadius: 2,
    opacity: 0.4,
  },
  titleWrap: {},
  scrollView: {
    flexShrink: 1,
  },
  scrollContent: {
    flexGrow: 0,
  },
  actions: {
    borderTopWidth: 1,
  },
});
