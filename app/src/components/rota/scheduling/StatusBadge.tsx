/**
 * ROTA — StatusBadge Component
 * Ported from docs/design-system/components/rota/scheduling/StatusBadge.d.ts & .jsx.
 * Always pairs product color tokens with an icon and text label — never color alone.
 */

import React from 'react';
import { Text, View, StyleSheet } from 'react-native';
import { Icon } from '../../core/Icon';
import { useTheme } from '../../../theme';
import type { ColorTheme } from '../../../theme/colors';

export type StatusBadgeStatus =
  | 'unassigned'
  | 'mine'
  | 'swap-pending'
  | 'swap-approved'
  | 'swap-rejected'
  | 'swap-cancelled'
  | 'offline'
  | 'syncing'
  | 'pending-payment'
  | 'active'
  | 'past-due'
  | 'restricted'
  | 'owner'
  | 'manager'
  | 'staff'
  | 'invited';

export interface StatusMeta {
  label: string;
  icon: string;
  bgKey: keyof ColorTheme;
  fgKey: keyof ColorTheme;
}

export const STATUS: Record<StatusBadgeStatus, StatusMeta> = {
  unassigned: {
    label: 'Unassigned',
    icon: 'person_off',
    bgKey: 'shiftUnassignedBg',
    fgKey: 'shiftUnassignedFg',
  },
  mine: {
    label: 'Your shift',
    icon: 'person',
    bgKey: 'shiftMineBg',
    fgKey: 'shiftMineFg',
  },
  'swap-pending': {
    label: 'Awaiting approval',
    icon: 'hourglass_top',
    bgKey: 'swapPendingBg',
    fgKey: 'swapPendingFg',
  },
  'swap-approved': {
    label: 'Approved',
    icon: 'check_circle',
    bgKey: 'swapApprovedBg',
    fgKey: 'swapApprovedFg',
  },
  'swap-rejected': {
    label: 'Declined',
    icon: 'cancel',
    bgKey: 'swapRejectedBg',
    fgKey: 'swapRejectedFg',
  },
  'swap-cancelled': {
    label: 'Cancelled',
    icon: 'undo',
    bgKey: 'swapCancelledBg',
    fgKey: 'swapCancelledFg',
  },
  offline: {
    label: 'Offline',
    icon: 'cloud_off',
    bgKey: 'offlineBg',
    fgKey: 'offlineFg',
  },
  syncing: {
    label: 'Syncing',
    icon: 'sync',
    bgKey: 'syncingBg',
    fgKey: 'syncingFg',
  },
  'pending-payment': {
    label: 'Pending payment',
    icon: 'hourglass_top',
    bgKey: 'subscriptionPendingPaymentBg',
    fgKey: 'subscriptionPendingPaymentFg',
  },
  active: {
    label: 'Active',
    icon: 'check_circle',
    bgKey: 'subscriptionActiveBg',
    fgKey: 'subscriptionActiveFg',
  },
  'past-due': {
    label: 'Payment due',
    icon: 'warning',
    bgKey: 'subscriptionPastDueBg',
    fgKey: 'subscriptionPastDueFg',
  },
  restricted: {
    label: 'Restricted',
    icon: 'block',
    bgKey: 'subscriptionRestrictedBg',
    fgKey: 'subscriptionRestrictedFg',
  },
  owner: {
    label: 'Owner',
    icon: 'verified_user',
    bgKey: 'roleOwnerBg',
    fgKey: 'roleOwnerFg',
  },
  manager: {
    label: 'Manager',
    icon: 'shield_person',
    // Uses existing M3 successContainer / onSuccessContainer green tokens so every role badge is distinct
    bgKey: 'successContainer',
    fgKey: 'onSuccessContainer',
  },
  staff: {
    label: 'Staff',
    icon: 'badge',
    bgKey: 'roleStaffBg',
    fgKey: 'roleStaffFg',
  },
  invited: {
    label: 'Invite sent',
    icon: 'mail',
    bgKey: 'swapPendingBg',
    fgKey: 'swapPendingFg',
  },
};

export interface StatusBadgeProps {
  status: StatusBadgeStatus;
  label?: string;
  icon?: string;
  size?: 'small' | 'medium';
  iconOnly?: boolean;
  testID?: string;
}

export function StatusBadge({
  status,
  label,
  icon,
  size = 'small',
  iconOnly = false,
  testID,
}: StatusBadgeProps): React.ReactElement {
  const { theme } = useTheme();
  const meta = STATUS[status] ?? STATUS.unassigned;
  const minHeight = size === 'medium' ? 28 : 24;
  const bg = theme.colors[meta.bgKey];
  const fg = theme.colors[meta.fgKey];
  const resolvedLabel = label ?? meta.label;

  return (
    <View
      testID={testID}
      accessibilityRole="text"
      accessibilityLabel={iconOnly ? resolvedLabel : undefined}
      style={[
        styles.pill,
        {
          minHeight,
          minWidth: iconOnly ? minHeight : undefined,
          paddingHorizontal: iconOnly ? 0 : 10,
          paddingLeft: iconOnly ? 0 : 6,
          paddingVertical: 2,
          borderRadius: theme.shape.full,
          backgroundColor: bg,
        },
      ]}
    >
      <Icon name={icon ?? meta.icon} size={16} color={fg} />
      {!iconOnly ? (
        <Text
          style={{
            fontFamily: theme.typography.labelMedium.fontFamily,
            fontSize: theme.typography.labelMedium.fontSize,
            lineHeight: theme.typography.labelMedium.lineHeight,
            color: fg,
          }}
        >
          {resolvedLabel}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    alignSelf: 'flex-start',
  },
});
