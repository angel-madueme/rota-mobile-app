/**
 * ROTA — Dialog Component
 * Ported from docs/design-system/components/overlays/Dialog.d.ts & .jsx.
 * M3 confirmation and destructive prompt dialog using design system tokens and Button actions.
 */

import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Icon } from '../core/Icon';
import { Button } from '../actions/Button';
import { useTheme } from '../../theme';

export interface DialogProps {
  open?: boolean;
  onClose?: () => void;
  dismissible?: boolean;
  icon?: string;
  title?: string;
  children?: React.ReactNode;
  confirmLabel?: string;
  onConfirm?: () => void;
  dismissLabel?: string;
  onDismiss?: () => void;
  destructive?: boolean;
  confirmDisabled?: boolean;
  confirmLoading?: boolean;
  testID?: string;
}

const noopRequestClose = () => {};

export function Dialog({
  open = true,
  onClose,
  dismissible = true,
  icon,
  title,
  children,
  confirmLabel,
  onConfirm,
  dismissLabel = 'Cancel',
  onDismiss,
  destructive = false,
  confirmDisabled = false,
  confirmLoading = false,
  testID,
}: DialogProps): React.ReactElement | null {
  const { theme } = useTheme();
  const handleDismiss = dismissible ? (onDismiss ?? onClose) : undefined;

  if (!open) {
    return null;
  }

  return (
    <Modal
      visible={open}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleDismiss ?? noopRequestClose}
    >
      <View style={styles.root}>
        <Pressable
          testID={testID ? `${testID}-backdrop` : 'dialog-backdrop'}
          accessibilityLabel="Close dialog"
          onPress={confirmLoading ? undefined : handleDismiss}
          style={[
            styles.scrim,
            { backgroundColor: theme.colors.scrim },
          ]}
        />

        <View
          testID={testID}
          accessibilityViewIsModal
          style={[
            styles.panel,
            {
              backgroundColor: theme.colors.surfaceContainerHigh,
              borderRadius: theme.components.dialogRadius,
              padding: theme.components.dialogPadding,
            },
          ]}
        >
          {icon ? (
            <View style={styles.iconWrap}>
              <Icon
                name={icon}
                size={24}
                color={destructive ? theme.colors.textError : theme.colors.secondary}
              />
            </View>
          ) : null}

          {title ? (
            <Text
              accessibilityRole="header"
              style={{
                fontFamily: theme.typography.headlineSmall.fontFamily,
                fontSize: theme.typography.headlineSmall.fontSize,
                lineHeight: theme.typography.headlineSmall.lineHeight,
                color: theme.colors.onSurface,
                textAlign: icon ? 'center' : 'left',
              }}
            >
              {title}
            </Text>
          ) : null}

          <ScrollView style={styles.bodyScroll} showsVerticalScrollIndicator={false}>
            {typeof children === 'string' || typeof children === 'number' ? (
              <Text
                style={{
                  fontFamily: theme.typography.bodyMedium.fontFamily,
                  fontSize: theme.typography.bodyMedium.fontSize,
                  lineHeight: theme.typography.bodyMedium.lineHeight,
                  letterSpacing: theme.typography.bodyMedium.letterSpacing,
                  color: theme.colors.onSurfaceVariant,
                }}
              >
                {children}
              </Text>
            ) : (
              children
            )}
          </ScrollView>

          <View style={styles.actions}>
            {dismissLabel ? (
              <Button
                testID={testID ? `${testID}-dismiss` : 'dialog-dismiss'}
                variant="text"
                disabled={confirmLoading}
                onPress={handleDismiss}
              >
                {dismissLabel}
              </Button>
            ) : null}
            {confirmLabel ? (
              <Button
                testID={testID ? `${testID}-confirm` : 'dialog-confirm'}
                variant={destructive ? 'filled' : 'text'}
                destructive={destructive}
                disabled={confirmDisabled}
                loading={confirmLoading}
                onPress={onConfirm}
              >
                {confirmLabel}
              </Button>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  scrim: {
    ...StyleSheet.absoluteFill,
    opacity: 0.32,
  },
  panel: {
    width: '100%',
    maxWidth: 400,
    minWidth: 280,
    maxHeight: '85%',
    gap: 16,
    elevation: 6,
  },
  iconWrap: {
    alignItems: 'center',
  },
  bodyScroll: {
    flexGrow: 0,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
    paddingTop: 8,
  },
});
