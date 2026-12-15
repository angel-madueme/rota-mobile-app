import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import * as ExpoRouter from 'expo-router';
import { useTheme } from '../../theme';
import { Screen } from '../../components/layout/Screen';
import { TopAppBar } from '../../components/navigation/TopAppBar';
import { Skeleton } from '../../components/feedback/Skeleton';
import { EmptyState } from '../../components/feedback/EmptyState';
import { Alert } from '../../components/feedback/Alert';
import { Button } from '../../components/actions/Button';
import { Divider } from '../../components/containment/ListItem';
import { ActivityRow } from '../../components/rota/scheduling/ActivityRow';
import { TeamSwitcherSheet } from '../../components/rota/people/TeamSwitcherSheet';
import { RemovedFromTeamDialog, RemovedNoticeHostContext } from '../../components/rota/people/RemovedFromTeamDialog';
import { TeamlessEmptyState } from '../../components/rota/people/TeamlessEmptyState';
import { useTeamRouteSync } from '../../lib/useTeamRouteSync';
import { useAuthStore } from '../../lib/authStore';
import { useTeamMembersQuery, type TeamMembership } from '../../lib/teams';
import { useTeamActivityQuery, activityErrorMessage } from '../../lib/activity';
import { ApiError } from '../../lib/apiClient';
import { handleTeam404RemovalCheck } from '../../lib/teamRemoval';
import { resolveTeamTimeZone } from '../../lib/shiftTime';

const noopFocusEffect: typeof ExpoRouter.useFocusEffect = () => {};
const useActivityFocusEffect = ExpoRouter.useFocusEffect ?? noopFocusEffect;

function ActivitySeparator(): React.ReactElement {
  return <View testID="activity-divider" accessible={false}
    importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
    <Divider />
  </View>;
}

function ActivityLoading(): React.ReactElement {
  const { theme } = useTheme();
  return <View testID="activity-loading" style={{
    padding: theme.spacing.screenPadding, gap: theme.spacing.space16,
  }}>
    {[0, 1, 2].map((key) => <Skeleton key={key} height={theme.spacing.space72} />)}
  </View>;
}

function ActivityError({ error, onRetry, footer = false }: {
  error: unknown; onRetry: () => void; footer?: boolean;
}): React.ReactElement {
  const { theme } = useTheme();
  const emptyState = (
    <EmptyState
      testID={footer ? 'activity-next-error' : 'activity-error'}
      tone="error"
      icon="error"
      title="Could not load activity"
      compact={footer}
      style={footer ? undefined : { paddingHorizontal: 0 }}
      actions={
        <Button
          testID={footer ? 'activity-next-retry' : 'activity-retry'}
          fullWidth={!footer}
          onPress={onRetry}
        >
          Retry
        </Button>
      }
    >
      {activityErrorMessage(error)}
    </EmptyState>
  );

  if (footer) {
    return emptyState;
  }

  return (
    <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: theme.spacing.screenPadding }}>
      {emptyState}
    </View>
  );
}

export default function ActivityScreen(): React.ReactElement | null {
  const sync = useTeamRouteSync();
  const epoch = useAuthStore((s) => s.teamSwitchEpoch);
  const hasNoticeHost = useContext(RemovedNoticeHostContext);
  if (sync.hasNoTeams) {
    return (
      <>
        <Screen
          testID="activity-screen"
          includeBottomInset={false}
          topAppBar={<TopAppBar testID="activity-top-bar" title="Activity" />}
          scrollable
        >
          <TeamlessEmptyState fromTab="activity" />
        </Screen>
        {!hasNoticeHost ? <RemovedFromTeamDialog /> : null}
      </>
    );
  }
  if (!sync.meData || !sync.activeMembership) {
    return <Screen includeBottomInset={false}>
      {sync.isError
        ? <ActivityError error={sync.error} onRetry={() => { void sync.refetch(); }} />
        : <ActivityLoading />}
    </Screen>;
  }
  return <>
    <ActivityContent key={`${sync.activeMembership.teamId}-${epoch}`}
      membership={sync.activeMembership} memberships={sync.meData.memberships}
      meLoading={sync.isFetching} meHasError={sync.isError}
      retryMe={() => { void sync.refetch(); }} />
    {!hasNoticeHost ? <RemovedFromTeamDialog /> : null}
  </>;
}

function ActivityContent({ membership, memberships, meLoading, meHasError, retryMe }: {
  membership: TeamMembership; memberships: TeamMembership[];
  meLoading: boolean; meHasError: boolean; retryMe: () => void;
}): React.ReactElement {
  const { theme } = useTheme();
  const teamId = membership.teamId;
  const feed = useTeamActivityQuery(teamId);
  const roster = useTeamMembersQuery(teamId);
  const setActiveTeamId = useAuthStore((s) => s.setActiveTeamId);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const resolved = useMemo(() => resolveTeamTimeZone(membership.team.timeZone),
    [membership.team.timeZone]);
  // Cached roster data after a failed reload does not prove someone was removed.
  const rosterEmails = useMemo(() => roster.isSuccess && !roster.isError
    ? new Map(roster.data.map((member) => [member.user.email, member.user.email]))
    : undefined, [roster.data, roster.isSuccess, roster.isError]);
  const checked404 = useRef<unknown>(null);
  useEffect(() => {
    const error = [feed.error, roster.error].find(
      (item) => item instanceof ApiError && item.status === 404,
    );
    if (!error || checked404.current === error) return;
    checked404.current = error;
    void handleTeam404RemovalCheck(teamId, membership.team.name, setActiveTeamId).catch(() => {
      // Keep the retry card when membership verification cannot reach the server.
      checked404.current = null;
    });
  }, [feed.error, roster.error, teamId, membership.team.name, setActiveTeamId]);

  const { refetch: refetchFeed } = feed;
  const { refetch: refetchRoster } = roster;
  useActivityFocusEffect(useCallback(() => {
    void refetchFeed();
    void refetchRoster();
  }, [refetchFeed, refetchRoster]));

  const refresh = async () => {
    setRefreshing(true);
    try { await feed.refresh(); } finally { setRefreshing(false); }
  };
  const footer = feed.isFetchingNextPage
    ? <ActivityIndicator testID="activity-next-loading" color={theme.colors.primary} />
    : feed.isFetchNextPageError && feed.error
      ? <ActivityError footer error={feed.error} onRetry={() => { void feed.loadNext(); }} />
      : feed.items.length > 0 && !feed.hasNextPage
        ? <Text testID="activity-end" style={{
            ...theme.typography.bodySmall, textAlign: 'center', color: theme.colors.onSurfaceVariant,
          }}>You are all caught up</Text>
        : null;

  return <Screen testID="activity-screen" includeBottomInset={false}
    topAppBar={<TopAppBar title={membership.team.name} subtitle="Activity" actions={[{
      icon: 'chevron-down', label: 'Switch team', onPress: () => setSwitcherOpen(true),
    }]} />}>
    <View style={{ flex: 1 }}>
      {resolved.usedFallback ? <Alert testID="activity-tz-fallback-alert" tone="info">
        {`This team has no time zone configured. Showing times in your device time zone (${resolved.timeZone}).`}
      </Alert> : null}
      {feed.error && feed.data && !feed.isFetchNextPageError ?
        <ActivityError error={feed.error} onRetry={() => { void feed.refresh(); }} /> : null}
      {feed.isPending ? <ActivityLoading /> : feed.isError && !feed.data
        ? <ActivityError error={feed.error} onRetry={() => { void feed.refresh(); }} />
        : <FlashList testID="activity-list"
          data={feed.items} keyExtractor={(item) => item.id} getItemType={(item) => item.type}
          renderItem={({ item }) => <ActivityRow event={item}
            rosterEmails={rosterEmails} timeZone={resolved.timeZone} />}
          ItemSeparatorComponent={ActivitySeparator}
          onEndReached={() => {
            if (!feed.isFetchNextPageError) void feed.loadNext();
          }}
          onEndReachedThreshold={0.5}
          refreshing={refreshing} onRefresh={() => { void refresh(); }}
          maintainVisibleContentPosition={{ disabled: true }}
          contentContainerStyle={{
            paddingHorizontal: theme.spacing.screenPadding, paddingBottom: theme.spacing.space32,
          }}
          ListEmptyComponent={<EmptyState title="No activity yet" icon="file-text"
            testID="activity-empty">Shifts and swaps will appear here.</EmptyState>}
          ListFooterComponent={footer}
        />}
    </View>
    <TeamSwitcherSheet open={switcherOpen} memberships={memberships} activeTeamId={teamId}
      loading={meLoading} hasError={meHasError} onRetry={retryMe}
      onSelectTeam={(next) => { setSwitcherOpen(false); setActiveTeamId(next.teamId); }}
      onClose={() => setSwitcherOpen(false)} />
  </Screen>;
}
