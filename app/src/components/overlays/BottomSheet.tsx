/**
 * ROTA — BottomSheet Component
 * Ported from docs/design-system/components/overlays/Dialog.jsx (BottomSheet) & Dialog.prompt.md.
 * Keyboard-aware modal sheet with scrim, drag handle, 28dp top corners, and scrollable body.
 */

import React, { useEffect, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  KeyboardEvent,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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

export function BottomSheet({
  open = true,
  onClose,
  title,
  children,
  handle = true,
  actions,
  testID,
}: BottomSheetProps): React.ReactElement | null {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    if (!open) {
      return;
    }

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e: KeyboardEvent) => {
      setKeyboardHeight(e.endCoordinates?.height ?? 0);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [open]);

  if (!open) {
    return null;
  }

  const activeKeyboardHeight = open ? keyboardHeight : 0;

  return (
    <Modal
      visible={open}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.root}>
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

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.avoidingContainer}
        >
          <View
            testID={testID}
            accessibilityViewIsModal
            style={[
              styles.sheet,
              {
                backgroundColor: theme.colors.surfaceContainerLow,
                borderTopLeftRadius: theme.components.sheetRadius,
                borderTopRightRadius: theme.components.sheetRadius,
                paddingBottom: Math.max(theme.spacing.space24, insets.bottom) + (Platform.OS === 'android' ? Math.min(activeKeyboardHeight, 24) : 0),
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

            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{
                paddingHorizontal: theme.spacing.space24,
                paddingTop: theme.spacing.space8,
                paddingBottom: theme.spacing.space16,
              }}
            >
              {children}
            </ScrollView>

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
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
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
  avoidingContainer: {
    width: '100%',
    maxHeight: '92%',
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    maxHeight: '100%',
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
  actions: {
    borderTopWidth: 1,
  },
});
