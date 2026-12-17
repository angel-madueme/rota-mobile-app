/**
 * ROTA - CoverOfferCard Component (Decision 0059)
 * Displays a pending shift cover offer inside the Swaps screen's Cover offers section.
 * Uses the same card surface, team time zone formatter, wrap-aware stacking button row,
 * and role rules (Approve/Decline for Managers, Withdraw/Approve for self-offering Manager,
 * Withdraw for Staff offerer) as SwapCard without confirmation dialogs.
 */

import React, { useRef, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useTheme } from '../../../theme';
import { Button, type ButtonProps } from '../../actions/Button';
import { Avatar } from '../../containment/Avatar';
import {
  formatSwapRequestedAt,
  formatSwapShiftWhen,
  hasShiftStarted,
} from '../../../lib/shiftTime';
import type { CoverOffer } from '../../../lib/cover';
import { StatusBadge } from './StatusBadge';

export type CoverOfferCardAction = 'approve' | 'decline' | 'withdraw';

export interface CoverOfferCardProps {
  offer: CoverOffer;
  teamTimeZone: string;
  currentUserId?: string;
  resolveMemberEmail: (userId: string) => string;
  canManage: boolean;
  now?: Date;
  activeAction?: CoverOfferCardAction | null;
  actionsDisabled?: boolean;
  onApprove?: (offerId: string) => void;
  onDecline?: (offerId: string) => void;
  onWithdraw?: (offerId: string) => void;
  testID?: string;
}

export function CoverOfferCard({
  offer,
  teamTimeZone,
  currentUserId,
  resolveMemberEmail,
  canManage,
  now,
  activeAction = null,
  actionsDisabled = false,
  onApprove,
  onDecline,
  onWithdraw,
  testID,
}: CoverOfferCardProps): React.ReactElement {
  const { theme } = useTheme();

  const offererEmail = resolveMemberEmail(offer.offererUserId);
  const isOfferer = Boolean(currentUserId && offer.offererUserId === currentUserId);
  const isPending = offer.status === 'PENDING';
  const started = Boolean(offer.shift && hasShiftStarted(offer.shift.startsAt, now));

  const mainAction: 'approve' | null = isPending && canManage && !started ? 'approve' : null;
  const secondaryAction: 'withdraw' | 'decline' | null = !isPending
    ? null
    : canManage
      ? isOfferer
        ? 'withdraw'
        : 'decline'
      : isOfferer
        ? 'withdraw'
        : null;
  const showActionRow = Boolean(mainAction || secondaryAction);

  const requestedLabel = formatSwapRequestedAt(offer.createdAt, teamTimeZone);
  const shiftWhen = offer.shift
    ? formatSwapShiftWhen(offer.shift.startsAt, offer.shift.endsAt, teamTimeZone)
    : null;
  const isCardBusy = Boolean(activeAction) || actionsDisabled;

  return (
    <View
      testID={testID ?? `cover-offer-card-${offer.id}`}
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
        <StatusBadge status="offer-pending" size="small" />
      </View>

      {offer.shift ? (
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
            {offer.shift.title}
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
          testID={`cover-offer-missing-shift-${offer.id}`}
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
          styles.offererBox,
          {
            backgroundColor: theme.colors.surfaceContainerLow,
            borderRadius: theme.shape.medium,
          },
        ]}
      >
        <View style={styles.personRow}>
          <Avatar name={offererEmail} size={24} />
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
            {offererEmail}
          </Text>
        </View>
      </View>

      {canManage ? (
        <Text
          testID={`cover-offer-waiting-${offer.id}`}
          style={{
            fontFamily: theme.typography.bodySmall.fontFamily,
            fontSize: theme.typography.bodySmall.fontSize,
            lineHeight: theme.typography.bodySmall.lineHeight,
            color: theme.colors.onSurfaceVariant,
          }}
        >
          {`Waiting for approval: ${offererEmail} offered to cover`}
        </Text>
      ) : null}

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
        <CoverOfferCardActions
          offerId={offer.id}
          mainAction={mainAction}
          secondaryAction={secondaryAction}
          activeAction={activeAction}
          disabled={isCardBusy}
          onApprove={onApprove}
          onDecline={onDecline}
          onWithdraw={onWithdraw}
        />
      ) : null}
    </View>
  );
}

interface CoverOfferCardActionsProps {
  offerId: string;
  mainAction: 'approve' | null;
  secondaryAction: 'decline' | 'withdraw' | null;
  activeAction: CoverOfferCardAction | null;
  disabled: boolean;
  onApprove?: (offerId: string) => void;
  onDecline?: (offerId: string) => void;
  onWithdraw?: (offerId: string) => void;
}

function CoverOfferCardActions({
  offerId,
  mainAction,
  secondaryAction,
  activeAction,
  disabled,
  onApprove,
  onDecline,
  onWithdraw,
}: CoverOfferCardActionsProps): React.ReactElement {
  const { fontScale } = useWindowDimensions();
  const width = useRef(0);
  const [wrappedAtScale, setWrappedAtScale] = useState<number | null>(null);
  const stacked = fontScale >= 1.3 || wrappedAtScale === fontScale;
  const fullWidth = stacked || !mainAction || !secondaryAction;
  const buttonStyle = !fullWidth ? styles.actionBtn : undefined;

  const labelLayout: NonNullable<ButtonProps['onLabelTextLayout']> = (event) => {
    if (mainAction && secondaryAction && !stacked && event.nativeEvent.lines.length > 1) {
      setWrappedAtScale(fontScale);
    }
  };

  const secondary = secondaryAction ? (
    <Button
      key="secondary"
      testID={`cover-${secondaryAction}-${offerId}`}
      variant="outlined"
      destructive
      size="medium"
      wrapLabel
      onLabelTextLayout={labelLayout}
      loading={activeAction === secondaryAction}
      disabled={disabled}
      onPress={() =>
        secondaryAction === 'withdraw' ? onWithdraw?.(offerId) : onDecline?.(offerId)
      }
      style={buttonStyle}
      fullWidth={fullWidth}
    >
      {secondaryAction === 'withdraw' ? 'Withdraw offer' : 'Decline'}
    </Button>
  ) : null;

  const primary = mainAction ? (
    <Button
      key="primary"
      testID={`cover-approve-${offerId}`}
      variant="filled"
      size="medium"
      wrapLabel
      onLabelTextLayout={labelLayout}
      loading={activeAction === 'approve'}
      disabled={disabled}
      onPress={() => onApprove?.(offerId)}
      style={buttonStyle}
      fullWidth={fullWidth}
    >
      Approve
    </Button>
  ) : null;

  return (
    <View
      testID={`cover-actions-${offerId}`}
      onLayout={(event) => {
        const nextWidth = event.nativeEvent.layout.width;
        if (width.current > 0 && nextWidth !== width.current) {
          setWrappedAtScale(null);
        }
        width.current = nextWidth;
      }}
      style={[
        styles.actionsRow,
        { flexDirection: stacked ? 'column' : 'row', alignItems: 'stretch' },
      ]}
    >
      {stacked ? [primary, secondary] : [secondary, primary]}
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
  offererBox: {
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
