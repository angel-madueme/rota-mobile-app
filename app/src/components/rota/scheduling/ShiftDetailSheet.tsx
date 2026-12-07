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
import { Avatar } from '../../containment/Avatar';
import { Divider, ListItem } from '../../containment/ListItem';
import { Alert } from '../../feedback/Alert';
import { BottomSheet } from '../../overlays/BottomSheet';
import { Dialog } from '../../overlays/Dialog';
import { StatusBadge } from './StatusBadge';
import { TimeRange } from './WeekSelector';
import { mapShiftMutationError } from '../../../lib/shiftErrors';
import { formatShiftFullDate } from '../../../lib/shiftTime';
import { useDeleteShiftMutation, type Shift } from '../../../lib/shifts';

export interface ShiftDetailSheetProps {
  shift: Shift | null;
  teamId: string;
  teamTimeZone: string;
  contextDayKey?: string;
  currentUserId?: string;
  assigneeEmail: string | null;
  canManage: boolean;
  onClose: () => void;
  onEdit: (shift: Shift) => void;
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
  onClose,
  onEdit,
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
      onClose={onClose}
      onEdit={onEdit}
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
  onClose,
  onEdit,
  onDeleted,
  onNotFound,
}: ShiftDetailSheetBodyProps): React.ReactElement {
  const { theme } = useTheme();
  const deleteMutation = useDeleteShiftMutation(teamId);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isDeletingRef = useRef(false);

  const isMine = Boolean(currentUserId && shift.assigneeUserId === currentUserId);
  const isUnassigned = shift.assigneeUserId === null;
  const badgeStatus = isMine ? 'mine' : isUnassigned ? 'unassigned' : undefined;
  const fullDateLabel = formatShiftFullDate(shift.startsAt, teamTimeZone);

  const handleConfirmDelete = async () => {
    if (isDeletingRef.current || deleting) {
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

  const footerActions = canManage ? (
    <View style={styles.footerRow}>
      <Button
        testID="shift-detail-delete-button"
        variant="outlined"
        destructive
        leadingIcon="delete"
        disabled={deleting}
        onPress={() => {
          setErrorMessage(null);
          setConfirmOpen(true);
        }}
        style={styles.footerButton}
      >
        Delete
      </Button>
      <Button
        testID="shift-detail-edit-button"
        variant="filled"
        leadingIcon="edit"
        disabled={deleting}
        onPress={() => onEdit(shift)}
        style={styles.footerButton}
      >
        Edit shift
      </Button>
    </View>
  ) : undefined;

  return (
    <>
      <BottomSheet
        testID="shift-detail-sheet"
        open
        onClose={deleting ? undefined : onClose}
        title="Shift details"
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
              {badgeStatus ? <StatusBadge status={badgeStatus} size="medium" /> : null}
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
        {`${shift.title} on ${fullDateLabel} will be permanently removed.`}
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
  detailCard: {
    width: '100%',
    borderWidth: 1,
    overflow: 'hidden',
  },
  footerRow: {
    flexDirection: 'row',
    gap: 12,
  },
  footerButton: {
    flex: 1,
  },
});
