/**
 * ROTA — NotifyIllustration Component (Onboarding Page 2)
 *
 * Visual illustration for "Everyone knows their shift."
 * Structure:
 * - Hub and spoke layout.
 * - Center hub: deep purple circle with white BellRing icon and red unread dot,
 *   surrounded by a concentric lighter halo ring.
 * - 6 team avatars arranged around the hub (3 left, 3 right, varied sizes)
 *   with white ring borders.
 * - Thin dashed spokes connecting the center hub to each avatar.
 *
 * Accessible image role with one descriptive label; all inner elements hidden.
 */

import React from 'react';
import { View, StyleSheet } from 'react-native';
import Svg, { Line } from 'react-native-svg';
import { useTheme } from '../../../theme';
import { tonalPalettes } from '../../../theme/colors';
import { Icon } from '../../core/Icon';
import { AvatarSlot } from '../AvatarSlot';

export function NotifyIllustration(): React.ReactElement {
  const { theme, isDark } = useTheme();

  // Spoke line color from secondary palette
  const spokeColor = isDark
    ? tonalPalettes.secondary[60]
    : tonalPalettes.secondary[40];

  return (
    <View
      testID="onboarding-illustration-notify"
      accessible={true}
      accessibilityRole="image"
      accessibilityLabel="Shift notifications dispatched from central system to team members"
      style={styles.artboard}
    >
      <View
        accessible={false}
        accessibilityElementsHidden={true}
        importantForAccessibility="no-hide-descendants"
        style={styles.container}
      >
        {/* Dashed Spoke Lines */}
        <Svg width="328" height="400" style={StyleSheet.absoluteFill}>
          <Line
            x1={164}
            y1={200}
            x2={70}
            y2={115}
            stroke={spokeColor}
            strokeWidth="1.5"
            strokeDasharray="3 3"
            opacity={0.5}
          />
          <Line
            x1={164}
            y1={200}
            x2={52}
            y2={200}
            stroke={spokeColor}
            strokeWidth="1.5"
            strokeDasharray="3 3"
            opacity={0.5}
          />
          <Line
            x1={164}
            y1={200}
            x2={72}
            y2={285}
            stroke={spokeColor}
            strokeWidth="1.5"
            strokeDasharray="3 3"
            opacity={0.5}
          />
          <Line
            x1={164}
            y1={200}
            x2={258}
            y2={115}
            stroke={spokeColor}
            strokeWidth="1.5"
            strokeDasharray="3 3"
            opacity={0.5}
          />
          <Line
            x1={164}
            y1={200}
            x2={276}
            y2={200}
            stroke={spokeColor}
            strokeWidth="1.5"
            strokeDasharray="3 3"
            opacity={0.5}
          />
          <Line
            x1={164}
            y1={200}
            x2={256}
            y2={285}
            stroke={spokeColor}
            strokeWidth="1.5"
            strokeDasharray="3 3"
            opacity={0.5}
          />
        </Svg>

        {/* Center Hub: Halo Ring + Filled Circle */}
        <View
          style={[
            styles.haloRing,
            {
              backgroundColor: isDark
                ? tonalPalettes.secondary[20]
                : tonalPalettes.secondary[90],
            },
          ]}
        >
          <View
            style={[
              styles.centerCircle,
              {
                backgroundColor: isDark
                  ? tonalPalettes.secondary[40]
                  : tonalPalettes.secondary[30],
                shadowColor: theme.shadowColor,
              },
            ]}
          >
            <Icon name="BellRing" size={38} color="#FFFFFF" />

            {/* Red Unread Notification Dot */}
            <View
              style={[
                styles.unreadDot,
                { backgroundColor: theme.colors.error },
              ]}
            />
          </View>
        </View>

        {/* 6 Peripheral Avatars */}
        {/* Top-Left Avatar */}
        <View style={[styles.avatarPosition, { left: 47, top: 92 }]}>
          <AvatarSlot slotId="avatar-1" size={42} ringWidth={2} />
        </View>

        {/* Mid-Left Avatar */}
        <View style={[styles.avatarPosition, { left: 33, top: 181 }]}>
          <AvatarSlot slotId="avatar-2" size={34} ringWidth={2} />
        </View>

        {/* Bottom-Left Avatar */}
        <View style={[styles.avatarPosition, { left: 48, top: 261 }]}>
          <AvatarSlot slotId="avatar-3" size={44} ringWidth={2} />
        </View>

        {/* Top-Right Avatar */}
        <View style={[styles.avatarPosition, { left: 235, top: 92 }]}>
          <AvatarSlot slotId="avatar-4" size={42} ringWidth={2} />
        </View>

        {/* Mid-Right Avatar */}
        <View style={[styles.avatarPosition, { left: 257, top: 181 }]}>
          <AvatarSlot slotId="avatar-5" size={34} ringWidth={2} />
        </View>

        {/* Bottom-Right Avatar */}
        <View style={[styles.avatarPosition, { left: 232, top: 261 }]}>
          <AvatarSlot slotId="avatar-6" size={44} ringWidth={2} />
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
    width: 328,
    height: 400,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  haloRing: {
    width: 116,
    height: 116,
    borderRadius: 58,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 4,
  },
  unreadDot: {
    position: 'absolute',
    top: 20,
    right: 20,
    width: 11,
    height: 11,
    borderRadius: 5.5,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  avatarPosition: {
    position: 'absolute',
  },
});
