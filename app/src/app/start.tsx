/**
 * ROTA - First-Run Choice Screen (/start, Decision 0054)
 * Shown after sign-up/verify, login, or cold launch for a verified user with no team.
 * Uses the approved soft top wash background (GradientBackground), two single-tap option
 * cards (Create a team / Join a team), and a session-only "Skip for now" link.
 */

import React, { useEffect } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useTheme } from '../theme';
import { GradientBackground } from '../components/layout/GradientBackground';
import { useScreenInsets } from '../components/layout/Screen';
import { Icon } from '../components/core/Icon';
import { useAuthStore } from '../lib/authStore';
import {
  isPendingInviteExpired,
  usePendingInviteStore,
} from '../lib/pendingInviteStore';
import { useMeQuery, useUserPendingInvitesQuery } from '../lib/teams';

export default function FirstRunChoiceScreen(): React.ReactElement {
  const router = useRouter();
  const { theme } = useTheme();
  const insets = useScreenInsets();

  const status = useAuthStore((s) => s.status);
  const skipFirstRun = useAuthStore((s) => s.skipFirstRun);
  const pendingToken = usePendingInviteStore((s) => s.token);
  const pendingSavedAt = usePendingInviteStore((s) => s.savedAt);
  const pendingHydrated = usePendingInviteStore((s) => s.hydrated);

  const { data: meData } = useMeQuery();
  const pendingInvitesQuery = useUserPendingInvitesQuery(
    status === 'signedIn' && (!meData || meData.memberships.length === 0),
  );

  // Active deep-linked invite takes precedence over first-run choice
  useEffect(() => {
    if (pendingHydrated && pendingToken && !isPendingInviteExpired(pendingSavedAt)) {
      router.replace('/invite' as Href);
    }
  }, [pendingHydrated, pendingToken, pendingSavedAt, router]);

  // If the signed-in user already has a team, enter the app directly
  useEffect(() => {
    if (meData?.memberships && meData.memberships.length > 0) {
      useAuthStore.getState().clearFirstRunSkip();
      useAuthStore.getState().setActiveTeamId(meData.memberships[0].teamId);
      router.replace('/home' as Href);
    }
  }, [meData, router]);

  const inviteCount = pendingInvitesQuery.data?.length ?? 0;
  const joinSubtitle =
    inviteCount === 1
      ? '1 invite waiting for you.'
      : inviteCount > 1
        ? `${inviteCount} invites waiting for you.`
        : 'Accept an invite and see your shifts.';

  const handleSkip = () => {
    skipFirstRun();
    router.replace('/home' as Href);
  };

  return (
    <GradientBackground testID="first-run-screen">
      <View
        style={[
          styles.outer,
          {
            paddingTop: (insets.top ?? 0) + theme.spacing.space24,
            paddingBottom: (insets.bottom ?? 0) + theme.spacing.space24,
            paddingHorizontal: theme.spacing.screenPadding,
          },
        ]}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingTop: theme.spacing.space48, gap: theme.spacing.space24 },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ gap: theme.spacing.space8 }}>
            <Text
              testID="first-run-title"
              accessibilityRole="header"
              style={{
                fontFamily: theme.typography.headlineLarge.fontFamily,
                fontSize: theme.typography.headlineLarge.fontSize,
                lineHeight: theme.typography.headlineLarge.lineHeight,
                color: theme.colors.onBackground,
              }}
            >
              Welcome to Rota
            </Text>
            <Text
              testID="first-run-subtitle"
              style={{
                fontFamily: theme.typography.bodyLarge.fontFamily,
                fontSize: theme.typography.bodyLarge.fontSize,
                lineHeight: theme.typography.bodyLarge.lineHeight,
                color: theme.colors.onPrimaryContainer,
              }}
            >
              How would you like to start?
            </Text>
          </View>

          <View style={{ gap: theme.spacing.space16 }}>
            <Pressable
              testID="first-run-create-team-card"
              accessibilityRole="button"
              accessibilityLabel="Create a team. Plan shifts and invite your staff."
              onPress={() => router.push('/create-team?from=start' as Href)}
              style={({ pressed }) => [
                styles.card,
                {
                  backgroundColor: pressed
                    ? theme.colors.surfaceContainerHigh
                    : theme.colors.cardSurface,
                  borderColor: theme.colors.outlineVariant,
                  borderRadius: theme.components.cardRadius,
                  padding: theme.spacing.cardPadding,
                  gap: theme.spacing.space16,
                },
              ]}
            >
              <View
                style={[
                  styles.iconTile,
                  {
                    backgroundColor: theme.colors.primaryContainer,
                    borderRadius: theme.shape.medium,
                  },
                ]}
              >
                <Icon
                  name="user-plus"
                  size={24}
                  color={theme.colors.onPrimaryContainer}
                />
              </View>

              <View style={[styles.cardTextCol, { gap: theme.spacing.space4 }]}>
                <Text
                  style={{
                    fontFamily: theme.typography.titleMedium.fontFamily,
                    fontSize: theme.typography.titleMedium.fontSize,
                    lineHeight: theme.typography.titleMedium.lineHeight,
                    color: theme.colors.onSurface,
                  }}
                >
                  Create a team
                </Text>
                <Text
                  style={{
                    fontFamily: theme.typography.bodyMedium.fontFamily,
                    fontSize: theme.typography.bodyMedium.fontSize,
                    lineHeight: theme.typography.bodyMedium.lineHeight,
                    color: theme.colors.onSurfaceVariant,
                  }}
                >
                  Plan shifts and invite your staff.
                </Text>
              </View>

              <Icon
                name="chevron-right"
                size={20}
                color={theme.colors.onSurfaceVariant}
              />
            </Pressable>

            <Pressable
              testID="first-run-join-team-card"
              accessibilityRole="button"
              accessibilityLabel={`Join a team. ${joinSubtitle}`}
              onPress={() => router.push('/invites?from=start' as Href)}
              style={({ pressed }) => [
                styles.card,
                {
                  backgroundColor: pressed
                    ? theme.colors.surfaceContainerHigh
                    : theme.colors.cardSurface,
                  borderColor: theme.colors.outlineVariant,
                  borderRadius: theme.components.cardRadius,
                  padding: theme.spacing.cardPadding,
                  gap: theme.spacing.space16,
                },
              ]}
            >
              <View
                style={[
                  styles.iconTile,
                  {
                    backgroundColor: theme.colors.secondaryContainer,
                    borderRadius: theme.shape.medium,
                  },
                ]}
              >
                <Icon
                  name="mail"
                  size={24}
                  color={theme.colors.onSecondaryContainer}
                />
              </View>

              <View style={[styles.cardTextCol, { gap: theme.spacing.space4 }]}>
                <Text
                  style={{
                    fontFamily: theme.typography.titleMedium.fontFamily,
                    fontSize: theme.typography.titleMedium.fontSize,
                    lineHeight: theme.typography.titleMedium.lineHeight,
                    color: theme.colors.onSurface,
                  }}
                >
                  Join a team
                </Text>
                <Text
                  testID="first-run-join-team-subtitle"
                  style={{
                    fontFamily: theme.typography.bodyMedium.fontFamily,
                    fontSize: theme.typography.bodyMedium.fontSize,
                    lineHeight: theme.typography.bodyMedium.lineHeight,
                    color: theme.colors.onSurfaceVariant,
                  }}
                >
                  {joinSubtitle}
                </Text>
              </View>

              <Icon
                name="chevron-right"
                size={20}
                color={theme.colors.onSurfaceVariant}
              />
            </Pressable>
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <Pressable
            testID="first-run-skip-button"
            accessibilityRole="button"
            accessibilityLabel="Skip for now"
            onPress={handleSkip}
            style={({ pressed }) => [
              styles.skipLink,
              {
                minHeight: theme.spacing.touchTarget,
                borderRadius: theme.shape.small,
                backgroundColor: pressed
                  ? theme.colors.surfaceContainerLow
                  : 'transparent',
                paddingHorizontal: theme.spacing.space16,
              },
            ]}
          >
            <Text
              testID="first-run-skip-text"
              style={{
                fontFamily: theme.typography.labelLarge.fontFamily,
                fontSize: theme.typography.labelLarge.fontSize,
                lineHeight: theme.typography.labelLarge.lineHeight,
                color: theme.colors.textPrimaryAccessible,
              }}
            >
              Skip for now
            </Text>
          </Pressable>
        </View>
      </View>
    </GradientBackground>
  );
}

const styles = StyleSheet.create({
  outer: {
    flex: 1,
    justifyContent: 'space-between',
  },
  scrollContent: {
    flexGrow: 1,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    minHeight: 76,
  },
  iconTile: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cardTextCol: {
    flex: 1,
  },
  footer: {
    alignItems: 'center',
    paddingTop: 12,
  },
  skipLink: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
