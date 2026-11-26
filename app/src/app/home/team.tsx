/**
 * ROTA — Team Tab Screen (Phase 15)
 * Displays the active team header and sorted team roster ("Members") for every role.
 * Owner-only invite controls and pending invites list arrive in the next commit.
 */

import React, { useCallback, useMemo, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme';
import { Screen } from '../../components/layout/Screen';
import { TopAppBar } from '../../components/navigation/TopAppBar';
import { Button } from '../../components/actions/Button';
import { EmptyState } from '../../components/feedback/EmptyState';
import { Skeleton } from '../../components/feedback/Skeleton';
import { Divider, ListItem } from '../../components/containment/ListItem';
import {
  StatusBadge,
  type StatusBadgeStatus,
} from '../../components/rota/scheduling/StatusBadge';
import { Splash } from '../../components/brand/Splash';
import { useAuthStore } from '../../lib/authStore';
import { useTeamRouteSync } from '../../lib/useTeamRouteSync';
import {
  sortTeamMembers,
  useTeamMembersQuery,
  type TeamRole,
} from '../../lib/teams';

function roleToBadgeStatus(role: TeamRole): StatusBadgeStatus {
  if (role === 'OWNER') return 'owner';
  if (role === 'MANAGER') return 'manager';
  return 'staff';
}

export default function TeamScreen(): React.ReactElement {
  const { theme } = useTheme();
  const currentUserId = useAuthStore((s) => s.user?.id);

  const {
    meData,
    isLoading: meLoading,
    isError: meError,
    refetch: refetchMe,
    activeMembership,
    hasNoTeams,
  } = useTeamRouteSync();

  const teamId = activeMembership?.teamId ?? null;
  const membersQuery = useTeamMembersQuery(teamId);
  const [manualRefreshing, setManualRefreshing] = useState(false);

  const sortedMembers = useMemo(
    () => sortTeamMembers(membersQuery.data ?? []),
    [membersQuery.data],
  );

  const handleRefresh = useCallback(async () => {
    setManualRefreshing(true);
    try {
      await refetchMe();
      if (teamId) {
        await membersQuery.refetch();
      }
    } finally {
      setManualRefreshing(false);
    }
  }, [refetchMe, membersQuery, teamId]);

  const handleRetry = useCallback(async () => {
    await refetchMe();
    if (teamId) {
      await membersQuery.refetch();
    }
  }, [refetchMe, membersQuery, teamId]);

  if (hasNoTeams) {
    return <Splash isWaking={false} testID="team-loading-splash" />;
  }

  const teamName = activeMembership?.team.name ?? 'Team';
  const showInitialLoading =
    (meLoading && !meData) ||
    (Boolean(teamId) && membersQuery.isLoading && !membersQuery.data);
  const showError =
    (meError && !meData) ||
    (Boolean(teamId) && membersQuery.isError && !membersQuery.data);

  return (
    <Screen
      testID="team-screen"
      includeBottomInset={false}
      topAppBar={<TopAppBar testID="team-top-bar" title={teamName} />}
      scrollable
      scrollViewProps={{
        refreshControl: (
          <RefreshControl
            refreshing={manualRefreshing}
            onRefresh={handleRefresh}
            colors={[theme.colors.primary]}
            tintColor={theme.colors.primary}
          />
        ),
      }}
      contentContainerStyle={[
        styles.container,
        {
          paddingHorizontal: theme.spacing.screenPadding,
          paddingTop: theme.spacing.space16,
          paddingBottom: theme.spacing.space24,
        },
      ]}
    >
      {showInitialLoading ? (
        <View testID="team-loading-skeleton" style={styles.skeletonGroup}>
          <Skeleton height={20} width={110} radius={6} />
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.cardSurface,
                borderColor: theme.colors.outlineVariant,
                borderRadius: theme.components.cardRadius,
              },
            ]}
          >
            <View style={styles.skeletonRow}>
              <Skeleton height={20} width="65%" />
              <Skeleton height={24} width={72} radius={12} />
            </View>
            <Divider />
            <View style={styles.skeletonRow}>
              <Skeleton height={20} width="55%" />
              <Skeleton height={24} width={80} radius={12} />
            </View>
          </View>
        </View>
      ) : showError ? (
        <EmptyState
          testID="team-error-state"
          tone="error"
          icon="alert-circle"
          title="Could not load team"
          actions={
            <Button
              testID="team-retry-button"
              variant="filled"
              onPress={handleRetry}
            >
              Retry
            </Button>
          }
        >
          Unable to connect to server. Please check your internet connection.
        </EmptyState>
      ) : (
        <View style={styles.section}>
          <Text
            accessibilityRole="header"
            style={[
              styles.sectionTitle,
              {
                fontFamily: theme.typography.titleMedium.fontFamily,
                fontSize: theme.typography.titleMedium.fontSize,
                lineHeight: theme.typography.titleMedium.lineHeight,
                color: theme.colors.onBackground,
              },
            ]}
          >
            Members
          </Text>

          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.cardSurface,
                borderColor: theme.colors.outlineVariant,
                borderRadius: theme.components.cardRadius,
              },
            ]}
          >
            {sortedMembers.length === 0 ? (
              <EmptyState compact icon="users" title="No members yet">
                Team members appear here once they join.
              </EmptyState>
            ) : (
              sortedMembers.map((member, index) => {
                const isSelf = Boolean(currentUserId && member.userId === currentUserId);
                return (
                  <React.Fragment key={member.id}>
                    {index > 0 ? <Divider /> : null}
                    <ListItem
                      testID={`member-row-${member.userId}`}
                      headline={member.user.email}
                      lines={1}
                      trailing={
                        <View style={styles.badges}>
                          {isSelf ? (
                            <StatusBadge
                              testID={`member-you-tag-${member.userId}`}
                              status="mine"
                              label="You"
                            />
                          ) : null}
                          <StatusBadge
                            testID={`member-role-badge-${member.userId}`}
                            status={roleToBadgeStatus(member.role)}
                          />
                        </View>
                      }
                    />
                  </React.Fragment>
                );
              })
            )}
          </View>
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
  },
  skeletonGroup: {
    gap: 12,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    gap: 12,
  },
  section: {
    gap: 12,
  },
  sectionTitle: {
    includeFontPadding: false,
  },
  card: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
  },
});
