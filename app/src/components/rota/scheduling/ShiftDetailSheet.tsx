/**
 * ROTA - ShiftDetailSheet Component (Phase 20)
 * Shows read-only shift details backed by the loaded weekly schedule cache.
 * Renders Edit / Delete controls ONLY for Owner and Manager (never Staff).
 * Handles 403, 404 (team-removal check vs gone shift), 429, and network errors cleanly.
 */

import React, { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../../../theme';
import { Button } from '../../actions/Button';
import { IconButton } from '../../actions/IconButton';
import { Avatar } from '../../containment/Avatar';
import { Divider, ListItem } from '../../containment/ListItem';
import { Alert } from '../../feedback/Alert';
import { BottomSheet } from '../../overlays/BottomSheet';
import { SheetActions } from '../../overlays/SheetActions';
import { Dialog } from '../../overlays/Dialog';
import { StatusBadge, resolveShiftBadges } from './StatusBadge';
import { TimeRange } from './WeekSelector';
import { mapCoverMutationError, type CoverMutationAction } from '../../../lib/coverErrors';
import {
  invalidateCoverRelatedQueries,
  useApproveCoverOfferMutation,
  useCancelCoverMutation,
  useCreateCoverOfferMutation,
  useDeclineCoverOfferMutation,
  useRequestCoverMutation,
  useWithdrawCoverOfferMutation,
} from '../../../lib/cover';
import { mapShiftMutationError } from '../../../lib/shiftErrors';
import { formatShiftFullDate } from '../../../lib/shiftTime';
import { useDeleteShiftMutation, type Shift } from '../../../lib/shifts';
import type { SwapRequest } from '../../../lib/swaps';

const COVER_REQUEST_CUTOFF_MS = 60 * 60 * 1000;

export interface ShiftDetailSheetProps {
  shift: Shift | null;
  teamId: string;
  teamTimeZone: string;
  contextDayKey?: string;
  currentUserId?: string;
  assigneeEmail: string | null;
  canManage: boolean;
  pendingSwap?: SwapRequest | null;
  swapTargetEmail?: string | null;
  now?: Date;
  onClose: () => void;
  onEdit: (shift: Shift) => void;
  onRequestSwap?: (shift: Shift) => void;
  onCoverSuccess?: (message: string) => void;
  onDeleted: (shiftId: string) => void;
  onNotFound: (message: string) => Promise<void>;
}

export function ShiftDetailSheet({
  shift,
  teamId,
  teamTimeZone,
  contextDayKey,
  currentUserId,
  assigneeEmail,
  canManage,
  pendingSwap = null,
  swapTargetEmail = null,
  now,
  onClose,
  onEdit,
  onRequestSwap,
  onCoverSuccess,
  onDeleted,
  onNotFound,
}: ShiftDetailSheetProps): React.ReactElement | null {
  if (!shift) {
    return null;
  }

  return (
    <ShiftDetailSheetBody
      key={shift.id}
      shift={shift}
      teamId={teamId}
      teamTimeZone={teamTimeZone}
      contextDayKey={contextDayKey}
      currentUserId={currentUserId}
      assigneeEmail={assigneeEmail}
      canManage={canManage}
      pendingSwap={pendingSwap}
      swapTargetEmail={swapTargetEmail}
      now={now}
      onClose={onClose}
      onEdit={onEdit}
      onRequestSwap={onRequestSwap}
      onCoverSuccess={onCoverSuccess}
      onDeleted={onDeleted}
      onNotFound={onNotFound}
    />
  );
}

interface ShiftDetailSheetBodyProps extends Omit<ShiftDetailSheetProps, 'shift'> {
  shift: Shift;
}

function ShiftDetailSheetBody({
  shift,
  teamId,
  teamTimeZone,
  contextDayKey,
  currentUserId,
  assigneeEmail,
  canManage,
  pendingSwap = null,
  swapTargetEmail = null,
  now,
  onClose,
  onEdit,
  onRequestSwap,
  onCoverSuccess,
  onDeleted,
  onNotFound,
}: ShiftDetailSheetBodyProps): React.ReactElement {
  const { theme } = useTheme();
  const deleteMutation = useDeleteShiftMutation(teamId);
  const requestCoverMutation = useRequestCoverMutation(teamId);
  const cancelCoverMutation = useCancelCoverMutation(teamId);
  const createOfferMutation = useCreateCoverOfferMutation(teamId);
  const withdrawOfferMutation = useWithdrawCoverOfferMutation(teamId);
  const approveOfferMutation = useApproveCoverOfferMutation(teamId);
  const declineOfferMutation = useDeclineCoverOfferMutation(teamId);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [activeCoverAction, setActiveCoverAction] = useState<CoverMutationAction | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isDeletingRef = useRef(false);
  const isCoverInFlightRef = useRef(false);

  const isBusy = deleting || activeCoverAction !== null;
  const fullDateLabel = formatShiftFullDate(shift.startsAt, teamTimeZone);
  const nowMs = (now ?? new Date()).getTime();
  const startMs = Date.parse(shift.startsAt);
  const isFutureShift = !Number.isNaN(startMs) && startMs > nowMs;
  const isMine = Boolean(currentUserId && shift.assigneeUserId === currentUserId);
  const needsCover = Boolean(shift.needsCover);
  const pendingCoverOffer =
    shift.pendingCoverOffer?.status === 'PENDING' ? shift.pendingCoverOffer : null;
  const hasPendingOffer = Boolean(pendingCoverOffer);
  const isOfferer = Boolean(
    currentUserId && pendingCoverOffer && pendingCoverOffer.offererUserId === currentUserId,
  );
  const isOpenShift = shift.assigneeUserId === null || needsCover;
  const canAskForCover =
    isMine && !needsCover && isFutureShift && startMs - nowMs >= COVER_REQUEST_CUTOFF_MS;
  const canRequestSwap = Boolean(onRequestSwap && isMine && isFutureShift && !pendingSwap);

  const { roleBadge, coverBadge } = resolveShiftBadges({
    assigneeUserId: shift.assigneeUserId,
    currentUserId,
    startsAt: shift.startsAt,
    needsCover: shift.needsCover,
    pendingCoverOffer: shift.pendingCoverOffer,
    now,
  });

  const handleConfirmDelete = async () => {
    if (isDeletingRef.current || isBusy) {
      return;
    }
    isDeletingRef.current = true;
    setDeleting(true);
    setErrorMessage(null);

    try {
      await deleteMutation.mutateAsync(shift.id);
      setConfirmOpen(false);
      onDeleted(shift.id);
    } catch (err: unknown) {
      const outcome = mapShiftMutationError(err, 'delete');
      if (outcome.kind === 'quiet') {
        setConfirmOpen(false);
        return;
      }
      if (outcome.kind === 'not_found') {
        setConfirmOpen(false);
        await onNotFound(outcome.message);
        return;
      }
      setConfirmOpen(false);
      setErrorMessage(outcome.message);
    } finally {
      setDeleting(false);
      isDeletingRef.current = false;
    }
  };

  const runCoverAction = async (action: CoverMutationAction) => {
    if (isCoverInFlightRef.current || isBusy) {
      return;
    }
    isCoverInFlightRef.current = true;
    setActiveCoverAction(action);
    setErrorMessage(null);

    try {
      let toastMessage = '';
      if (action === 'request') {
        await requestCoverMutation.mutateAsync(shift.id);
        toastMessage = 'Cover requested.';
      } else if (action === 'cancel') {
        await cancelCoverMutation.mutateAsync(shift.id);
        toastMessage = 'Cover request cancelled.';
      } else if (action === 'offer') {
        await createOfferMutation.mutateAsync(shift.id);
        toastMessage = 'Cover offer sent.';
      } else if (action === 'withdraw' && pendingCoverOffer) {
        await withdrawOfferMutation.mutateAsync(pendingCoverOffer.id);
        toastMessage = 'Cover offer withdrawn.';
      } else if (action === 'approve' && pendingCoverOffer) {
        await approveOfferMutation.mutateAsync(pendingCoverOffer.id);
        toastMessage = 'Cover offer approved.';
      } else if (action === 'decline' && pendingCoverOffer) {
        await declineOfferMutation.mutateAsync(pendingCoverOffer.id);
        toastMessage = 'Cover offer declined.';
      }
      if (toastMessage) {
        onCoverSuccess?.(toastMessage);
      }
    } catch (err: unknown) {
      const outcome = mapCoverMutationError(err, action);
      if (outcome.kind === 'quiet') {
        return;
      }
      if (outcome.kind === 'not_found') {
        await onNotFound(outcome.message);
        return;
      }
      setErrorMessage(outcome.message);
      if (outcome.kind === 'already_resolved' || outcome.kind === 'conflict') {
        void invalidateCoverRelatedQueries(teamId);
      }
    } finally {
      setActiveCoverAction(null);
      isCoverInFlightRef.current = false;
    }
  };

  const headerActions = canManage ? (
    <>
      <IconButton
        testID="shift-detail-edit-button"
        icon="pencil"
        label="Edit shift"
        disabled={isBusy}
        onPress={() => onEdit(shift)}
      />
      <IconButton
        testID="shift-detail-delete-button"
        icon="trash"
        label="Delete shift"
        disabled={isBusy}
        onPress={() => {
          setErrorMessage(null);
          setConfirmOpen(true);
        }}
      />
    </>
  ) : undefined;

  const buildFooterActions = (): React.ReactElement | undefined => {
    if (!isFutureShift || pendingSwap) {
      return undefined;
    }

    if (hasPendingOffer && pendingCoverOffer) {
      if (canManage) {
        const secondaryButton = isOfferer ? (
          <Button
            testID="shift-detail-withdraw-offer-button"
            variant="outlined"
            destructive
            leadingIcon="undo"
            loading={activeCoverAction === 'withdraw'}
            disabled={isBusy}
            onPress={() => {
              void runCoverAction('withdraw');
            }}
          >
            Withdraw offer
          </Button>
        ) : (
          <Button
            testID="shift-detail-decline-offer-button"
            variant="outlined"
            destructive
            leadingIcon="cancel"
            loading={activeCoverAction === 'decline'}
            disabled={isBusy}
            onPress={() => {
              void runCoverAction('decline');
            }}
          >
            Decline
          </Button>
        );
        const primaryButton = (
          <Button
            testID="shift-detail-approve-offer-button"
            variant="filled"
            leadingIcon="check_circle"
            loading={activeCoverAction === 'approve'}
            disabled={isBusy}
            onPress={() => {
              void runCoverAction('approve');
            }}
          >
            Approve
          </Button>
        );
        return (
          <SheetActions
            testID="shift-detail-cover-actions"
            secondary={secondaryButton}
            primary={primaryButton}
          />
        );
      }

      if (isOfferer) {
        return (
          <SheetActions
            testID="shift-detail-cover-actions"
            primary={
              <Button
                testID="shift-detail-withdraw-offer-button"
                variant="outlined"
                destructive
                leadingIcon="undo"
                loading={activeCoverAction === 'withdraw'}
                disabled={isBusy}
                onPress={() => {
                  void runCoverAction('withdraw');
                }}
              >
                Withdraw offer
              </Button>
            }
          />
        );
      }

      if (isMine && needsCover) {
        return (
          <SheetActions
            testID="shift-detail-cover-actions"
            primary={
              <Button
                testID="shift-detail-cancel-cover-button"
                variant="outlined"
                destructive
                leadingIcon="undo"
                loading={activeCoverAction === 'cancel'}
                disabled={isBusy}
                onPress={() => {
                  void runCoverAction('cancel');
                }}
              >
                Cancel cover request
              </Button>
            }
          />
        );
      }

      return undefined;
    }

    if (isMine) {
      if (needsCover) {
        return (
          <SheetActions
            testID="shift-detail-cover-actions"
            primary={
              <Button
                testID="shift-detail-cancel-cover-button"
                variant="outlined"
                destructive
                leadingIcon="undo"
                loading={activeCoverAction === 'cancel'}
                disabled={isBusy}
                onPress={() => {
                  void runCoverAction('cancel');
                }}
              >
                Cancel cover request
              </Button>
            }
          />
        );
      }

      const askCoverButton = canAskForCover ? (
        <Button
          testID="shift-detail-ask-cover-button"
          variant="tonal"
          leadingIcon="users"
          loading={activeCoverAction === 'request'}
          disabled={isBusy}
          onPress={() => {
            void runCoverAction('request');
          }}
        >
          Ask for cover
        </Button>
      ) : null;

      const requestSwapButton = canRequestSwap ? (
        <Button
          testID="shift-detail-request-swap-button"
          variant="tonal"
          leadingIcon="swap_horiz"
          disabled={isBusy}
          onPress={() => onRequestSwap?.(shift)}
        >
          Request swap
        </Button>
      ) : null;

      if (requestSwapButton && askCoverButton) {
        return (
          <SheetActions
            testID="shift-detail-cover-actions"
            secondary={askCoverButton}
            primary={requestSwapButton}
          />
        );
      }

      const singleMineButton = requestSwapButton ?? askCoverButton;
      return singleMineButton ? (
        <SheetActions testID="shift-detail-cover-actions" primary={singleMineButton} />
      ) : undefined;
    }

    if (isOpenShift) {
      return (
        <SheetActions
          testID="shift-detail-cover-actions"
          primary={
            <Button
              testID="shift-detail-offer-cover-button"
              variant="filled"
              leadingIcon="users"
              loading={activeCoverAction === 'offer'}
              disabled={isBusy}
              onPress={() => {
                void runCoverAction('offer');
              }}
            >
              Offer to cover
            </Button>
          }
        />
      );
    }

    return undefined;
  };

  const footerActions = buildFooterActions();

  return (
    <>
      <BottomSheet
        testID="shift-detail-sheet"
        open
        onClose={isBusy ? undefined : onClose}
        title="Shift details"
        headerActions={headerActions}
        actions={footerActions}
      >
        <View style={styles.body}>
          <View style={styles.headerBlock}>
            <ListItem
              headline={fullDateLabel}
              leadingIcon="calendar"
              lines={1}
              style={styles.dateRow}
            />
            <View style={styles.timeBadgeRow}>
              <TimeRange
                startsAt={shift.startsAt}
                endsAt={shift.endsAt}
                teamTimeZone={teamTimeZone}
                contextDayKey={contextDayKey}
                size="large"
              />
              <View style={styles.badgesWrap}>
                {roleBadge ? <StatusBadge status={roleBadge} size="medium" /> : null}
                {coverBadge ? (
                  <StatusBadge
                    testID="shift-detail-cover-badge"
                    status={coverBadge}
                    size="medium"
                  />
                ) : null}
                {pendingSwap ? (
                  <StatusBadge
                    testID="shift-detail-swap-badge"
                    status="swap-pending"
                    label={pendingSwap.isOptimistic ? 'Swap requested' : undefined}
                    size="medium"
                  />
                ) : null}
              </View>
            </View>
          </View>

          {errorMessage ? (
            <Alert testID="shift-detail-error" tone="error">
              {errorMessage}
            </Alert>
          ) : null}

          <View
            style={[
              styles.detailCard,
              {
                backgroundColor: theme.colors.cardSurface,
                borderColor: theme.colors.outlineVariant,
                borderRadius: theme.components.cardRadius,
              },
            ]}
          >
            <ListItem
              overline="Shift"
              headline={shift.title}
              leadingIcon="badge"
              lines={2}
            />
            <Divider />
            <ListItem
              overline="Assigned to"
              headline={assigneeEmail ?? 'Unassigned'}
              leading={
                assigneeEmail ? (
                  <Avatar name={assigneeEmail} size={32} />
                ) : undefined
              }
              leadingIcon={assigneeEmail ? undefined : 'person_off'}
              lines={2}
            />
            {canManage && !pendingSwap && isFutureShift && pendingCoverOffer ? (
              <>
                <Divider />
                <ListItem
                  testID="shift-detail-cover-offer-waiting"
                  overline="Cover offer"
                  headline={`Waiting for approval: ${pendingCoverOffer.offererEmail || 'Former team member'} offered to cover`}
                  leadingIcon="hourglass_top"
                  lines={3}
                />
              </>
            ) : null}
            {pendingSwap ? (
              <>
                <Divider />
                <ListItem
                  testID="shift-detail-swap-with"
                  overline="Swap"
                  headline={`Swap with ${swapTargetEmail ?? 'Former team member'}`}
                  leadingIcon="swap_horiz"
                  lines={2}
                />
              </>
            ) : null}
            {shift.note ? (
              <>
                <Divider />
                <ListItem
                  overline="Note"
                  headline={shift.note}
                  leadingIcon="sticky_note_2"
                  lines={3}
                  headlineNumberOfLines={4}
                />
              </>
            ) : null}
          </View>
        </View>
      </BottomSheet>

      <Dialog
        testID="shift-delete-dialog"
        open={confirmOpen}
        dismissible={!deleting}
        icon="delete"
        title="Delete this shift?"
        destructive
        confirmLabel="Delete shift"
        confirmLoading={deleting}
        dismissLabel="Cancel"
        onConfirm={handleConfirmDelete}
        onDismiss={() => setConfirmOpen(false)}
        onClose={() => setConfirmOpen(false)}
      >
        {`${shift.title} on ${fullDateLabel} will be permanently removed.${
          pendingSwap
            ? ' Any pending swap request for this shift will be cancelled.'
            : needsCover || pendingCoverOffer
              ? ' Any pending cover request for this shift will be cancelled.'
              : ''
        }`}
      </Dialog>
    </>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: 16,
    paddingBottom: 16,
  },
  headerBlock: {
    gap: 8,
    alignItems: 'flex-start',
  },
  dateRow: {
    paddingHorizontal: 0,
    minHeight: 0,
    paddingVertical: 4,
    gap: 8,
  },
  timeBadgeRow: {
    gap: 8,
    alignItems: 'flex-start',
  },
  badgesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  detailCard: {
    width: '100%',
    borderWidth: 1,
    overflow: 'hidden',
  },
});
