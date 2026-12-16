/**
 * ROTA - Swaps Screen (Phase 22)
 * Pushed from Schedule TopAppBar; displays pending and historical swap requests
 * filtered by status chips (fill-only, no tick), with immediate Approve/Reject (Owner/Manager)
 * and Cancel (requester) actions, loading/empty/error states, and team-isolation handling.
 */

import { resolveMemberLabel } from '../lib/memberLabel';
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as ExpoRouter from 'expo-router';
import { useTheme } from '../theme';
import { Button } from '../components/actions/Button';
import { EmptyState } from '../components/feedback/EmptyState';
import { Skeleton } from '../components/feedback/Skeleton';
import { Snackbar } from '../components/feedback/Snackbar';
import { Screen } from '../components/layout/Screen';
import { TopAppBar } from '../components/navigation/TopAppBar';
import { Chip } from '../components/selection/Chip';
import {
  RemovedFromTeamDialog,
  RemovedNoticeHostContext,
} from '../components/rota/people/RemovedFromTeamDialog';
import {
  CoverOfferCard,
  type CoverOfferCardAction,
} from '../components/rota/scheduling/CoverOfferCard';
import { SwapCard, type SwapCardAction } from '../components/rota/scheduling/SwapCard';
import { ApiError } from '../lib/apiClient';
import { useAuthStore } from '../lib/authStore';
import { invalidateCoverRelatedQueries, useApproveCoverOfferMutation, useDeclineCoverOfferMutation, usePendingCoverOffersQuery, useWithdrawCoverOfferMutation } from '../lib/cover';
import { mapCoverMutationError } from '../lib/coverErrors';
import { resolveTeamTimeZone } from '../lib/shiftTime';
import { mapSwapLoadError, mapSwapMutationError } from '../lib/swapErrors';
import {
  useAcceptSwapMutation,
  useDeclineSwapMutation,
  useApproveSwapMutation,
  useCancelSwapMutation,
  useRejectSwapMutation,
  useTeamSwapsQuery,
  type SwapStatus,
} from '../lib/swaps';
import { handleTeam404RemovalCheck } from '../lib/teamRemoval';
import { useTeamMembersQuery, type TeamMembership } from '../lib/teams';
import { useTeamRouteSync } from '../lib/useTeamRouteSync';

const STATUS_FILTERS: readonly { status: SwapStatus; label: string }[] = [
  { status: 'PENDING', label: 'Pending' },
  { status: 'APPROVED', label: 'Approved' },
  { status: 'REJECTED', label: 'Declined' },
  { status: 'CANCELLED', label: 'Cancelled' },
];

const EMPTY_COPY: Record<SwapStatus, { title: string; body: string }> = {
  PENDING: {
    title: 'No pending swaps',
    body: 'New shift swap requests will appear here.',
  },
  APPROVED: {
    title: 'No approved swaps',
    body: 'Approved swap requests will appear here.',
  },
  REJECTED: {
    title: 'No declined swaps',
    body: 'Declined swap requests will appear here.',
  },
  CANCELLED: {
    title: 'No cancelled swaps',
    body: 'Cancelled swap requests will appear here.',
  },
};

const noopFocusEffect: typeof ExpoRouter.useFocusEffect = () => {};
const useSwapsFocusEffect =
  typeof ExpoRouter.useFocusEffect === 'function'
    ? ExpoRouter.useFocusEffect
    : noopFocusEffect;

export default function SwapsScreen(): React.ReactElement | null {
  const { theme } = useTheme();
  const { isPending, isError, meData, activeMembership, hasNoTeams, refetch } =
    useTeamRouteSync();
  const setActiveTeamId = useAuthStore((s) => s.setActiveTeamId);
  const teamSwitchEpoch = useAuthStore((s) => s.teamSwitchEpoch);
  const hasNoticeHost = useContext(RemovedNoticeHostContext);
  const router = ExpoRouter.useRouter();

  const navigateBackToSchedule = useCallback(() => {
    const canGoBackFn = (router as { canGoBack?: () => boolean }).canGoBack;
    if (typeof canGoBackFn === 'function') {
      if (canGoBackFn()) {
        router.back();
        return;
      }
      router.replace('/home/schedule' as ExpoRouter.Href);
      return;
    }
    router.back();
  }, [router]);

  if (hasNoTeams) {
    return null;
  }

  if (isPending && !meData) {
    return (
      <Screen testID="swaps-screen" includeBottomInset>
        <TopAppBar title="Swaps" navIcon="arrow_back" navLabel="Back" onNav={navigateBackToSchedule} />
        <View style={styles.skeletonList}>
          <Skeleton width="100%" height={112} />
          <Skeleton width="100%" height={112} />
        </View>
      </Screen>
    );
  }

  if (isError && !meData) {
    return (
      <Screen testID="swaps-screen" includeBottomInset>
        <TopAppBar title="Swaps" navIcon="arrow_back" navLabel="Back" onNav={navigateBackToSchedule} />
        <View style={[styles.meErrorContainer, { paddingHorizontal: theme.spacing.screenPadding }]}>
          <EmptyState
            testID="swaps-me-error-state"
            tone="error"
            icon="error"
            title="Could not load swap requests"
            style={styles.emptyState}
            actions={
              <Button
                testID="swaps-retry-button"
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
      <SwapsScreenContent
        key={`${activeMembership.teamId}-${teamSwitchEpoch}`}
        activeMembership={activeMembership}
        onBack={navigateBackToSchedule}
        setActiveTeamId={setActiveTeamId}
      />
      {!hasNoticeHost ? <RemovedFromTeamDialog /> : null}
    </>
  );
}

interface SwapsScreenContentProps {
  activeMembership: TeamMembership;
  onBack: () => void;
  setActiveTeamId: (teamId: string | null) => void;
}

function SwapsScreenContent({
  activeMembership,
  onBack,
  setActiveTeamId,
}: SwapsScreenContentProps): React.ReactElement {
  const { theme } = useTheme();
  const currentUser = useAuthStore((s) => s.user);
  const currentUserId = currentUser?.id;
  const currentUserEmail = currentUser?.email;
  const teamId = activeMembership.teamId;
  const canManage = activeMembership.role === 'OWNER' || activeMembership.role === 'MANAGER';
  const { timeZone: teamTimeZone } = useMemo(
    () => resolveTeamTimeZone(activeMembership.team.timeZone),
    [activeMembership.team.timeZone],
  );

  const [statusFilter, setStatusFilter] = useState<SwapStatus>('PENDING');
  const [inFlight, setInFlight] = useState<{ swapId: string; action: SwapCardAction } | null>(null);
  const [inFlightCover, setInFlightCover] = useState<{
    offerId: string;
    action: CoverOfferCardAction;
  } | null>(null);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [manualRefreshing, setManualRefreshing] = useState(false);

  const inFlightRef = useRef(false);
  const coverInFlightRef = useRef(false);
  const handled404ErrorRef = useRef<unknown>(null);

  const swapsQuery = useTeamSwapsQuery(teamId, statusFilter);
  const coverOffersQuery = usePendingCoverOffersQuery(teamId);
  const membersQuery = useTeamMembersQuery(teamId);
  const acceptMutation = useAcceptSwapMutation(teamId);
  const declineMutation = useDeclineSwapMutation(teamId);
  const approveMutation = useApproveSwapMutation(teamId);
  const rejectMutation = useRejectSwapMutation(teamId);
  const cancelMutation = useCancelSwapMutation(teamId);
  const approveCoverMutation = useApproveCoverOfferMutation(teamId);
  const declineCoverMutation = useDeclineCoverOfferMutation(teamId);
  const withdrawCoverMutation = useWithdrawCoverOfferMutation(teamId);

  const refetchRef = useRef({
    refetchSwaps: swapsQuery.refetch,
    refetchCoverOffers: coverOffersQuery.refetch,
    refetchMembers: membersQuery.refetch,
  });

  useEffect(() => {
    refetchRef.current = {
      refetchSwaps: swapsQuery.refetch,
      refetchCoverOffers: coverOffersQuery.refetch,
      refetchMembers: membersQuery.refetch,
    };
  }, [swapsQuery.refetch, coverOffersQuery.refetch, membersQuery.refetch]);

  useSwapsFocusEffect(
    useCallback(() => {
      void refetchRef.current.refetchSwaps();
      void refetchRef.current.refetchCoverOffers();
      void refetchRef.current.refetchMembers();
    }, []),
  );

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => {
      subscription.remove();
    };
  }, [onBack]);

  useEffect(() => {
    const err = swapsQuery.isError
      ? swapsQuery.error
      : coverOffersQuery.isError
        ? coverOffersQuery.error
        : membersQuery.isError
          ? membersQuery.error
          : null;
    if (!err || handled404ErrorRef.current === err) {
      return;
    }
    if (err instanceof ApiError && (err.status === 404 || err.code === 'NOT_FOUND')) {
      handled404ErrorRef.current = err;
      void handleTeam404RemovalCheck(teamId, activeMembership.team.name, setActiveTeamId);
    }
  }, [
    swapsQuery.isError,
    swapsQuery.error,
    coverOffersQuery.isError,
    coverOffersQuery.error,
    membersQuery.isError,
    membersQuery.error,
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

  const resolveMemberEmail = useCallback(
    (userId: string): string => resolveMemberLabel(userId, memberEmailByUserId),
    [memberEmailByUserId],
  );

  const swaps = useMemo(() => {
    const list = swapsQuery.data ?? [];
    return [...list].sort((a, b) => {
      const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
      if (!Number.isNaN(diff) && diff !== 0) {
        return diff;
      }
      return b.id.localeCompare(a.id);
    });
  }, [swapsQuery.data]);

  const pendingCoverOffers = useMemo(() => {
    const list = (coverOffersQuery.data ?? []).filter((item) => item.status === 'PENDING');
    return [...list].sort((a, b) => {
      const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
      if (!Number.isNaN(diff) && diff !== 0) {
        return diff;
      }
      return b.id.localeCompare(a.id);
    });
  }, [coverOffersQuery.data]);

  const handleRefresh = useCallback(async () => {
    setManualRefreshing(true);
    try {
      await Promise.all([
        swapsQuery.refetch(),
        coverOffersQuery.refetch(),
        membersQuery.refetch(),
      ]);
    } finally {
      setManualRefreshing(false);
    }
  }, [swapsQuery, coverOffersQuery, membersQuery]);

  const runCoverAction = useCallback(
    async (offerId: string, action: CoverOfferCardAction) => {
      if (coverInFlightRef.current || inFlightRef.current) {
        return;
      }
      coverInFlightRef.current = true;
      setInFlightCover({ offerId, action });
      try {
        if (action === 'approve') {
          await approveCoverMutation.mutateAsync(offerId);
          setSnackbarMessage('Cover offer approved.');
        } else if (action === 'decline') {
          await declineCoverMutation.mutateAsync(offerId);
          setSnackbarMessage('Cover offer declined.');
        } else {
          await withdrawCoverMutation.mutateAsync(offerId);
          setSnackbarMessage('Cover offer withdrawn.');
        }
      } catch (err: unknown) {
        const outcome = mapCoverMutationError(err, action);
        if (outcome.kind === 'quiet') {
          return;
        }
        if (outcome.kind === 'not_found') {
          const check = await handleTeam404RemovalCheck(
            teamId,
            activeMembership.team.name,
            setActiveTeamId,
          );
          if (!check.removed) {
            setSnackbarMessage(outcome.message);
            void invalidateCoverRelatedQueries(teamId);
          }
          return;
        }
        setSnackbarMessage(outcome.message);
        if (outcome.kind === 'already_resolved' || outcome.kind === 'conflict') {
          void invalidateCoverRelatedQueries(teamId);
        }
      } finally {
        coverInFlightRef.current = false;
        setInFlightCover(null);
      }
    },
    [
      approveCoverMutation,
      declineCoverMutation,
      withdrawCoverMutation,
      teamId,
      activeMembership.team.name,
      setActiveTeamId,
    ],
  );

  const runAction = useCallback(
    async (swapId: string, action: SwapCardAction) => {
      if (inFlightRef.current || coverInFlightRef.current) {
        return;
      }
      inFlightRef.current = true;
      setInFlight({ swapId, action });
      try {
        if (action === 'accept') {
          await acceptMutation.mutateAsync(swapId);
          setSnackbarMessage('Swap accepted.');
        } else if (action === 'decline') {
          await declineMutation.mutateAsync(swapId);
          setSnackbarMessage('Swap declined.');
        } else if (action === 'approve') {
          await approveMutation.mutateAsync(swapId);
          setSnackbarMessage('Swap approved.');
        } else if (action === 'reject') {
          await rejectMutation.mutateAsync(swapId);
          setSnackbarMessage('Swap declined.');
        } else {
          await cancelMutation.mutateAsync(swapId);
          setSnackbarMessage('Swap cancelled.');
        }
      } catch (err: unknown) {
        const outcome = mapSwapMutationError(err, action);
        if (outcome.kind === 'quiet') {
          return;
        }
        if (outcome.kind === 'not_found') {
          const check = await handleTeam404RemovalCheck(
            teamId,
            activeMembership.team.name,
            setActiveTeamId,
          );
          if (!check.removed) {
            setSnackbarMessage(outcome.message);
            void swapsQuery.refetch();
          }
          return;
        }
        setSnackbarMessage(outcome.message);
        if (outcome.kind === 'already_resolved' || outcome.kind === 'conflict') {
          void swapsQuery.refetch();
        }
      } finally {
        inFlightRef.current = false;
        setInFlight(null);
      }
    },
    [
      acceptMutation,
      declineMutation,
      approveMutation,
      rejectMutation,
      cancelMutation,
      teamId,
      activeMembership.team.name,
      setActiveTeamId,
      swapsQuery,
    ],
  );

  const loadErrorMessage =
    swapsQuery.isError && !swapsQuery.data ? mapSwapLoadError(swapsQuery.error) : null;
  const emptyStateCopy = EMPTY_COPY[statusFilter];

  return (
    <Screen testID="swaps-screen" includeBottomInset>
      <View style={styles.root}>
        <TopAppBar
          title={canManage ? 'Swaps' : 'My requests'}
          subtitle={activeMembership.team.name}
          navIcon="arrow_back"
          navLabel="Back"
          navTestID="swaps-back-button"
          onNav={onBack}
        />

        <View
          style={[
            styles.chipsBar,
            {
              borderBottomColor: theme.colors.outlineVariant,
              backgroundColor: theme.colors.surface,
            },
          ]}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsScrollContent}
          >
            {STATUS_FILTERS.map((item) => (
              <Chip
                key={item.status}
                testID={`swaps-filter-${item.status.toLowerCase()}`}
                type="filter"
                label={item.label}
                selected={statusFilter === item.status}
                onPress={() => setStatusFilter(item.status)}
              />
            ))}
          </ScrollView>
        </View>

        <ScrollView
          testID="swaps-scroll-view"
          contentContainerStyle={[
            styles.listContent,
            { padding: theme.spacing.screenPadding },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={manualRefreshing}
              onRefresh={() => {
                void handleRefresh();
              }}
              tintColor={theme.colors.primary}
              colors={[theme.colors.primary]}
            />
          }
        >
          {swapsQuery.isPending && !swapsQuery.data ? (
            <View testID="swaps-loading-skeleton" style={styles.skeletonList}>
              <Skeleton width="100%" height={132} />
              <Skeleton width="100%" height={132} />
            </View>
          ) : loadErrorMessage ? (
            <EmptyState
              testID="swaps-error-state"
              tone="error"
              icon="error"
              title="Could not load swap requests"
              style={styles.emptyState}
              actions={
                <Button
                  testID="swaps-list-retry-button"
                  variant="filled"
                  fullWidth
                  onPress={() => {
                    void swapsQuery.refetch();
                  }}
                >
                  Retry
                </Button>
              }
            >
              {loadErrorMessage}
            </EmptyState>
          ) : (
            <View style={styles.sectionsWrap}>
              {statusFilter === 'PENDING' && pendingCoverOffers.length > 0 ? (
                <View testID="swaps-cover-offers-section" style={styles.coverSection}>
                  <Text
                    testID="swaps-cover-offers-heading"
                    accessibilityRole="header"
                    style={{
                      fontFamily: theme.typography.titleMedium.fontFamily,
                      fontSize: theme.typography.titleMedium.fontSize,
                      lineHeight: theme.typography.titleMedium.lineHeight,
                      color: theme.colors.onSurface,
                    }}
                  >
                    Cover offers
                  </Text>
                  <View style={styles.cardList}>
                    {pendingCoverOffers.map((offer) => (
                      <CoverOfferCard
                        key={offer.id}
                        offer={offer}
                        teamTimeZone={teamTimeZone}
                        currentUserId={currentUserId}
                        resolveMemberEmail={resolveMemberEmail}
                        canManage={canManage}
                        activeAction={
                          inFlightCover?.offerId === offer.id ? inFlightCover.action : null
                        }
                        actionsDisabled={Boolean(
                          inFlight || (inFlightCover && inFlightCover.offerId !== offer.id),
                        )}
                        onApprove={(id) => {
                          void runCoverAction(id, 'approve');
                        }}
                        onDecline={(id) => {
                          void runCoverAction(id, 'decline');
                        }}
                        onWithdraw={(id) => {
                          void runCoverAction(id, 'withdraw');
                        }}
                      />
                    ))}
                  </View>
                </View>
              ) : null}

              {swaps.length === 0 ? (
                <EmptyState
                  testID="swaps-empty-state"
                  icon="swap_horiz"
                  tone={statusFilter === 'PENDING' ? 'primary' : 'neutral'}
                  title={emptyStateCopy.title}
                >
                  {emptyStateCopy.body}
                </EmptyState>
              ) : (
                <View style={styles.cardList}>
                  {swaps.map((swap) => (
                    <SwapCard
                      key={swap.id}
                      swap={swap}
                      teamTimeZone={teamTimeZone}
                      currentUserId={currentUserId}
                      resolveMemberEmail={resolveMemberEmail}
                      canManage={canManage}
                      activeAction={inFlight?.swapId === swap.id ? inFlight.action : null}
                      actionsDisabled={Boolean(
                        inFlightCover || (inFlight && inFlight.swapId !== swap.id),
                      )}
                      onAccept={(id) => { void runAction(id, 'accept'); }}
                      onDecline={(id) => { void runAction(id, 'decline'); }}
                      onApprove={(id) => {
                        void runAction(id, 'approve');
                      }}
                      onReject={(id) => {
                        void runAction(id, 'reject');
                      }}
                      onCancel={(id) => {
                        void runAction(id, 'cancel');
                      }}
                    />
                  ))}
                </View>
              )}
            </View>
          )}
        </ScrollView>

        <Snackbar
          testID="swaps-snackbar"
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
  chipsBar: {
    borderBottomWidth: 1,
  },
  chipsScrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  listContent: {
    flexGrow: 1,
  },
  meErrorContainer: {
    flex: 1,
    justifyContent: 'center',
  },
  emptyState: {
    paddingHorizontal: 0,
  },
  skeletonList: {
    gap: 12,
  },
  sectionsWrap: {
    gap: 16,
  },
  coverSection: {
    gap: 12,
  },
  cardList: {
    gap: 12,
    paddingBottom: 24,
  },
});
