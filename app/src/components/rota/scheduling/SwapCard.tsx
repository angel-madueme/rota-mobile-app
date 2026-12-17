/**
 * ROTA - SwapCard Component (Phase 22)
 * Displays a shift swap request with status badge, team time zone shift details,
 * requester/target avatars and emails, "Offered to you" indicator, missing-shift fallback,
 * and target-consent and role actions without confirmation dialogs.
 */

import React, { useRef, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useTheme } from '../../../theme';
import { Button, type ButtonProps } from '../../actions/Button';
import { Avatar } from '../../containment/Avatar';
import {
  SHIFT_ENDED_COPY,
  formatSwapRequestedAt,
  formatSwapShiftWhen,
  hasShiftEnded,
} from '../../../lib/shiftTime';
import type { SwapRequest, SwapStatus } from '../../../lib/swaps';
import { StatusBadge, type StatusBadgeStatus } from './StatusBadge';

export type SwapCardAction = 'approve' | 'reject' | 'cancel' | 'accept' | 'decline';

export interface SwapCardProps {
  swap: SwapRequest;
  teamTimeZone: string;
  currentUserId?: string;
  resolveMemberEmail: (userId: string) => string;
  canManage: boolean;
  now?: Date;
  activeAction?: SwapCardAction | null;
  actionsDisabled?: boolean;
  onAccept?: (swapId: string) => void;
  onDecline?: (swapId: string) => void;
  onApprove?: (swapId: string) => void;
  onReject?: (swapId: string) => void;
  onCancel?: (swapId: string) => void;
  testID?: string;
}

function mapSwapStatusToBadge(status: SwapStatus): StatusBadgeStatus {
  if (status === 'APPROVED') return 'swap-approved';
  if (status === 'REJECTED') return 'swap-rejected';
  if (status === 'CANCELLED') return 'swap-cancelled';
  return 'swap-pending';
}

export function SwapCard({
  swap,
  teamTimeZone,
  currentUserId,
  resolveMemberEmail,
  canManage,
  now,
  activeAction = null,
  actionsDisabled = false,
  onAccept,
  onDecline,
  onApprove,
  onReject,
  onCancel,
  testID,
}: SwapCardProps): React.ReactElement {
  const { theme } = useTheme();

  const requesterEmail = resolveMemberEmail(swap.requesterUserId);
  const targetEmail = resolveMemberEmail(swap.targetUserId);
  const isOfferedToYou = Boolean(currentUserId && swap.targetUserId === currentUserId);
  const isRequester = Boolean(currentUserId && swap.requesterUserId === currentUserId);
  const isPending = swap.status === 'PENDING';
  const ended = Boolean(swap.shift && hasShiftEnded(swap.shift.endsAt, now));

  const needsResponse = isOfferedToYou && !swap.targetAcceptedAt;
  const mainAction = !isPending || ended ? null : needsResponse ? 'accept'
    : canManage && swap.targetAcceptedAt ? 'approve' : null;
  const secondaryAction = !isPending ? null : needsResponse ? 'decline'
    : isRequester ? 'cancel' : canManage ? 'reject' : null;
  const showActionRow = Boolean(mainAction || secondaryAction);

  const badgeStatus = mapSwapStatusToBadge(swap.status);
  const requestedLabel = formatSwapRequestedAt(swap.createdAt, teamTimeZone);
  const shiftWhen = swap.shift
    ? formatSwapShiftWhen(swap.shift.startsAt, swap.shift.endsAt, teamTimeZone)
    : null;

  const isCardBusy = Boolean(activeAction) || actionsDisabled;

  return (
    <View
      testID={testID ?? `swap-card-${swap.id}`}
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.cardSurface,
          borderRadius: theme.components.cardRadius,
          borderColor: theme.colors.outlineVariant,
        },
      ]}
    >
      <View style={styles.badgeRow}>
        <StatusBadge status={badgeStatus} size="small" />
        {isOfferedToYou ? (
          <StatusBadge
            testID={`swap-offered-badge-${swap.id}`}
            status="mine"
            label="Offered to you"
            size="small"
          />
        ) : null}
      </View>

      {swap.shift ? (
        <View style={styles.shiftSection}>
          <Text
            numberOfLines={2}
            style={{
              fontFamily: theme.typography.titleMedium.fontFamily,
              fontSize: theme.typography.titleMedium.fontSize,
              lineHeight: theme.typography.titleMedium.lineHeight,
              color: theme.colors.onSurface,
            }}
          >
            {swap.shift.title}
          </Text>
          <Text
            style={{
              fontFamily: theme.typography.bodyMedium.fontFamily,
              fontSize: theme.typography.bodyMedium.fontSize,
              lineHeight: theme.typography.bodyMedium.lineHeight,
              color: theme.colors.onSurfaceVariant,
            }}
          >
            {shiftWhen}
          </Text>
        </View>
      ) : (
        <Text
          testID={`swap-missing-shift-${swap.id}`}
          style={{
            fontFamily: theme.typography.titleMedium.fontFamily,
            fontSize: theme.typography.titleMedium.fontSize,
            lineHeight: theme.typography.titleMedium.lineHeight,
            color: theme.colors.onSurfaceVariant,
          }}
        >
          Shift no longer exists
        </Text>
      )}

      <View
        style={[
          styles.peopleCard,
          {
            backgroundColor: theme.colors.surfaceContainerLow,
            borderRadius: theme.shape.medium,
          },
        ]}
      >
        <View style={styles.personRow}>
          <Avatar name={requesterEmail} size={24} />
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              fontFamily: theme.typography.bodyMedium.fontFamily,
              fontSize: theme.typography.bodyMedium.fontSize,
              lineHeight: theme.typography.bodyMedium.lineHeight,
              color: theme.colors.onSurface,
            }}
          >
            <Text style={{ color: theme.colors.onSurfaceVariant }}>From: </Text>
            {requesterEmail}
          </Text>
        </View>

        <View style={styles.personRow}>
          <Avatar name={targetEmail} size={24} />
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              fontFamily: theme.typography.bodyMedium.fontFamily,
              fontSize: theme.typography.bodyMedium.fontSize,
              lineHeight: theme.typography.bodyMedium.lineHeight,
              color: theme.colors.onSurface,
            }}
          >
            <Text style={{ color: theme.colors.onSurfaceVariant }}>To: </Text>
            {targetEmail}
          </Text>
        </View>
      </View>

      <Text
        style={{
          fontFamily: theme.typography.bodySmall.fontFamily,
          fontSize: theme.typography.bodySmall.fontSize,
          lineHeight: theme.typography.bodySmall.lineHeight,
          color: theme.colors.onSurfaceVariant,
        }}
      >
        {requestedLabel}
      </Text>

      {isPending && ended ? (
        <Text
          testID={`swap-ended-${swap.id}`}
          style={{
            ...theme.typography.bodySmall,
            color: theme.colors.onSurfaceVariant,
          }}
        >
          {SHIFT_ENDED_COPY}
        </Text>
      ) : isPending ? (
        <Text testID={`swap-consent-${swap.id}`} style={{
          ...theme.typography.bodySmall, color: theme.colors.onSurfaceVariant,
        }}>{swap.targetAcceptedAt
          ? `${targetEmail} accepted, waiting for approval`
          : `Waiting for ${targetEmail} to accept`}</Text>
      ) : null}
      {swap.status === 'REJECTED' && swap.resolvedByUserId ? <Text
        testID={`swap-declined-by-${swap.id}`} style={{
          ...theme.typography.bodySmall, color: theme.colors.onSurfaceVariant,
        }}>Declined by {resolveMemberEmail(swap.resolvedByUserId)}</Text> : null}
      {showActionRow ? (
        <SwapCardActions swapId={swap.id} mainAction={mainAction}
          secondaryAction={secondaryAction} activeAction={activeAction} disabled={isCardBusy}
          onMain={mainAction === 'accept' ? onAccept : onApprove}
          onSecondary={secondaryAction === 'decline' ? onDecline
            : secondaryAction === 'cancel' ? onCancel : onReject} />
      ) : null}
    </View>
  );
}


interface SwapCardActionsProps {
  swapId: string;
  mainAction: 'accept' | 'approve' | null;
  secondaryAction: 'reject' | 'cancel' | 'decline' | null;
  activeAction: SwapCardAction | null;
  disabled: boolean;
  onMain?: (swapId: string) => void;
  onSecondary?: (swapId: string) => void;
}

function SwapCardActions({
  swapId, mainAction, secondaryAction, activeAction, disabled, onMain, onSecondary,
}: SwapCardActionsProps): React.ReactElement {
  const { fontScale } = useWindowDimensions();
  const width = useRef(0);
  const [wrappedAtScale, setWrappedAtScale] = useState<number | null>(null);
  // Match the form's large-text layout rule, and also react to actual label wrapping.
  const stacked = fontScale >= 1.3 || wrappedAtScale === fontScale;
  const buttonStyle = stacked ? undefined : styles.actionBtn;
  const labelLayout: NonNullable<ButtonProps['onLabelTextLayout']> = (event) => {
    if (mainAction && secondaryAction && !stacked && event.nativeEvent.lines.length > 1) {
      setWrappedAtScale(fontScale);
    }
  };
  const secondary = secondaryAction ? <Button key="secondary" testID={`swap-${secondaryAction}-${swapId}`}
    variant="outlined" destructive size="medium" wrapLabel onLabelTextLayout={labelLayout}
    loading={activeAction === secondaryAction} disabled={disabled}
    onPress={() => onSecondary?.(swapId)} style={buttonStyle} fullWidth={stacked}>
    {secondaryAction === 'cancel' ? 'Cancel' : secondaryAction === 'decline' ? 'Decline' : 'Reject'}
  </Button> : null;
  const primary = mainAction ? <Button key="primary" testID={`swap-${mainAction}-${swapId}`}
    variant="filled" size="medium" wrapLabel onLabelTextLayout={labelLayout}
    loading={activeAction === mainAction} disabled={disabled}
    onPress={() => onMain?.(swapId)} style={buttonStyle} fullWidth={stacked}>
    {mainAction === 'accept' ? 'Accept' : 'Approve'}
  </Button> : null;

  return <View testID={`swap-actions-${swapId}`}
    onLayout={(event) => {
      const nextWidth = event.nativeEvent.layout.width;
      if (width.current > 0 && nextWidth !== width.current) {
        setWrappedAtScale(null);
      }
      width.current = nextWidth;
    }}
    style={[styles.actionsRow, { flexDirection: stacked ? 'column' : 'row', alignItems: 'stretch' }]}>
    {stacked ? [primary, secondary] : [secondary, primary]}
  </View>;
}


const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  shiftSection: {
    gap: 2,
  },
  peopleCard: {
    padding: 10,
    gap: 8,
  },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 4,
  },
  actionBtn: {
    flex: 1,
  },
});
