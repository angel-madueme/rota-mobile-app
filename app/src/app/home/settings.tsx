/**
 * ROTA — Settings Tab Screen (Phase 15, moved from home.tsx)
 * Preserves account email, user ID, active session badge, active team details,
 * Sign out / Sign out everywhere session actions, and empty-membership /create-team gate.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../theme';
import { Screen } from '../../components/layout/Screen';
import { TopAppBar } from '../../components/navigation/TopAppBar';
import { Button } from '../../components/actions/Button';
import { Icon } from '../../components/core/Icon';
import { Snackbar } from '../../components/feedback/Snackbar';
import { Splash } from '../../components/brand/Splash';
import { TeamSwitcherSheet } from '../../components/rota/people/TeamSwitcherSheet';
import { ApiError } from '../../lib/apiClient';
import { useAuthStore } from '../../lib/authStore';
import { queryClient } from '../../lib/queryClient';
import { useRemovedNoticeStore } from '../../lib/removedNoticeStore';
import {
  fetchMe,
  ME_QUERY_KEY,
  resolveActiveMembership,
  type MeData,
  type TeamMembership,
} from '../../lib/teams';
import { useTeamRouteSync } from '../../lib/useTeamRouteSync';
import { isSpikesEnabled } from '../../config/env';

export default function SettingsScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const user = useAuthStore((s) => s.user);
  const setActiveTeamId = useAuthStore((s) => s.setActiveTeamId);
  const logout = useAuthStore((s) => s.logout);
  const logoutAll = useAuthStore((s) => s.logoutAll);

  const [loggingOut, setLoggingOut] = useState(false);
  const [loggingOutAll, setLoggingOutAll] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [isRefreshingMe, setIsRefreshingMe] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const fetchSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const { meData, activeMembership, hasNoTeams } = useTeamRouteSync();
  const removedNotice = useRemovedNoticeStore((s) => s.notice);
  const memberships = meData?.memberships ?? [];
  const hasMultipleTeams = memberships.length >= 2;

  const runFreshMeFetch = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setRefreshError(false);
    setIsRefreshingMe(true);
    try {
      await queryClient.fetchQuery({
        queryKey: ME_QUERY_KEY,
        queryFn: fetchMe,
        staleTime: 0,
      });
      if (!mountedRef.current || fetchSeqRef.current !== seq) return;
      setRefreshError(false);
    } catch (error) {
      if (!mountedRef.current || fetchSeqRef.current !== seq) return;
      // 401 UNAUTHENTICATED: stay quiet and let apiClient handle session expiry.
      if (
        error instanceof ApiError &&
        (error.status === 401 || error.code === 'UNAUTHENTICATED')
      ) {
        return;
      }
      setRefreshError(true);
    } finally {
      if (mountedRef.current && fetchSeqRef.current === seq) {
        setIsRefreshingMe(false);
      }
    }
  }, []);

  const handleOpenSwitcher = useCallback(() => {
    setSwitcherOpen(true);
    void runFreshMeFetch();
  }, [runFreshMeFetch]);

  const handleCloseSwitcher = useCallback(() => {
    fetchSeqRef.current += 1;
    setSwitcherOpen(false);
  }, []);

  const handleSelectTeam = useCallback(
    (membership: TeamMembership) => {
      if (membership.teamId === activeMembership?.teamId) {
        fetchSeqRef.current += 1;
        setSwitcherOpen(false);
        return;
      }

      const latestMe = queryClient.getQueryData<MeData>(ME_QUERY_KEY) ?? meData;
      const target = resolveActiveMembership(latestMe, membership.teamId);
      if (!target) {
        fetchSeqRef.current += 1;
        setSwitcherOpen(false);
        return;
      }

      setActiveTeamId(target.teamId);
      fetchSeqRef.current += 1;
      setSwitcherOpen(false);
      setSnackbarMessage(`Switched to ${target.team.name}.`);
    },
    [activeMembership?.teamId, meData, setActiveTeamId],
  );

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      router.replace('/login');
    } finally {
      setLoggingOut(false);
    }
  };

  const handleLogoutAll = async () => {
    setLoggingOutAll(true);
    try {
      await logoutAll();
      router.replace('/login');
    } finally {
      setLoggingOutAll(false);
    }
  };

  // If memberships is confirmed empty, show splash while redirecting to /create-team
  if (hasNoTeams) {
    return <Splash isWaking={false} testID="home-loading-splash" />;
  }

  return (
    <View style={styles.root}>
      <Screen
        topAppBar={<TopAppBar title="Settings" />}
        scrollable
        contentContainerStyle={[
          styles.container,
          { paddingHorizontal: theme.spacing.screenPadding },
        ]}
      >
      {/* Account & Session Card */}
      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.colors.surfaceContainerLowest,
            borderColor: theme.colors.outlineVariant,
          },
        ]}
      >
        <View style={styles.cardRow}>
          <Text
            style={[
              styles.label,
              {
                fontFamily: theme.typography.labelMedium.fontFamily,
                fontSize: theme.typography.labelMedium.fontSize,
                color: theme.colors.onSurfaceVariant,
              },
            ]}
          >
            Signed in as
          </Text>
          <Text
            style={[
              styles.value,
              {
                fontFamily: theme.typography.bodyLarge.fontFamily,
                fontSize: theme.typography.bodyLarge.fontSize,
                color: theme.colors.onSurface,
              },
            ]}
          >
            {user?.email || 'Unknown email'}
          </Text>
        </View>

        <View style={styles.cardRow}>
          <Text
            style={[
              styles.label,
              {
                fontFamily: theme.typography.labelMedium.fontFamily,
                fontSize: theme.typography.labelMedium.fontSize,
                color: theme.colors.onSurfaceVariant,
              },
            ]}
          >
            User ID
          </Text>
          <Text
            style={[
              styles.valueMono,
              {
                fontFamily: theme.typography.bodySmall.fontFamily,
                fontSize: theme.typography.bodySmall.fontSize,
                color: theme.colors.onSurfaceVariant,
              },
            ]}
          >
            {user?.id || '—'}
          </Text>
        </View>

        <View style={styles.cardRow}>
          <Text
            style={[
              styles.label,
              {
                fontFamily: theme.typography.labelMedium.fontFamily,
                fontSize: theme.typography.labelMedium.fontSize,
                color: theme.colors.onSurfaceVariant,
              },
            ]}
          >
            Status
          </Text>
          <View
            style={[
              styles.statusBadge,
              { backgroundColor: theme.colors.successContainer },
            ]}
          >
            <Text
              style={[
                styles.statusText,
                {
                  fontFamily: theme.typography.labelSmall.fontFamily,
                  fontSize: theme.typography.labelSmall.fontSize,
                  color: theme.colors.onSuccessContainer,
                },
              ]}
            >
              Active session
            </Text>
          </View>
        </View>

        {activeMembership ? (
          <>
            {hasMultipleTeams ? (
              <Pressable
                testID="settings-switch-team-row"
                accessibilityRole="button"
                accessibilityLabel={`Switch team, current team ${activeMembership.team.name}`}
                onPress={handleOpenSwitcher}
                style={({ pressed }) => [
                  styles.switchTeamRow,
                  { borderRadius: theme.shape.small },
                  pressed
                    ? { backgroundColor: theme.colors.surfaceContainerHigh }
                    : undefined,
                ]}
              >
                <View style={[styles.cardRow, styles.switchTeamTextCol]}>
                  <Text
                    style={[
                      styles.label,
                      {
                        fontFamily: theme.typography.labelMedium.fontFamily,
                        fontSize: theme.typography.labelMedium.fontSize,
                        color: theme.colors.onSurfaceVariant,
                      },
                    ]}
                  >
                    Team
                  </Text>
                  <Text
                    testID="home-team-name"
                    style={[
                      styles.value,
                      {
                        fontFamily: theme.typography.bodyLarge.fontFamily,
                        fontSize: theme.typography.bodyLarge.fontSize,
                        color: theme.colors.onSurface,
                      },
                    ]}
                  >
                    {activeMembership.team.name}
                  </Text>
                </View>
                <Icon
                  name="chevron-right"
                  size={24}
                  color={theme.colors.onSurfaceVariant}
                />
              </Pressable>
            ) : (
              <View style={styles.cardRow}>
                <Text
                  style={[
                    styles.label,
                    {
                      fontFamily: theme.typography.labelMedium.fontFamily,
                      fontSize: theme.typography.labelMedium.fontSize,
                      color: theme.colors.onSurfaceVariant,
                    },
                  ]}
                >
                  Team
                </Text>
                <Text
                  testID="home-team-name"
                  style={[
                    styles.value,
                    {
                      fontFamily: theme.typography.bodyLarge.fontFamily,
                      fontSize: theme.typography.bodyLarge.fontSize,
                      color: theme.colors.onSurface,
                    },
                  ]}
                >
                  {activeMembership.team.name}
                </Text>
              </View>
            )}

            <View style={styles.cardRow}>
              <Text
                style={[
                  styles.label,
                  {
                    fontFamily: theme.typography.labelMedium.fontFamily,
                    fontSize: theme.typography.labelMedium.fontSize,
                    color: theme.colors.onSurfaceVariant,
                  },
                ]}
              >
                Role
              </Text>
              <Text
                testID="home-user-role"
                style={[
                  styles.value,
                  {
                    fontFamily: theme.typography.bodyLarge.fontFamily,
                    fontSize: theme.typography.bodyLarge.fontSize,
                    color: theme.colors.onSurface,
                  },
                ]}
              >
                {activeMembership.role}
              </Text>
            </View>
          </>
        ) : null}
      </View>

      {/* Session Actions */}
      <View style={styles.actions}>
        <Button
          testID="home-logout-button"
          variant="filled"
          size="large"
          fullWidth
          leadingIcon="logout"
          loading={loggingOut}
          disabled={loggingOut || loggingOutAll}
          onPress={handleLogout}
        >
          Sign out
        </Button>

        <Button
          testID="home-logout-all-button"
          variant="outlined"
          size="large"
          fullWidth
          destructive
          leadingIcon="devices"
          loading={loggingOutAll}
          disabled={loggingOut || loggingOutAll}
          onPress={handleLogoutAll}
        >
          Sign out everywhere
        </Button>
      </View>

      {/* Diagnostics / Spikes if enabled */}
      {isSpikesEnabled() ? (
        <View
          style={[
            styles.spikesSection,
            { borderTopColor: theme.colors.outlineVariant },
          ]}
        >
          <Text
            style={[
              styles.spikesTitle,
              {
                fontFamily: theme.typography.titleSmall.fontFamily,
                fontSize: theme.typography.titleSmall.fontSize,
                color: theme.colors.onSurfaceVariant,
              },
            ]}
          >
            Developer Diagnostics
          </Text>
          <View style={styles.spikeButtons}>
            <Button
              variant="tonal"
              size="small"
              onPress={() => router.push('/showcase')}
            >
              Showcase (10a-1)
            </Button>
            <Button
              variant="tonal"
              size="small"
              onPress={() => router.push('/spike-push')}
            >
              Push spike
            </Button>
            <Button
              variant="tonal"
              size="small"
              onPress={() => router.push('/spike-s3')}
            >
              Deep link spike
            </Button>
          </View>
        </View>
      ) : null}
      </Screen>

      <TeamSwitcherSheet
        open={switcherOpen && !removedNotice}
        memberships={memberships}
        activeTeamId={activeMembership?.teamId ?? null}
        loading={isRefreshingMe && memberships.length === 0}
        hasError={refreshError}
        onRetry={() => {
          void runFreshMeFetch();
        }}
        onSelectTeam={handleSelectTeam}
        onClose={handleCloseSwitcher}
      />

      {snackbarMessage ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.snackbarWrap,
            {
              paddingHorizontal: theme.spacing.screenPadding,
              bottom: theme.spacing.space16,
            },
          ]}
        >
          <Snackbar
            testID="settings-snackbar"
            open
            message={snackbarMessage}
            onClose={() => setSnackbarMessage(null)}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingTop: 16,
    paddingBottom: 40,
  },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    gap: 16,
    marginBottom: 24,
  },
  root: {
    flex: 1,
  },
  cardRow: {
    gap: 4,
  },
  switchTeamRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    gap: 12,
  },
  switchTeamTextCol: {
    flex: 1,
    minWidth: 0,
  },
  snackbarWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  label: {
    includeFontPadding: false,
  },
  value: {
    fontWeight: '600',
    includeFontPadding: false,
  },
  valueMono: {
    includeFontPadding: false,
  },
  statusBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    marginTop: 4,
  },
  statusText: {
    fontWeight: '600',
    includeFontPadding: false,
  },
  actions: {
    gap: 12,
    marginBottom: 32,
  },
  spikesSection: {
    borderTopWidth: 1,
    paddingTop: 16,
    gap: 12,
  },
  spikesTitle: {
    includeFontPadding: false,
  },
  spikeButtons: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
});
