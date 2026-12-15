/**
 * ROTA — Splash Component
 * Centered placeholder BrandMark on the app background.
 * Integrates cold-start server wake notice (>5s pending) if session restore is waiting on a sleeping server.
 */

import React from 'react';
import { View, StyleSheet } from 'react-native';
import { BrandMark } from './BrandMark';
import { Alert } from '../feedback/Alert';
import { GradientBackground } from '../layout/GradientBackground';
import { useServerWakeNotice } from '../../lib/useServerWakeNotice';

export interface SplashProps {
  /** Whether the session restore is in a pending network state */
  isWaking?: boolean;
  testID?: string;
}

export function Splash({ isWaking = false, testID = 'splash-screen' }: SplashProps): React.ReactElement {
  const wakingServer = useServerWakeNotice(isWaking);

  return (
    <GradientBackground testID={testID} style={styles.container}>
      <View style={styles.brandWrapper}>
        <BrandMark size={72} testID="splash-brand-mark" />
      </View>

      {wakingServer && (
        <View style={styles.alertContainer} testID="splash-wake-alert">
          <Alert tone="info" title="Waking the server up">
            This can take up to a minute on free/dormant backend instances.
          </Alert>
        </View>
      )}
    </GradientBackground>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  brandWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertContainer: {
    position: 'absolute',
    bottom: 48,
    left: 24,
    right: 24,
  },
});
