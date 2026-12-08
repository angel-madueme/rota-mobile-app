/**
 * ROTA - SwapCard Component (Phase 22)
 * Displays a shift swap request with status badge, team time zone shift details,
 * requester/target avatars and emails, "Offered to you" indicator, missing-shift fallback,
 * and role-gated Approve / Reject / Cancel actions without confirmation dialogs.
 */

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../../theme';
import { Button } from '../../actions/Button';
import { Avatar } from '../../containment/Avatar';
import { formatSwapRequestedAt, formatSwapShiftWhen } from '../../../lib/shiftTime';
import type { SwapRequest, SwapStatus } from '../../../lib/swaps';
import { StatusBadge, type StatusBadgeStatus } from './StatusBadge';

export type SwapCardAction = 'approve' | 'reject' | 'cancel';

export interface SwapCardProps {
  swap: SwapRequest;
  teamTimeZone: string;
  currentUserId?: string;
  resolveMemberEmail: (userId: string) => string;
  canManage: boolean;
  activeAction?: SwapCardAction | null;
  actionsDisabled?: boolean;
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
  activeAction = null,
  actionsDisabled = false,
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

  const showManagerActions = canManage && isPending;
  const showRequesterCancel = isRequester && isPending;
  const showActionRow = showManagerActions || showRequesterCancel;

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

      {showActionRow ? (
        <View style={styles.actionsRow}>
          {showManagerActions ? (
            <>
              <Button
                testID={`swap-reject-${swap.id}`}
                variant="outlined"
                destructive
                size="medium"
                loading={activeAction === 'reject'}
                disabled={isCardBusy}
                onPress={() => onReject?.(swap.id)}
                style={styles.actionBtn}
              >
                Reject
              </Button>
              <Button
                testID={`swap-approve-${swap.id}`}
                variant="filled"
                size="medium"
                loading={activeAction === 'approve'}
                disabled={isCardBusy}
                onPress={() => onApprove?.(swap.id)}
                style={styles.actionBtn}
              >
                Approve
              </Button>
            </>
          ) : null}

          {showRequesterCancel ? (
            <Button
              testID={`swap-cancel-${swap.id}`}
              variant="outlined"
              destructive
              size="medium"
              loading={activeAction === 'cancel'}
              disabled={isCardBusy}
              onPress={() => onCancel?.(swap.id)}
              style={styles.actionBtn}
            >
              Cancel
            </Button>
          ) : null}
        </View>
      ) : null}
    </View>
  );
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
