/**
 * ROTA — NotifyIllustration Component (Onboarding Page 2)
 * Two stacked notification cards. The front card has a BellRing icon in a tinted circle with an unread dot
 * and two gray text bars. The back card sits offset behind it, slightly dimmed. The stack runs off the bottom edge.
 * Swappable file for onboarding illustration.
 */

import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useTheme } from '../../../theme';
import { Icon } from '../../core/Icon';

export interface NotifyIllustrationProps {
  testID?: string;
}

export function NotifyIllustration({
  testID = 'onboarding-illustration-notify',
}: NotifyIllustrationProps): React.ReactElement {
  const { theme } = useTheme();

  return (
    <View
      testID={testID}
      accessible={true}
      accessibilityRole="image"
      accessibilityLabel="Push notification cards showing instant shift change alert"
      style={styles.wrapper}
    >
      <View
        accessible={false}
        accessibilityElementsHidden={true}
        importantForAccessibility="no-hide-descendants"
        style={styles.innerContainer}
      >
        {/* Back card (offset, scaled down, dimmed) */}
        <View
          style={[
            styles.backCard,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.outlineVariant,
              opacity: 0.6,
            },
          ]}
        >
          <View
            style={[
              styles.avatarPlaceholder,
              { backgroundColor: theme.colors.surfaceContainerHigh },
            ]}
          />
          <View style={styles.textColumn}>
            <View
              style={[
                styles.barLong,
                { backgroundColor: theme.colors.outlineVariant },
              ]}
            />
            <View
              style={[
                styles.barShort,
                { backgroundColor: theme.colors.outlineVariant, marginTop: 6 },
              ]}
            />
          </View>
        </View>

        {/* Front card (full opacity, BellRing in tinted circle with unread dot) */}
        <View
          style={[
            styles.frontCard,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.outlineVariant,
            },
          ]}
        >
          <View
            style={[
              styles.bellCircle,
              { backgroundColor: theme.colors.secondaryContainer },
            ]}
          >
            <Icon
              name="BellRing"
              size={22}
              color={theme.colors.onSecondaryContainer}
            />
            {/* Unread notification dot */}
            <View
              style={[
                styles.unreadDot,
                {
                  backgroundColor: theme.colors.error,
                  borderColor: theme.colors.surface,
                },
              ]}
            />
          </View>

          <View style={styles.textColumn}>
            <View
              style={[
                styles.barPrimary,
                { backgroundColor: theme.colors.outlineVariant },
              ]}
            />
            <View
              style={[
                styles.barSecondary,
                { backgroundColor: theme.colors.outlineVariant, marginTop: 8 },
              ]}
            />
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
    marginBottom: -24, // Runs off the bottom edge
  },
  backCard: {
    width: '82%',
    height: 72,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    transform: [{ translateY: 18 }, { scale: 0.94 }],
    elevation: 1,
  },
  frontCard: {
    width: '90%',
    height: 88,
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    elevation: 4,
  },
  bellCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  unreadDot: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
  },
  avatarPlaceholder: {
    width: 36,
    height: 36,
    borderRadius: 18,
    marginRight: 12,
  },
  textColumn: {
    flex: 1,
    justifyContent: 'center',
  },
  barLong: {
    width: '70%',
    height: 8,
    borderRadius: 4,
  },
  barShort: {
    width: '40%',
    height: 6,
    borderRadius: 3,
  },
  barPrimary: {
    width: '75%',
    height: 10,
    borderRadius: 5,
  },
  barSecondary: {
    width: '50%',
    height: 8,
    borderRadius: 4,
  },
});
