/**
 * ROTA — InvalidLink Component (Sub-Phase 10b-2, Decisions D & E)
 * Shared error presentation for expired, consumed (410 TOKEN_USED), or malformed deep links.
 * Uses Material Design 3 error EmptyState, large 56dp primary action button, and clear messaging.
 */

import React from 'react';
import { View, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { EmptyState } from '../feedback/EmptyState';
import { Button } from '../actions/Button';

export interface InvalidLinkProps {
  icon?: string;
  tone?: 'neutral' | 'primary' | 'error';
  title?: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function InvalidLink({
  icon = 'link_off',
  tone = 'error',
  title = 'This link is no longer valid',
  message = 'One-time tokens expire quickly and can only be used once. Please request a new link to continue.',
  actionLabel = 'Back to sign in',
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  style,
  testID = 'invalid-link',
}: InvalidLinkProps): React.ReactElement {
  return (
    <View testID={testID} style={[styles.container, style]}>
      <EmptyState
        icon={icon}
        tone={tone}
        title={title}
        style={styles.emptyState}
        actions={
          <View style={styles.actions}>
            {actionLabel && onAction && (
              <Button
                testID={`${testID}-action-button`}
                size="large"
                fullWidth
                onPress={onAction}
              >
                {actionLabel}
              </Button>
            )}

            {secondaryActionLabel && onSecondaryAction && (
              <Button
                testID={`${testID}-secondary-button`}
                variant="outlined"
                size="large"
                fullWidth
                onPress={onSecondaryAction}
              >
                {secondaryActionLabel}
              </Button>
            )}
          </View>
        }
      >
        {message}
      </EmptyState>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 16,
    width: '100%',
  },
  emptyState: {
    paddingHorizontal: 0,
  },
  actions: {
    width: '100%',
    gap: 12,
    marginTop: 16,
  },
});
