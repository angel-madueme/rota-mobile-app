/**
 * ROTA — OfflineIllustration Component (Onboarding Page 3)
 * One large shift row (reusing ShiftRowMock) with a WifiOff badge overlapping its top-left corner
 * and a small CheckCircle badge at its bottom right.
 * Anchored to the bottom and cropped by the container.
 * Swappable file for onboarding illustration.
 */

import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useTheme } from '../../../theme';
import { Icon } from '../../core/Icon';
import { ShiftRowMock } from './ShiftRowMock';

export interface OfflineIllustrationProps {
  testID?: string;
}

export function OfflineIllustration({
  testID = 'onboarding-illustration-offline',
}: OfflineIllustrationProps): React.ReactElement {
  const { theme } = useTheme();

  return (
    <View
      testID={testID}
      accessible={true}
      accessibilityRole="image"
      accessibilityLabel="Offline shift sync preview with network indicator and saved checkmark"
      style={styles.wrapper}
    >
      <View
        accessible={false}
        accessibilityElementsHidden={true}
        importantForAccessibility="no-hide-descendants"
        style={styles.innerContainer}
      >
        <View style={styles.cardContainer}>
          {/* Top-left WifiOff badge */}
          <View
            style={[
              styles.wifiBadge,
              {
                backgroundColor: theme.colors.surfaceContainerHigh,
                borderColor: theme.colors.surface,
              },
            ]}
          >
            <Icon
              name="WifiOff"
              size={18}
              color={theme.colors.onSurfaceVariant}
            />
          </View>

          {/* Large Shift Row Mock */}
          <ShiftRowMock
            large={true}
            barColor={theme.colors.primary}
            style={styles.largeShiftRow}
          />

          {/* Bottom-right CheckCircle badge */}
          <View
            style={[
              styles.checkBadge,
              {
                backgroundColor: theme.colors.success,
                borderColor: theme.colors.surface,
              },
            ]}
          >
            <Icon name="CheckCircle" size={16} color="#FFFFFF" />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    height: '100%',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  innerContainer: {
    width: '100%',
    alignItems: 'center',
    paddingBottom: 0,
    marginBottom: -10, // Runs slightly off bottom edge
  },
  cardContainer: {
    width: '88%',
    position: 'relative',
  },
  largeShiftRow: {
    elevation: 3,
  },
  wifiBadge: {
    position: 'absolute',
    top: -12,
    left: 12,
    zIndex: 2,
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  checkBadge: {
    position: 'absolute',
    bottom: -10,
    right: 14,
    zIndex: 2,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
});
