/**
 * ROTA - ShiftFormModal Component (Phase 20)
 * Create / Edit shift modal form using theme tokens, SelectField, and JS DatePicker / 24h TimePicker.
 * Handles same-date overnight detection ("Ends next day"), max 24h validation,
 * double-tap locking, and plain-English server error mapping (400, 403, 404, 409, 429).
 */

import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useTheme } from '../../../theme';
import { Button } from '../../actions/Button';
import { Icon } from '../../core/Icon';
import { KeyboardAwareScreen, useKeyboardAware } from '../../core/KeyboardAwareScreen';
import { Alert } from '../../feedback/Alert';
import { SelectField, type SelectOption } from '../../inputs/SelectField';
import { TextField } from '../../inputs/TextField';
import { FirstRunHeader } from '../people/FirstRunHeader';
import { DatePicker } from '../../overlays/DatePicker';
import { Dialog } from '../../overlays/Dialog';
import { TimePicker } from '../../overlays/TimePicker';
import { mapShiftMutationError } from '../../../lib/shiftErrors';
import {
  addDaysToDateKey,
  formatDateKeyLabel,
  formatHm,
  parseHmParts,
  resolveShiftFormRange,
  shiftToFormValues,
} from '../../../lib/shiftTime';
import {
  useCreateShiftMutation,
  useDeleteShiftMutation,
  useUpdateShiftMutation,
  type Shift,
} from '../../../lib/shifts';
import { findPendingSwapForShift, usePendingSwapsQuery } from '../../../lib/swaps';
import type { TeamMember } from '../../../lib/teams';

const MAX_TITLE_LENGTH = 120;
const MAX_NOTE_LENGTH = 500;

export interface ShiftFormModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialShift?: Shift | null;
  defaultDateKey: string;
  teamId: string;
  teamTimeZone: string;
  todayDateKey: string;
  members: readonly TeamMember[];
  hasPendingSwap?: boolean;
  onClose: () => void;
  onSaved: (mode: 'create' | 'edit', saved: Shift) => void;
  onDeleted: (shiftId: string) => void;
  onNotFound: (message: string) => Promise<void>;
}

type ActivePickerState =
  | { kind: 'startDate' }
  | { kind: 'endDate' }
  | { kind: 'startTime' }
  | { kind: 'endTime' }
  | null;

type FormServerError = {
  kind: 'overlap' | 'validation' | 'general';
  message: string;
  seq: number;
} | null;

function FormScrollToTopOnError({ errorSeq }: { errorSeq: number }): null {
  const { scrollToTop } = useKeyboardAware();

  useEffect(() => {
    if (errorSeq > 0) {
      scrollToTop();
    }
  }, [errorSeq, scrollToTop]);

  return null;
}

interface PickerTriggerFieldProps {
  label: string;
  value: string;
  icon: string;
  error?: boolean;
  disabled?: boolean;
  triggerTestID: string;
  valueTestID?: string;
  onPress: () => void;
}

function PickerTriggerField({
  label,
  value,
  icon,
  error = false,
  disabled = false,
  triggerTestID,
  valueTestID,
  onPress,
}: PickerTriggerFieldProps): React.ReactElement {
  const { theme } = useTheme();
  const borderColor = error ? theme.colors.error : theme.colors.outlineVariant;
  const labelColor = error ? theme.colors.textError : theme.colors.onSurfaceVariant;

  return (
    <View style={styles.pickerFieldWrap}>
      <Text
        style={[
          styles.pickerLabel,
          {
            fontFamily: theme.typography.labelMedium.fontFamily,
            fontSize: theme.typography.labelMedium.fontSize,
            lineHeight: theme.typography.labelMedium.lineHeight,
            color: labelColor,
          },
        ]}
      >
        {label}
      </Text>
      <Pressable
        testID={triggerTestID}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value}`}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.pickerBox,
          {
            minHeight: theme.components.textfieldHeight,
            borderRadius: theme.components.textfieldRadius,
            backgroundColor: theme.colors.surfaceContainerLow,
            borderColor,
            borderWidth: error ? 2 : 1,
            paddingHorizontal: theme.spacing.space12,
            opacity: disabled ? 0.38 : pressed ? 0.9 : 1,
          },
        ]}
      >
        <Icon
          name={icon}
          size={theme.spacing.iconSizeSm}
          color={error ? theme.colors.textError : theme.colors.onSurfaceVariant}
        />
        <Text
          testID={valueTestID}
          numberOfLines={1}
          style={{
            flex: 1,
            fontFamily: theme.typography.bodyLarge.fontFamily,
            fontSize: theme.typography.bodyLarge.fontSize,
            lineHeight: theme.typography.bodyLarge.lineHeight,
            color: theme.colors.onSurface,
            includeFontPadding: false,
          }}
        >
          {value}
        </Text>
      </Pressable>
    </View>
  );
}

type ShiftFormHostSetter = (props: ShiftFormModalProps | null) => void;

const ShiftFormHostContext = createContext<ShiftFormHostSetter | null>(null);

function getShiftFormKey(props: ShiftFormModalProps): string {
  return props.mode === 'edit' && props.initialShift
    ? `edit:${props.initialShift.id}:${props.initialShift.updatedAt}`
    : `create:${props.defaultDateKey}`;
}

/**
 * Root-level host inside RootLayout so New/Edit shift renders inside the MainActivity
 * window with matching top safe-area insets, dark status bar icons, and full tab coverage.
 */
export function ShiftFormHost({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const [overlayProps, setOverlayProps] = useState<ShiftFormModalProps | null>(null);

  return (
    <ShiftFormHostContext.Provider value={setOverlayProps}>
      {children}
      {overlayProps && overlayProps.open ? (
        <View style={[StyleSheet.absoluteFill, styles.hostOverlay]} accessibilityViewIsModal>
          <ShiftFormModalBody key={getShiftFormKey(overlayProps)} {...overlayProps} />
        </View>
      ) : null}
    </ShiftFormHostContext.Provider>
  );
}

export function ShiftFormModal(props: ShiftFormModalProps): React.ReactElement | null {
  const setHostProps = useContext(ShiftFormHostContext);
  const {
    open,
    mode,
    initialShift,
    defaultDateKey,
    teamId,
    teamTimeZone,
    todayDateKey,
    members,
    hasPendingSwap,
    onClose,
    onSaved,
    onDeleted,
    onNotFound,
  } = props;

  useEffect(() => {
    if (!setHostProps) {
      return;
    }
    if (!open) {
      setHostProps(null);
      return;
    }
    setHostProps({
      open,
      mode,
      initialShift,
      defaultDateKey,
      teamId,
      teamTimeZone,
      todayDateKey,
      members,
      hasPendingSwap,
      onClose,
      onSaved,
      onDeleted,
      onNotFound,
    });
  }, [
    setHostProps,
    open,
    mode,
    initialShift,
    defaultDateKey,
    teamId,
    teamTimeZone,
    todayDateKey,
    members,
    hasPendingSwap,
    onClose,
    onSaved,
    onDeleted,
    onNotFound,
  ]);

  useEffect(() => {
    if (!setHostProps) {
      return;
    }
    return () => {
      setHostProps(null);
    };
  }, [setHostProps]);

  if (setHostProps || !open) {
    return null;
  }

  return <ShiftFormModalBody key={getShiftFormKey(props)} {...props} />;
}

function ShiftFormModalBody({
  open,
  mode,
  initialShift,
  defaultDateKey,
  teamId,
  teamTimeZone,
  todayDateKey,
  members,
  hasPendingSwap,
  onClose,
  onSaved,
  onDeleted,
  onNotFound,
}: ShiftFormModalProps): React.ReactElement {
  const { theme } = useTheme();
  const { fontScale } = useWindowDimensions();
  const stackDateTimeRows = fontScale >= 1.3;
  const createMutation = useCreateShiftMutation(teamId);
  const updateMutation = useUpdateShiftMutation(teamId);
  const deleteMutation = useDeleteShiftMutation(teamId);
  const pendingSwapsQuery = usePendingSwapsQuery(
    open && mode === 'edit' && hasPendingSwap === undefined ? teamId : null,
  );
  const effectiveHasPendingSwap =
    hasPendingSwap ??
    Boolean(initialShift && findPendingSwapForShift(pendingSwapsQuery.data, initialShift.id));

  const initialTimes = useMemo(() => {
    if (mode === 'edit' && initialShift) {
      return shiftToFormValues(initialShift, teamTimeZone);
    }
    return {
      startDateKey: defaultDateKey,
      startTimeHm: '09:00',
      endDateKey: defaultDateKey,
      endTimeHm: '17:00',
    };
  }, [mode, initialShift, defaultDateKey, teamTimeZone]);

  const [title, setTitle] = useState(
    mode === 'edit' && initialShift ? initialShift.title : '',
  );
  const [assigneeId, setAssigneeId] = useState<string>(
    mode === 'edit' && initialShift?.assigneeUserId ? initialShift.assigneeUserId : '',
  );
  const [startDateKey, setStartDateKey] = useState(initialTimes.startDateKey);
  const [startTimeHm, setStartTimeHm] = useState(initialTimes.startTimeHm);
  const [explicitEndDateKey, setExplicitEndDateKey] = useState<string | null>(
    initialTimes.endDateKey !== initialTimes.startDateKey ? initialTimes.endDateKey : null,
  );
  const [endTimeHm, setEndTimeHm] = useState(initialTimes.endTimeHm);
  const [note, setNote] = useState(
    mode === 'edit' && initialShift?.note ? initialShift.note : '',
  );

  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [activePicker, setActivePicker] = useState<ActivePickerState>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [serverError, setServerError] = useState<FormServerError>(null);

  const errorSeqRef = useRef(0);
  const isSubmittingRef = useRef(false);
  const isDeletingRef = useRef(false);

  const resolvedRange = useMemo(
    () =>
      resolveShiftFormRange({
        startDateKey,
        startTimeHm,
        endDateKey: explicitEndDateKey ?? startDateKey,
        endTimeHm,
        teamTimeZone,
      }),
    [startDateKey, startTimeHm, explicitEndDateKey, endTimeHm, teamTimeZone],
  );

  const trimmedTitle = title.trim();
  const titleError =
    hasSubmitted && trimmedTitle.length === 0
      ? 'Enter a shift title.'
      : trimmedTitle.length > MAX_TITLE_LENGTH
        ? `Title must be ${MAX_TITLE_LENGTH} characters or less.`
        : null;

  const trimmedNote = note.trim();
  const noteError =
    trimmedNote.length > MAX_NOTE_LENGTH
      ? `Note must be ${MAX_NOTE_LENGTH} characters or less.`
      : null;

  const timeError = hasSubmitted ? resolvedRange.error : null;

  const assigneeOptions = useMemo<SelectOption[]>(() => {
    const base: SelectOption[] = [{ value: '', label: 'Unassigned' }];
    for (const m of members) {
      base.push({
        value: m.userId,
        label: m.user.email,
      });
    }
    // Preserve deleted/removed previous assignee cleanly if editing an existing shift
    if (
      mode === 'edit' &&
      initialShift?.assigneeUserId &&
      !members.some((m) => m.userId === initialShift.assigneeUserId)
    ) {
      base.push({
        value: initialShift.assigneeUserId,
        label: 'Former team member',
      });
    }
    return base;
  }, [members, mode, initialShift]);

  const busy = submitting || deleting;
  const isSubmitDisabled = busy || trimmedTitle.length === 0;

  useEffect(() => {
    const subscription = BackHandler?.addEventListener?.('hardwareBackPress', () => {
      if (confirmDeleteOpen) {
        if (!deleting) {
          setConfirmDeleteOpen(false);
        }
        return true;
      }
      if (activePicker !== null) {
        setActivePicker(null);
        return true;
      }
      if (!busy) {
        onClose();
      }
      return true;
    });
    return () => {
      subscription?.remove?.();
    };
  }, [activePicker, busy, confirmDeleteOpen, deleting, onClose]);

  const showServerError = (kind: 'overlap' | 'validation' | 'general', message: string) => {
    errorSeqRef.current += 1;
    setServerError({ kind, message, seq: errorSeqRef.current });
  };

  const clearServerErrors = () => {
    setServerError(null);
  };

  const handleSave = async () => {
    if (isSubmittingRef.current || busy) {
      return;
    }

    setHasSubmitted(true);
    clearServerErrors();

    if (
      trimmedTitle.length === 0 ||
      trimmedTitle.length > MAX_TITLE_LENGTH ||
      noteError ||
      !resolvedRange.valid ||
      !resolvedRange.startsAtUtcIso ||
      !resolvedRange.endsAtUtcIso
    ) {
      return;
    }

    isSubmittingRef.current = true;
    setSubmitting(true);

    try {
      if (mode === 'create') {
        const created = await createMutation.mutateAsync({
          title: trimmedTitle,
          startsAt: resolvedRange.startsAtUtcIso,
          endsAt: resolvedRange.endsAtUtcIso,
          assigneeUserId: assigneeId || null,
          note: trimmedNote.length > 0 ? trimmedNote : null,
        });
        onSaved('create', created);
      } else if (initialShift) {
        const updated = await updateMutation.mutateAsync({
          shiftId: initialShift.id,
          patch: {
            title: trimmedTitle,
            startsAt: resolvedRange.startsAtUtcIso,
            endsAt: resolvedRange.endsAtUtcIso,
            assigneeUserId: assigneeId || null,
            note: trimmedNote.length > 0 ? trimmedNote : null,
          },
        });
        onSaved('edit', updated);
      }
    } catch (err: unknown) {
      const outcome = mapShiftMutationError(err, mode);
      if (outcome.kind === 'quiet') {
        return;
      }
      if (outcome.kind === 'not_found') {
        await onNotFound(outcome.message);
        return;
      }
      if (outcome.kind === 'overlap') {
        showServerError('overlap', outcome.message);
        return;
      }
      if (outcome.kind === 'validation') {
        showServerError('validation', outcome.message);
        return;
      }
      showServerError('general', outcome.message);
    } finally {
      setSubmitting(false);
      isSubmittingRef.current = false;
    }
  };

  const handleConfirmDelete = async () => {
    if (!initialShift || isDeletingRef.current || busy) {
      return;
    }
    isDeletingRef.current = true;
    setDeleting(true);
    clearServerErrors();

    try {
      await deleteMutation.mutateAsync(initialShift.id);
      setConfirmDeleteOpen(false);
      onDeleted(initialShift.id);
    } catch (err: unknown) {
      const outcome = mapShiftMutationError(err, 'delete');
      setConfirmDeleteOpen(false);
      if (outcome.kind === 'quiet') {
        return;
      }
      if (outcome.kind === 'not_found') {
        await onNotFound(outcome.message);
        return;
      }
      showServerError('general', outcome.message);
    } finally {
      setDeleting(false);
      isDeletingRef.current = false;
    }
  };

  const pickerStartTimeParts = parseHmParts(startTimeHm);
  const pickerEndTimeParts = parseHmParts(endTimeHm);

  const displayedEndDateKey = resolvedRange.effectiveEndDateKey;
  const endDateDisplayValue = formatDateKeyLabel(displayedEndDateKey, teamTimeZone);
  const startDateDisplayValue = formatDateKeyLabel(startDateKey, teamTimeZone);

  return (
    <>
      <KeyboardAwareScreen
        testID="shift-form-modal"
        baseBottomPadding={theme.spacing.space24}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: theme.spacing.screenPadding,
            gap: theme.spacing.space24,
          },
        ]}
        footer={
          <View testID="shift-form-footer-actions" style={styles.actionsCol}>
            <Button
              testID="shift-form-submit-button"
              variant="filled"
              size="large"
              fullWidth
              loading={submitting}
              disabled={isSubmitDisabled}
              onPress={handleSave}
            >
              {mode === 'edit' ? 'Save shift' : 'Add shift'}
            </Button>

            {mode === 'edit' && initialShift ? (
              <Button
                testID="shift-form-delete-button"
                variant="outlined"
                size="large"
                destructive
                fullWidth
                leadingIcon="delete"
                disabled={busy}
                onPress={() => setConfirmDeleteOpen(true)}
              >
                Delete shift
              </Button>
            ) : null}
          </View>
        }
      >
          <FirstRunHeader
            title={mode === 'edit' ? 'Edit shift' : 'New shift'}
            onClose={onClose}
            closeDisabled={busy}
            closeTestID="shift-form-close"
            titleTestID="shift-form-title"
          />

          <FormScrollToTopOnError errorSeq={serverError?.seq ?? 0} />

          <View testID="shift-form-stack" style={styles.formStack}>
            {serverError ? (
              <Alert
                testID={
                  serverError.kind === 'overlap'
                    ? 'shift-form-overlap-alert'
                    : serverError.kind === 'validation'
                      ? 'shift-form-validation-error'
                      : 'shift-form-general-error'
                }
                tone="error"
                title={serverError.kind === 'overlap' ? 'Schedule overlap' : undefined}
              >
                {serverError.message}
              </Alert>
            ) : null}

            {mode === 'edit' && effectiveHasPendingSwap ? (
              <Alert testID="shift-form-pending-swap-hint" tone="warning">
                Changing the time or the person cancels the pending swap request.
              </Alert>
            ) : null}

            <TextField
              testID="shift-form-title-input"
              label="Shift title"
              required
              value={title}
              onChangeText={(next) => {
                setTitle(next);
                clearServerErrors();
              }}
              placeholder="For example: Kitchen"
              maxLength={MAX_TITLE_LENGTH}
              showCounter
              error={titleError}
              disabled={busy}
            />

            <View style={stackDateTimeRows ? styles.rowStacked : styles.rowTwo}>
              <View style={stackDateTimeRows ? styles.rowFull : styles.rowDateCol}>
                <PickerTriggerField
                  label="Start date"
                  value={startDateDisplayValue}
                  icon="calendar"
                  disabled={busy}
                  triggerTestID="shift-form-start-date-trigger"
                  valueTestID="shift-form-start-date-value"
                  onPress={() => setActivePicker({ kind: 'startDate' })}
                />
              </View>

              <View style={stackDateTimeRows ? styles.rowFull : styles.rowTimeCol}>
                <PickerTriggerField
                  label="Start time"
                  value={startTimeHm}
                  icon="clock"
                  disabled={busy}
                  triggerTestID="shift-form-start-time-trigger"
                  valueTestID="shift-form-start-time-value"
                  onPress={() => setActivePicker({ kind: 'startTime' })}
                />
              </View>
            </View>

            <View style={stackDateTimeRows ? styles.rowStacked : styles.rowTwo}>
              <View style={stackDateTimeRows ? styles.rowFull : styles.rowDateCol}>
                <PickerTriggerField
                  label="End date"
                  value={endDateDisplayValue}
                  icon="calendar"
                  error={Boolean(timeError)}
                  disabled={busy}
                  triggerTestID="shift-form-end-date-trigger"
                  valueTestID="shift-form-end-date-value"
                  onPress={() => setActivePicker({ kind: 'endDate' })}
                />
              </View>

              <View style={stackDateTimeRows ? styles.rowFull : styles.rowTimeCol}>
                <PickerTriggerField
                  label="End time"
                  value={endTimeHm}
                  icon="clock"
                  error={Boolean(timeError)}
                  disabled={busy}
                  triggerTestID="shift-form-end-time-trigger"
                  valueTestID="shift-form-end-time-value"
                  onPress={() => setActivePicker({ kind: 'endTime' })}
                />
              </View>
            </View>

            {resolvedRange.endsNextDay ? (
              <Text
                testID="shift-form-overnight-hint"
                style={{
                  fontFamily: theme.typography.bodySmall.fontFamily,
                  fontSize: theme.typography.bodySmall.fontSize,
                  lineHeight: theme.typography.bodySmall.lineHeight,
                  color: theme.colors.textPrimaryAccessible,
                }}
              >
                {`Ends next day (${endDateDisplayValue}) · Times in ${teamTimeZone}`}
              </Text>
            ) : (
              <Text
                style={{
                  fontFamily: theme.typography.bodySmall.fontFamily,
                  fontSize: theme.typography.bodySmall.fontSize,
                  lineHeight: theme.typography.bodySmall.lineHeight,
                  color: theme.colors.onSurfaceVariant,
                }}
              >
                {`All times in team time zone: ${teamTimeZone}`}
              </Text>
            )}

            {timeError ? (
              <Text
                testID="shift-form-time-error"
                style={{
                  fontFamily: theme.typography.bodySmall.fontFamily,
                  fontSize: theme.typography.bodySmall.fontSize,
                  lineHeight: theme.typography.bodySmall.lineHeight,
                  color: theme.colors.textError,
                }}
              >
                {timeError}
              </Text>
            ) : null}

            <SelectField
              testID="shift-form-assignee-select"
              label="Assign to"
              leadingIcon="person"
              searchable
              value={assigneeId}
              options={assigneeOptions}
              supportingText="Leave unassigned for an open shift"
              disabled={busy}
              onChange={(nextVal) => {
                setAssigneeId(nextVal);
                clearServerErrors();
              }}
            />

            <TextField
              testID="shift-form-note-input"
              label="Note"
              optional
              multiline
              rows={3}
              value={note}
              onChangeText={(next) => {
                setNote(next);
                clearServerErrors();
              }}
              maxLength={MAX_NOTE_LENGTH}
              showCounter
              error={noteError}
              disabled={busy}
            />
          </View>
        </KeyboardAwareScreen>

        <DatePicker
          testID="shift-form-date-picker"
          modal
          open={activePicker?.kind === 'startDate' || activePicker?.kind === 'endDate'}
          headline={activePicker?.kind === 'endDate' ? 'Select end date' : 'Select start date'}
          value={activePicker?.kind === 'endDate' ? displayedEndDateKey : startDateKey}
          todayDateKey={todayDateKey}
          teamTimeZone={teamTimeZone}
          onCancel={() => setActivePicker(null)}
          onConfirm={(pickedKey) => {
            clearServerErrors();
            if (activePicker?.kind === 'startDate') {
              // Keep relative same-day / next-day relationship when moving start date
              if (explicitEndDateKey !== null) {
                const wasNextDay =
                  explicitEndDateKey === addDaysToDateKey(startDateKey, 1, teamTimeZone);
                setExplicitEndDateKey(
                  wasNextDay ? addDaysToDateKey(pickedKey, 1, teamTimeZone) : null,
                );
              }
              setStartDateKey(pickedKey);
            } else if (activePicker?.kind === 'endDate') {
              setExplicitEndDateKey(pickedKey === startDateKey ? null : pickedKey);
            }
            setActivePicker(null);
          }}
        />

        <TimePicker
          testID="shift-form-time-picker"
          modal
          open={activePicker?.kind === 'startTime' || activePicker?.kind === 'endTime'}
          headline={activePicker?.kind === 'endTime' ? 'End time (24h)' : 'Start time (24h)'}
          hours={
            activePicker?.kind === 'endTime'
              ? pickerEndTimeParts.hours
              : pickerStartTimeParts.hours
          }
          minutes={
            activePicker?.kind === 'endTime'
              ? pickerEndTimeParts.minutes
              : pickerStartTimeParts.minutes
          }
          onCancel={() => setActivePicker(null)}
          onConfirm={(h, m) => {
            clearServerErrors();
            const hm = formatHm(h, m);
            if (activePicker?.kind === 'startTime') {
              setStartTimeHm(hm);
            } else {
              setEndTimeHm(hm);
            }
            setActivePicker(null);
          }}
        />

        <Dialog
          testID="shift-form-delete-dialog"
          open={confirmDeleteOpen}
          dismissible={!deleting}
          icon="delete"
          title="Delete this shift?"
          destructive
          confirmLabel="Delete shift"
          confirmLoading={deleting}
          dismissLabel="Cancel"
          onConfirm={handleConfirmDelete}
          onDismiss={() => setConfirmDeleteOpen(false)}
          onClose={() => setConfirmDeleteOpen(false)}
        >
          {initialShift
            ? `${initialShift.title} on ${startDateDisplayValue} will be permanently removed.${
                effectiveHasPendingSwap
                  ? ' Any pending swap request for this shift will be cancelled.'
                  : ''
              }`
            : ''}
        </Dialog>
    </>
  );
}

const styles = StyleSheet.create({
  hostOverlay: {
    zIndex: 50,
    elevation: 24,
  },
  scrollContent: {
    flexGrow: 1,
  },
  formStack: {
    gap: 16,
  },
  rowTwo: {
    flexDirection: 'row',
    gap: 12,
  },
  rowStacked: {
    flexDirection: 'column',
    gap: 12,
  },
  rowDateCol: {
    flex: 3,
    minWidth: 0,
  },
  rowTimeCol: {
    flex: 2,
    minWidth: 0,
  },
  rowFull: {
    width: '100%',
  },
  pickerFieldWrap: {
    width: '100%',
    marginVertical: 4,
  },
  pickerLabel: {
    marginBottom: 4,
    includeFontPadding: false,
  },
  pickerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  actionsCol: {
    gap: 12,
    width: '100%',
  },
});
