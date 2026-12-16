/**
 * ROTA — BottomSheet Component
 * Ported from docs/design-system/components/overlays/Dialog.jsx (BottomSheet) & Dialog.prompt.md.
 * Keyboard-aware modal sheet split into a scrollable body (handle, title, content) and a pinned footer.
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
  headerActions?: React.ReactNode;
  children?: React.ReactNode;
  handle?: boolean;
  actions?: React.ReactNode;
  testID?: string;
}

type BottomSheetModalProps = Omit<BottomSheetProps, 'open'>;

function BottomSheetModal({
  onClose,
  title,
  headerActions,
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
    scrollToTop,
    ensureDropdownVisible,
    setDropdownOpen,
  } = useKeyboardController({ enabled: true });

  const bottomInset = insets.bottom ?? 0;
  // Android keyboardDidShow height excludes systemBar insets (ReactRootView.java: imeInsets.bottom - barInsets.bottom).
  // Inside a translucent Modal extending behind the navigation strip, lift by keyboardHeight + bottomInset.
  const sheetBottomOffset = keyboardHeight > 0 ? keyboardHeight + bottomInset : 0;

  // Leave at least 24dp free at the top of the screen (and below status bar when translucent).
  const topClearance = Math.max(24, (insets.top ?? 0) + 24);
  const maxClosedHeight = Math.max(
    0,
    Math.floor(Math.min(windowHeight * 0.92, windowHeight - topClearance)),
  );
  const maxSheetHeight =
    keyboardHeight > 0
      ? Math.max(0, Math.floor(windowHeight - sheetBottomOffset - topClearance))
      : maxClosedHeight;

  // Keep 24dp footer clearance above keyboard when open, or at least bottomInset + 16dp above Android nav bar when closed.
  const bottomPadding =
    keyboardHeight > 0
      ? theme.spacing.space24
      : Math.max(theme.spacing.space24, bottomInset + theme.spacing.space16);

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
            paddingBottom: sheetBottomOffset,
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
              paddingBottom: actions ? 0 : bottomPadding,
            },
          ]}
        >
          <KeyboardAwareContext.Provider
            value={{
              scrollToFocusedInput: scrollFocusedIntoView,
              scrollToTop,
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
                      gap: theme.spacing.space8,
                    },
                  ]}
                >
                  <Text
                    accessibilityRole="header"
                    style={{
                      flex: 1,
                      fontFamily: theme.typography.titleLarge.fontFamily,
                      fontSize: theme.typography.titleLarge.fontSize,
                      lineHeight: theme.typography.titleLarge.lineHeight,
                      color: theme.colors.onSurface,
                    }}
                  >
                    {title}
                  </Text>
                  {headerActions ? <View style={styles.headerActions}>{headerActions}</View> : null}
                </View>
              ) : null}

              <View
                style={{
                  paddingHorizontal: theme.spacing.space24,
                  paddingTop: theme.spacing.space8,
                  paddingBottom: theme.spacing.space16,
                }}
              >
                {children}
              </View>
            </ScrollView>

            {actions ? (
              <View
                testID={testID ? `${testID}-footer` : 'bottom-sheet-footer'}
                style={[
                  styles.actions,
                  {
                    paddingHorizontal: theme.spacing.space24,
                    paddingTop: theme.spacing.space16,
                    paddingBottom: bottomPadding,
                    borderTopColor: theme.colors.outlineVariant,
                  },
                ]}
              >
                {actions}
              </View>
            ) : null}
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
  titleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  scrollView: {
    flexShrink: 1,
  },
  scrollContent: {
    flexGrow: 0,
  },
  actions: {
    flexShrink: 0,
    borderTopWidth: 1,
  },
});
