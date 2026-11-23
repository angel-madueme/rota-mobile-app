/**
 * ROTA — SwapIllustration Component (Onboarding Page 3)
 *
 * Visual illustration for "Swap shifts without chaos."
 * Structure:
 * - Two white shift rows stacked ("09:00 – 17:00" and "12:00 – 20:00"),
 *   each with one larger avatar overlapping the right card edge.
 * - Round teal badge with Lucide ArrowLeftRight icon and white ring,
 *   centered vertically between the two rows.
 * - A third shift row below, faded out (35% opacity), with a green check badge
 *   (Lucide CircleCheck) on its top right, fully visible (100% opacity).
 *
 * Accessible image role with one descriptive label; all inner elements hidden.
 */

import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useTheme } from '../../../theme';
import { Icon } from '../../core/Icon';
import { AvatarSlot } from '../AvatarSlot';
import { ShiftRowMock } from './ShiftRowMock';

export function SwapIllustration(): React.ReactElement {
  const { theme, isDark } = useTheme();

  return (
    <View
      testID="onboarding-illustration-swap"
      accessible={true}
      accessibilityRole="image"
      accessibilityLabel="Shift swap request between colleagues with manager approval"
      style={styles.artboard}
    >
      <View
        accessible={false}
        accessibilityElementsHidden={true}
        importantForAccessibility="no-hide-descendants"
        style={styles.container}
      >
        {/* Row 1: 09:00 – 17:00 with overlapping avatar */}
        <View style={styles.rowWrapper}>
          <ShiftRowMock
            barColor={theme.colors.primary}
            timeText="09:00 – 17:00"
            style={styles.shiftCard}
          />
          <View style={styles.avatarOverlap}>
            <AvatarSlot slotId="avatar-7" size={42} ringWidth={2} />
          </View>
        </View>

        {/* Swap ArrowLeftRight Teal Badge between Row 1 and Row 2 */}
        <View
          style={[
            styles.swapBadge,
            {
              backgroundColor: theme.colors.primary,
              borderColor: isDark ? '#FFFFFF' : theme.colors.surface,
            },
          ]}
        >
          <Icon name="ArrowLeftRight" size={18} color="#FFFFFF" />
        </View>

        {/* Row 2: 12:00 – 20:00 with overlapping avatar */}
        <View style={styles.rowWrapper}>
          <ShiftRowMock
            barColor={theme.colors.secondary}
            timeText="12:00 – 20:00"
            style={styles.shiftCard}
          />
          <View style={styles.avatarOverlap}>
            <AvatarSlot slotId="avatar-8" size={42} ringWidth={2} />
          </View>
        </View>

        {/* Row 3: Faded shift row with fully visible green check badge */}
        <View style={styles.fadedRowWrapper}>
          <ShiftRowMock
            barColor={theme.colors.success}
            timeText="09:00 – 17:00"
            faded={true}
            style={styles.shiftCard}
          />

          {/* Fully visible check badge overlapping top-right of the row */}
          <View
            style={[
              styles.checkBadge,
              {
                backgroundColor: isDark
                  ? theme.colors.surfaceContainerHigh
                  : theme.colors.surface,
                borderColor: isDark ? '#FFFFFF' : theme.colors.surface,
              },
            ]}
          >
            <Icon
              name="CircleCheck"
              size={24}
              color={theme.colors.success}
            />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  artboard: {
    width: 328,
    height: 400,
    alignItems: 'center',
    justifyContent: 'center',
  },
  container: {
    width: 284,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  rowWrapper: {
    width: 270,
    position: 'relative',
    alignSelf: 'flex-start',
  },
  shiftCard: {
    width: 248,
  },
  avatarOverlap: {
    position: 'absolute',
    right: 0,
    top: 6,
    zIndex: 5,
  },
  swapBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -14,
    marginBottom: -14,
    zIndex: 10,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
    elevation: 3,
  },
  fadedRowWrapper: {
    width: 270,
    position: 'relative',
    alignSelf: 'flex-start',
    marginTop: 18,
  },
  checkBadge: {
    position: 'absolute',
    right: 14,
    top: -12,
    zIndex: 10,
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
});
