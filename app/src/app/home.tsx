/**
 * ROTA — Signed-In Home Screen (Sub-Phase 10b-1)
 * User decision: Option A placeholder (PHASE-10-PLAN §2.2).
 * Displays authenticated user id, email, active session status badge,
 * and handles "Sign out" and "Sign out everywhere" with cache purge and redirection to /login.
 */

import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../theme';
import { Screen } from '../components/layout/Screen';
import { TopAppBar } from '../components/navigation/TopAppBar';
import { Button } from '../components/actions/Button';
import { Splash } from '../components/brand/Splash';
import { useAuthStore } from '../lib/authStore';
import { useMeQuery } from '../lib/teams';
import { isSpikesEnabled } from '../config/env';

export default function HomeScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const user = useAuthStore((s) => s.user);
  const activeTeamId = useAuthStore((s) => s.activeTeamId);
  const setActiveTeamId = useAuthStore((s) => s.setActiveTeamId);
  const logout = useAuthStore((s) => s.logout);
  const logoutAll = useAuthStore((s) => s.logoutAll);

  const [loggingOut, setLoggingOut] = useState(false);
  const [loggingOutAll, setLoggingOutAll] = useState(false);

  // TanStack Query for user profile and team memberships
  const { data: meData } = useMeQuery();

  // If user has no teams, route to Create Team screen
  useEffect(() => {
    if (meData?.memberships && meData.memberships.length === 0) {
      router.replace('/create-team');
    }
  }, [meData, router]);

  // Keep active team id in Zustand store
  useEffect(() => {
    if (meData?.memberships && meData.memberships.length > 0) {
      const active =
        meData.memberships.find((m) => m.teamId === activeTeamId) ?? meData.memberships[0];
      if (active.teamId !== activeTeamId) {
        setActiveTeamId(active.teamId);
      }
    }
  }, [meData, activeTeamId, setActiveTeamId]);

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
  if (meData?.memberships && meData.memberships.length === 0) {
    return <Splash isWaking={false} testID="home-loading-splash" />;
  }

  const activeMembership =
    meData?.memberships?.find((m) => m.teamId === activeTeamId) ?? meData?.memberships?.[0];

  return (
    <Screen
      topAppBar={<TopAppBar title="Rota" />}
      scrollable
      contentContainerStyle={[
        styles.container,
        { paddingHorizontal: theme.spacing.screenPadding },
      ]}
    >
      <View style={styles.header}>
        <Text
          style={[
            styles.title,
            {
              fontFamily: theme.typography.headlineMedium.fontFamily,
              fontSize: theme.typography.headlineMedium.fontSize,
              color: theme.colors.onBackground,
            },
          ]}
        >
          Welcome
        </Text>
        <Text
          style={[
            styles.subtitle,
            {
              fontFamily: theme.typography.bodyMedium.fontFamily,
              fontSize: theme.typography.bodyMedium.fontSize,
              color: theme.colors.onSurfaceVariant,
            },
          ]}
        >
          Milestone 1 Authenticated Session
        </Text>
      </View>

      {/* User Information Card */}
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

        {activeMembership && (
          <>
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
        )}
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
      {isSpikesEnabled() && (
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
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingTop: 16,
    paddingBottom: 40,
  },
  header: {
    marginBottom: 24,
  },
  title: {
    fontWeight: '700',
    marginBottom: 8,
    includeFontPadding: false,
  },
  subtitle: {
    includeFontPadding: false,
  },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    gap: 16,
    marginBottom: 24,
  },
  cardRow: {
    gap: 4,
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
