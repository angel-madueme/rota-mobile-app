/**
 * ROTA - Schedule Tab Screen (Phase 20)
 * Landing tab after sign-in (Milestone 3).
 * Enforces D-14 (all schedule boundaries and times in activeMembership.team.timeZone),
 * 31-day UTC range cap, client-side "My shifts" filter, Owner/Manager vs Staff
 * permission gating, and team-isolation remounting on team switch.
 */

import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as ExpoRouter from 'expo-router';
import { useTheme } from '../../theme';
import { Button } from '../../components/actions/Button';
import { FAB } from '../../components/actions/FAB';
import { Chip } from '../../components/selection/Chip';
import { Alert } from '../../components/feedback/Alert';
import { EmptyState } from '../../components/feedback/EmptyState';
import { Skeleton } from '../../components/feedback/Skeleton';
import { Snackbar } from '../../components/feedback/Snackbar';
import { Screen } from '../../components/layout/Screen';
import { TopAppBar } from '../../components/navigation/TopAppBar';
import {
  RemovedFromTeamDialog,
  RemovedNoticeHostContext,
} from '../../components/rota/people/RemovedFromTeamDialog';
import { TeamlessEmptyState } from '../../components/rota/people/TeamlessEmptyState';
import { TeamSwitcherSheet } from '../../components/rota/people/TeamSwitcherSheet';
import { RequestSwapSheet } from '../../components/rota/scheduling/RequestSwapSheet';
import { ShiftCard } from '../../components/rota/scheduling/ShiftCard';
import { ShiftDetailSheet } from '../../components/rota/scheduling/ShiftDetailSheet';
import { ShiftFormModal } from '../../components/rota/scheduling/ShiftFormModal';
import { WeekSelector } from '../../components/rota/scheduling/WeekSelector';
import { ApiError } from '../../lib/apiClient';
import { useAuthStore } from '../../lib/authStore';
import { queryClient } from '../../lib/queryClient';
import { mapShiftLoadError } from '../../lib/shiftErrors';
import {
  addDaysToDateKey,
  countShiftsByDayInWeek,
  formatDateKeyLabel,
  getMondayWeekStartDateKey,
  getShiftsForDay,
  getTeamTodayDateKey,
  getWeekDayKeys,
  getWeekQueryRangeUtc,
  resolveTeamTimeZone,
  shiftToFormValues,
} from '../../lib/shiftTime';
import { shiftQueryKeys, useTeamShiftsQuery, type Shift } from '../../lib/shifts';
import { coverQueryKeys } from '../../lib/cover';
import { mapSwapMutationError } from '../../lib/swapErrors';
import {
  findPendingSwapForShift,
  swapQueryKeys,
  useCreateSwapMutation,
  usePendingSwapsQuery,
} from '../../lib/swaps';
import { handleTeam404RemovalCheck } from '../../lib/teamRemoval';
import { useTeamMembersQuery, type TeamMember, type TeamMembership } from '../../lib/teams';
import { useTeamRouteSync } from '../../lib/useTeamRouteSync';

const EMPTY_MEMBERS: readonly TeamMember[] = [];

const noopFocusEffect: typeof ExpoRouter.useFocusEffect = () => {};
const useScheduleFocusEffect =
  typeof ExpoRouter.useFocusEffect === 'function'
    ? ExpoRouter.useFocusEffect
    : noopFocusEffect;

type FormModalState =
  | { open: false }
  | { open: true; mode: 'create'; initialShift: null }
  | { open: true; mode: 'edit'; initialShift: Shift };

export default function ScheduleScreen(): React.ReactElement | null {
  const { theme } = useTheme();
  const { isPending, isFetching, isError, meData, activeMembership, hasNoTeams, refetch } =
    useTeamRouteSync();
  const setActiveTeamId = useAuthStore((s) => s.setActiveTeamId);
  const teamSwitchEpoch = useAuthStore((s) => s.teamSwitchEpoch);
  const hasNoticeHost = useContext(RemovedNoticeHostContext);

  if (hasNoTeams) {
    return (
      <>
        <Screen
          testID="schedule-screen"
          includeBottomInset={false}
          topAppBar={<TopAppBar testID="schedule-top-bar" title="Schedule" />}
          scrollable
        >
          <TeamlessEmptyState fromTab="schedule" />
        </Screen>
        {!hasNoticeHost ? <RemovedFromTeamDialog /> : null}
      </>
    );
  }

  if (isPending && !meData) {
    return (
      <Screen testID="schedule-screen" includeBottomInset={false}>
        <View style={[styles.root, styles.skeletonContainer]}>
          <Skeleton width="100%" height={72} />
          <Skeleton width="100%" height={88} />
          <Skeleton width="100%" height={88} />
        </View>
      </Screen>
    );
  }

  if (isError && !meData) {
    return (
      <Screen testID="schedule-screen" includeBottomInset={false}>
        <View style={[styles.meErrorContainer, { paddingHorizontal: theme.spacing.screenPadding }]}>
          <EmptyState
            testID="schedule-me-error-state"
            tone="error"
            icon="error"
            title="Could not load your schedule"
            style={styles.emptyState}
            actions={
              <Button
                testID="schedule-retry-button"
                variant="filled"
                fullWidth
                onPress={() => {
                  void refetch();
                }}
              >
                Retry
              </Button>
            }
          >
            Check your connection and try again.
          </EmptyState>
        </View>
        {!hasNoticeHost ? <RemovedFromTeamDialog /> : null}
      </Screen>
    );
  }

  if (!meData || !activeMembership) {
    return null;
  }

  return (
    <>
      <ScheduleScreenContent
        key={`${activeMembership.teamId}-${teamSwitchEpoch}`}
        activeMembership={activeMembership}
        memberships={meData.memberships}
        meLoading={isFetching}
        meHasError={isError}
        onRetryMe={() => {
          void refetch();
        }}
        setActiveTeamId={setActiveTeamId}
      />
      {!hasNoticeHost ? <RemovedFromTeamDialog /> : null}
    </>
  );
}

interface ScheduleScreenContentProps {
  activeMembership: TeamMembership;
  memberships: readonly TeamMembership[];
  meLoading: boolean;
  meHasError: boolean;
  onRetryMe: () => void;
  setActiveTeamId: (teamId: string | null) => void;
}

function ScheduleScreenContent({
  activeMembership,
  memberships,
  meLoading,
  meHasError,
  onRetryMe,
  setActiveTeamId,
}: ScheduleScreenContentProps): React.ReactElement {
  const { theme } = useTheme();
  const router = ExpoRouter.useRouter();
  const currentUser = useAuthStore((s) => s.user);
  const currentUserId = currentUser?.id;
  const currentUserEmail = currentUser?.email;
  const teamId = activeMembership.teamId;
  const role = activeMembership.role;
  const canManage = role === 'OWNER' || role === 'MANAGER';

  const resolvedTz = useMemo(
    () => resolveTeamTimeZone(activeMembership.team.timeZone),
    [activeMembership.team.timeZone],
  );
  const teamTimeZone = resolvedTz.timeZone;

  const [todayDateKey] = useState(() => getTeamTodayDateKey(teamTimeZone));
  const [weekStartKey, setWeekStartKey] = useState(() =>
    getMondayWeekStartDateKey(todayDateKey, teamTimeZone),
  );
  const [selectedDateKey, setSelectedDateKey] = useState(() => todayDateKey);
  const [myShiftsOnly, setMyShiftsOnly] = useState(false);

  const [selectedShiftId, setSelectedShiftId] = useState<string | null>(null);
  const [requestSwapShiftId, setRequestSwapShiftId] = useState<string | null>(null);
  const [formState, setFormState] = useState<FormModalState>({ open: false });
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [manualRefreshing, setManualRefreshing] = useState(false);

  const { fromUtcIso, toUtcIso } = useMemo(
    () => getWeekQueryRangeUtc(weekStartKey, teamTimeZone),
    [weekStartKey, teamTimeZone],
  );

  const weekDayKeys = useMemo(
    () => getWeekDayKeys(weekStartKey, teamTimeZone),
    [weekStartKey, teamTimeZone],
  );

  const shiftsQuery = useTeamShiftsQuery(teamId, fromUtcIso, toUtcIso);
  const membersQuery = useTeamMembersQuery(teamId);
  const pendingSwapsQuery = usePendingSwapsQuery(teamId);
  const createSwapMutation = useCreateSwapMutation(teamId, currentUserId);

  const handled404ErrorRef = useRef<unknown>(null);
  const requestSwapInFlightRef = useRef(false);

  const refetchRef = useRef({
    refetchShifts: shiftsQuery.refetch,
    refetchMembers: membersQuery.refetch,
    refetchPendingSwaps: pendingSwapsQuery.refetch,
  });

  useEffect(() => {
    refetchRef.current = {
      refetchShifts: shiftsQuery.refetch,
      refetchMembers: membersQuery.refetch,
      refetchPendingSwaps: pendingSwapsQuery.refetch,
    };
  }, [shiftsQuery.refetch, membersQuery.refetch, pendingSwapsQuery.refetch]);

  useScheduleFocusEffect(
    useCallback(() => {
      void refetchRef.current.refetchShifts();
      void refetchRef.current.refetchMembers();
      void refetchRef.current.refetchPendingSwaps();
    }, []),
  );

  useEffect(() => {
    const err = shiftsQuery.isError
      ? shiftsQuery.error
      : membersQuery.isError
        ? membersQuery.error
        : pendingSwapsQuery.isError
          ? pendingSwapsQuery.error
          : null;
    if (!err || handled404ErrorRef.current === err) {
      return;
    }
    if (err instanceof ApiError && (err.status === 404 || err.code === 'NOT_FOUND')) {
      handled404ErrorRef.current = err;
      void handleTeam404RemovalCheck(teamId, activeMembership.team.name, setActiveTeamId);
    }
  }, [
    shiftsQuery.isError,
    shiftsQuery.error,
    membersQuery.isError,
    membersQuery.error,
    pendingSwapsQuery.isError,
    pendingSwapsQuery.error,
    teamId,
    activeMembership.team.name,
    setActiveTeamId,
  ]);

  const memberEmailByUserId = useMemo(() => {
    const map = new Map<string, string>();
    for (const member of membersQuery.data ?? []) {
      map.set(member.userId, member.user.email);
    }
    if (currentUserId && currentUserEmail && !map.has(currentUserId)) {
      map.set(currentUserId, currentUserEmail);
    }
    return map;
  }, [membersQuery.data, currentUserId, currentUserEmail]);

  const allShifts = useMemo(() => shiftsQuery.data ?? [], [shiftsQuery.data]);

  const visibleShifts = useMemo(() => {
    if (!myShiftsOnly) {
      return allShifts;
    }
    if (!currentUserId) {
      return [];
    }
    return allShifts.filter((shift) => shift.assigneeUserId === currentUserId);
  }, [allShifts, myShiftsOnly, currentUserId]);

  const dayCounts = useMemo(
    () => countShiftsByDayInWeek(visibleShifts, weekDayKeys, teamTimeZone),
    [visibleShifts, weekDayKeys, teamTimeZone],
  );

  const dayShifts = useMemo(
    () => getShiftsForDay(visibleShifts, selectedDateKey, teamTimeZone),
    [visibleShifts, selectedDateKey, teamTimeZone],
  );

  const selectedShift = useMemo(
    () => (selectedShiftId ? (allShifts.find((s) => s.id === selectedShiftId) ?? null) : null),
    [allShifts, selectedShiftId],
  );

  const requestSwapShift = useMemo(
    () => (requestSwapShiftId ? (allShifts.find((s) => s.id === requestSwapShiftId) ?? null) : null),
    [allShifts, requestSwapShiftId],
  );

  const resolveAssigneeEmail = useCallback(
    (assigneeUserId: string | null): string | null => {
      if (!assigneeUserId) {
        return null;
      }
      return memberEmailByUserId.get(assigneeUserId) ?? 'Team member';
    },
    [memberEmailByUserId],
  );

  const resolveSwapTargetEmail = useCallback(
    (userId: string): string => memberEmailByUserId.get(userId) ?? 'Former team member',
    [memberEmailByUserId],
  );

  const handleStepWeek = (deltaDays: number) => {
    const nextWeekStart = addDaysToDateKey(weekStartKey, deltaDays, teamTimeZone);
    const nextSelectedDay = addDaysToDateKey(selectedDateKey, deltaDays, teamTimeZone);
    setWeekStartKey(nextWeekStart);
    setSelectedDateKey(nextSelectedDay);
  };

  const handleRefresh = async () => {
    setManualRefreshing(true);
    try {
      await Promise.all([
        shiftsQuery.refetch(),
        membersQuery.refetch(),
        pendingSwapsQuery.refetch(),
      ]);
    } finally {
      setManualRefreshing(false);
    }
  };

  const handleCloseForm = useCallback(() => {
    setFormState({ open: false });
  }, []);

  const handleShiftNotFound = useCallback(
    async (goneMessage: string) => {
      setSelectedShiftId(null);
      setRequestSwapShiftId(null);
      setFormState({ open: false });
      const check = await handleTeam404RemovalCheck(
        teamId,
        activeMembership.team.name,
        setActiveTeamId,
      );
      if (check.removed) {
        return;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: shiftQueryKeys.teamAll(teamId) }),
        queryClient.invalidateQueries({ queryKey: coverQueryKeys.teamAll(teamId) }),
        queryClient.invalidateQueries({ queryKey: swapQueryKeys.teamAll(teamId) }),
      ]);
      setSnackbarMessage(goneMessage);
    },
    [teamId, activeMembership.team.name, setActiveTeamId],
  );

  const handleConfirmRequestSwap = useCallback(
    async (targetUserId: string) => {
      if (!requestSwapShift || requestSwapInFlightRef.current) {
        return;
      }
      requestSwapInFlightRef.current = true;
      const targetShift = requestSwapShift;
      setRequestSwapShiftId(null);

      try {
        await createSwapMutation.mutateAsync({ shift: targetShift, targetUserId });
      } catch (err: unknown) {
        const outcome = mapSwapMutationError(err, 'create');
        if (outcome.kind === 'quiet') {
          return;
        }
        if (outcome.kind === 'not_found') {
          await handleShiftNotFound(outcome.message);
          return;
        }
        setSnackbarMessage(outcome.message);
      } finally {
        requestSwapInFlightRef.current = false;
      }
    },
    [requestSwapShift, createSwapMutation, handleShiftNotFound],
  );

  const handleSavedShift = useCallback(
    (mode: 'create' | 'edit', saved: Shift) => {
      const { startDateKey } = shiftToFormValues(saved, teamTimeZone);
      setFormState({ open: false });
      setSelectedShiftId(null);
      setWeekStartKey(getMondayWeekStartDateKey(startDateKey, teamTimeZone));
      setSelectedDateKey(startDateKey);
      setSnackbarMessage(mode === 'create' ? 'Shift added.' : 'Shift updated.');
    },
    [teamTimeZone],
  );

  const handleDeletedShift = useCallback(() => {
    setFormState({ open: false });
    setSelectedShiftId(null);
    setSnackbarMessage('Shift deleted.');
  }, []);

  const selectedDayHeading = formatDateKeyLabel(selectedDateKey, teamTimeZone, false);
  const loadErrorText = shiftsQuery.isError ? mapShiftLoadError(shiftsQuery.error) : null;
  const isInitialLoading = shiftsQuery.isPending && !shiftsQuery.data;

  const weekStatusNode = (
    <Text
      testID="schedule-timezone-caption"
      style={{
        fontFamily: theme.typography.labelSmall.fontFamily,
        fontSize: theme.typography.labelSmall.fontSize,
        lineHeight: theme.typography.labelSmall.lineHeight,
        color: theme.colors.onSurfaceVariant,
      }}
    >
      {teamTimeZone}
    </Text>
  );

  return (
    <Screen
      testID="schedule-screen"
      includeBottomInset={false}
      topAppBar={
        <TopAppBar
          title={activeMembership.team.name}
          subtitle="Schedule"
          actions={[
            {
              icon: 'swap_horiz',
              label: 'Swaps',
              onPress: () => router.push('/swaps' as ExpoRouter.Href),
            },
            {
              icon: 'chevron-down',
              label: 'Switch team',
              onPress: () => setSwitcherOpen(true),
            },
          ]}
        />
      }
    >
      <View style={styles.root}>
        {resolvedTz.usedFallback ? (
          <View style={{ paddingHorizontal: theme.spacing.space16, paddingTop: theme.spacing.space8 }}>
            <Alert testID="schedule-tz-fallback-alert" tone="info">
              {`This team has no time zone configured. Showing times in your device time zone (${teamTimeZone}).`}
            </Alert>
          </View>
        ) : null}

        <WeekSelector
          testID="schedule-week-selector"
          weekStartKey={weekStartKey}
          selectedDateKey={selectedDateKey}
          todayDateKey={todayDateKey}
          counts={dayCounts}
          teamTimeZone={teamTimeZone}
          onSelectDate={setSelectedDateKey}
          onPrevWeek={() => handleStepWeek(-7)}
          onNextWeek={() => handleStepWeek(7)}
          status={weekStatusNode}
        />

        <View
          style={[
            styles.filterBar,
            {
              paddingHorizontal: theme.spacing.space16,
              paddingVertical: theme.spacing.space8,
              borderBottomColor: theme.colors.outlineVariant,
            },
          ]}
        >
          <View style={styles.dayHeadingWrap}>
            <Text
              testID="schedule-selected-day-heading"
              numberOfLines={1}
              style={{
                fontFamily: theme.typography.titleSmall.fontFamily,
                fontSize: theme.typography.titleSmall.fontSize,
                lineHeight: theme.typography.titleSmall.lineHeight,
                fontWeight: theme.typography.titleSmall.fontWeight,
                color: theme.colors.onSurface,
              }}
            >
              {selectedDayHeading}
            </Text>
          </View>

          <Chip
            testID="schedule-my-shifts-chip"
            type="filter"
            label="My shifts"
            selected={myShiftsOnly}
            onPress={() => setMyShiftsOnly((prev) => !prev)}
          />
        </View>

        <ScrollView
          testID="schedule-shifts-scroll"
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingHorizontal: theme.spacing.space16,
              paddingTop: theme.spacing.space12,
              paddingBottom: canManage ? 96 : theme.spacing.space24,
            },
          ]}
          refreshControl={
            <RefreshControl refreshing={manualRefreshing} onRefresh={handleRefresh} />
          }
        >
          {isInitialLoading ? (
            <View testID="schedule-loading-skeleton" style={styles.skeletonStack}>
              <Skeleton width="100%" height={88} />
              <Skeleton width="100%" height={88} />
              <Skeleton width="100%" height={88} />
            </View>
          ) : shiftsQuery.isError && !shiftsQuery.data ? (
            <EmptyState
              testID="schedule-error-state"
              tone="error"
              icon="error"
              title="Could not load schedule"
              style={styles.emptyState}
              actions={
                <Button
                  testID="schedule-retry-button"
                  variant="filled"
                  fullWidth
                  onPress={() => {
                    void shiftsQuery.refetch();
                  }}
                >
                  Retry
                </Button>
              }
            >
              {loadErrorText ?? 'Check your connection and try again.'}
            </EmptyState>
          ) : dayShifts.length === 0 ? (
            myShiftsOnly ? (
              <EmptyState
                testID="schedule-empty-my-shifts"
                icon="event_busy"
                title="No shifts for you on this day"
                style={styles.emptyState}
                actions={
                  <Button
                    testID="schedule-clear-filter-button"
                    variant="outlined"
                    fullWidth
                    onPress={() => setMyShiftsOnly(false)}
                  >
                    Show all shifts
                  </Button>
                }
              >
                Clear the My shifts filter to view the whole team schedule.
              </EmptyState>
            ) : (
              <EmptyState
                testID="schedule-empty-day"
                icon="calendar"
                title="No shifts scheduled"
                style={styles.emptyState}
                actions={
                  canManage ? (
                    <Button
                      testID="schedule-empty-add-button"
                      variant="filled"
                      fullWidth
                      leadingIcon="add"
                      onPress={() =>
                        setFormState({ open: true, mode: 'create', initialShift: null })
                      }
                    >
                      Add shift
                    </Button>
                  ) : undefined
                }
              >
                {canManage
                  ? 'Add a shift for this day to get your team started.'
                  : 'Nothing is scheduled for this day yet.'}
              </EmptyState>
            )
          ) : (
            <View testID="schedule-shift-list" style={styles.cardStack}>
              {dayShifts.map((shift) => {
                const isMine = Boolean(currentUserId && shift.assigneeUserId === currentUserId);
                const isUnassigned = shift.assigneeUserId === null;
                const pendingSwap = findPendingSwapForShift(pendingSwapsQuery.data, shift.id);
                const pendingSwapState = pendingSwap
                  ? pendingSwap.isOptimistic
                    ? 'optimistic'
                    : 'pending'
                  : null;
                return (
                  <ShiftCard
                    key={shift.id}
                    testID={`shift-card-${shift.id}`}
                    title={shift.title}
                    startsAt={shift.startsAt}
                    endsAt={shift.endsAt}
                    teamTimeZone={teamTimeZone}
                    contextDayKey={selectedDateKey}
                    assigneeEmail={resolveAssigneeEmail(shift.assigneeUserId)}
                    assigneeUserId={shift.assigneeUserId}
                    currentUserId={currentUserId}
                    note={shift.note}
                    isMine={isMine}
                    isUnassigned={isUnassigned}
                    needsCover={Boolean(shift.needsCover)}
                    pendingCoverOffer={shift.pendingCoverOffer ?? null}
                    pendingSwapState={pendingSwapState}
                    onPress={() => setSelectedShiftId(shift.id)}
                  />
                );
              })}
            </View>
          )}
        </ScrollView>

        {canManage ? (
          <View style={styles.fabContainer} pointerEvents="box-none">
            <FAB
              testID="schedule-add-shift-fab"
              icon="add"
              ariaLabel="Add shift"
              onPress={() => setFormState({ open: true, mode: 'create', initialShift: null })}
            />
          </View>
        ) : null}

        <ShiftDetailSheet
          shift={requestSwapShift ? null : selectedShift}
          teamId={teamId}
          teamTimeZone={teamTimeZone}
          contextDayKey={selectedDateKey}
          currentUserId={currentUserId}
          assigneeEmail={selectedShift ? resolveAssigneeEmail(selectedShift.assigneeUserId) : null}
          canManage={canManage}
          pendingSwap={
            selectedShift ? (findPendingSwapForShift(pendingSwapsQuery.data, selectedShift.id) ?? null) : null
          }
          swapTargetEmail={
            selectedShift
              ? (() => {
                  const found = findPendingSwapForShift(pendingSwapsQuery.data, selectedShift.id);
                  return found ? resolveSwapTargetEmail(found.targetUserId) : null;
                })()
              : null
          }
          onClose={() => setSelectedShiftId(null)}
          onEdit={(shift) => {
            setSelectedShiftId(null);
            setFormState({ open: true, mode: 'edit', initialShift: shift });
          }}
          onRequestSwap={(shift) => setRequestSwapShiftId(shift.id)}
          onCoverSuccess={(message) => {
            setSelectedShiftId(null);
            setSnackbarMessage(message);
          }}
          onDeleted={handleDeletedShift}
          onNotFound={handleShiftNotFound}
        />

        <RequestSwapSheet
          open={Boolean(requestSwapShift)}
          shift={requestSwapShift}
          teamTimeZone={teamTimeZone}
          currentUserId={currentUserId}
          members={membersQuery.data ?? EMPTY_MEMBERS}
          submitting={createSwapMutation.isPending}
          onClose={() => setRequestSwapShiftId(null)}
          onConfirm={(targetUserId) => {
            void handleConfirmRequestSwap(targetUserId);
          }}
        />

        {canManage ? (
          <ShiftFormModal
            open={formState.open}
            mode={formState.open ? formState.mode : 'create'}
            initialShift={formState.open ? formState.initialShift : null}
            defaultDateKey={selectedDateKey}
            teamId={teamId}
            teamTimeZone={teamTimeZone}
            todayDateKey={todayDateKey}
            members={membersQuery.data ?? EMPTY_MEMBERS}
            hasPendingSwap={
              formState.open && formState.mode === 'edit' && formState.initialShift
                ? Boolean(findPendingSwapForShift(pendingSwapsQuery.data, formState.initialShift.id))
                : false
            }
            onClose={handleCloseForm}
            onSaved={handleSavedShift}
            onDeleted={handleDeletedShift}
            onNotFound={handleShiftNotFound}
          />
        ) : null}

        <TeamSwitcherSheet
          open={switcherOpen}
          memberships={[...memberships]}
          activeTeamId={teamId}
          loading={meLoading}
          hasError={meHasError}
          onRetry={onRetryMe}
          onClose={() => setSwitcherOpen(false)}
          onSelectTeam={(membership) => {
            setSwitcherOpen(false);
            if (membership.teamId !== teamId) {
              setActiveTeamId(membership.teamId);
            }
          }}
        />

        <Snackbar
          testID="schedule-snackbar"
          open={Boolean(snackbarMessage)}
          message={snackbarMessage ?? ''}
          onClose={() => setSnackbarMessage(null)}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  skeletonContainer: {
    padding: 16,
    gap: 12,
  },
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    gap: 12,
  },
  dayHeadingWrap: {
    flex: 1,
    minWidth: 0,
  },
  scrollContent: {
    flexGrow: 1,
  },
  meErrorContainer: {
    flex: 1,
    justifyContent: 'center',
  },
  emptyState: {
    paddingHorizontal: 0,
  },
  skeletonStack: {
    gap: 12,
  },
  cardStack: {
    gap: 12,
  },
  fabContainer: {
    position: 'absolute',
    right: 16,
    bottom: 16,
  },
});
