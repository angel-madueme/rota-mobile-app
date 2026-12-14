/**
 * ROTA - Your Invites Screen (/invites, Decision 0054)
 * Displays pending invites sent to the signed-in user's verified email,
 * supports accepting an invite by id, and lets the user paste an invite link or token.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useTheme } from '../theme';
import { KeyboardAwareScreen } from '../components/core/KeyboardAwareScreen';
import { TopAppBar } from '../components/navigation/TopAppBar';
import { Button } from '../components/actions/Button';
import { TextField } from '../components/inputs/TextField';
import { Alert } from '../components/feedback/Alert';
import { EmptyState } from '../components/feedback/EmptyState';
import { Skeleton } from '../components/feedback/Skeleton';
import { Snackbar } from '../components/feedback/Snackbar';
import { StatusBadge } from '../components/rota/scheduling/StatusBadge';
import { ApiError } from '../lib/apiClient';
import { useAuthStore } from '../lib/authStore';
import { parseInviteLinkInput } from '../lib/deepLinkParams';
import { formatRetryAfter } from '../lib/formatRetryAfter';
import { setPendingEmail } from '../lib/pendingEmailStore';
import { savePendingInvite } from '../lib/pendingInviteStore';
import { queryClient } from '../lib/queryClient';
import { showToast } from '../lib/toastStore';
import {
  ME_QUERY_KEY,
  acceptInviteById,
  fetchMe,
  teamQueryKeys,
  useUserPendingInvitesQuery,
  type UserPendingInvite,
} from '../lib/teams';

function getBackFallbackHref(from: string | string[] | undefined): Href {
  const source = Array.isArray(from) ? from[0] : from;
  if (source === 'team') return '/home/team' as Href;
  if (source === 'schedule') return '/home/schedule' as Href;
  if (source === 'activity') return '/home/activity' as Href;
  return '/start' as Href;
}

export default function YourInvitesScreen(): React.ReactElement {
  const router = useRouter();
  const params = useLocalSearchParams<{ from?: string | string[] }>();
  const { theme } = useTheme();
  const currentUser = useAuthStore((s) => s.user);

  const invitesQuery = useUserPendingInvitesQuery();

  const [refreshing, setRefreshing] = useState(false);
  const [acceptingInviteId, setAcceptingInviteId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [linkInput, setLinkInput] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);

  const isAcceptingRef = useRef(false);

  const handleBack = useCallback(() => {
    const canGoBackFn = (router as { canGoBack?: () => boolean }).canGoBack;
    if (typeof canGoBackFn === 'function' && canGoBackFn()) {
      router.back();
      return;
    }
    router.replace(getBackFallbackHref(params.from));
  }, [router, params.from]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!isAcceptingRef.current) {
        handleBack();
      }
      return true;
    });
    return () => sub.remove();
  }, [handleBack]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await invitesQuery.refetch();
    } finally {
      setRefreshing(false);
    }
  }, [invitesQuery]);

  const handleAcceptInvite = useCallback(
    async (invite: UserPendingInvite) => {
      if (isAcceptingRef.current || acceptingInviteId) {
        return;
      }

      isAcceptingRef.current = true;
      setAcceptingInviteId(invite.id);
      setActionError(null);

      try {
        const result = await acceptInviteById(invite.id);
        useAuthStore.getState().clearFirstRunSkip();
        useAuthStore.getState().setActiveTeamId(result.team.id);
        showToast(`You joined ${result.team.name}.`);

        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY }),
          queryClient.invalidateQueries({
            queryKey: teamQueryKeys.userPendingInvites(currentUser?.id),
          }),
          queryClient.invalidateQueries({
            queryKey: teamQueryKeys.members(result.team.id),
          }),
        ]);

        try {
          await queryClient.fetchQuery({
            queryKey: ME_QUERY_KEY,
            queryFn: fetchMe,
            staleTime: 0,
          });
        } catch {
          // Cache invalidated; home tabs will load cleanly.
        }

        router.replace('/home' as Href);
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          if (err.status === 401) {
            return;
          }
          if (err.status === 403 && err.code === 'EMAIL_NOT_VERIFIED') {
            if (currentUser?.email) {
              setPendingEmail(currentUser.email);
            }
            router.replace('/verify-email-needed');
            return;
          }
          if (err.status === 404) {
            setSnackbarMessage('That invite is no longer available.');
            await invitesQuery.refetch();
            return;
          }
          if (err.status === 410 || err.code === 'TOKEN_USED') {
            setSnackbarMessage('This invite link is no longer valid.');
            await invitesQuery.refetch();
            return;
          }
          if (err.status === 429) {
            const waitSeconds = err.retryAfter ?? 60;
            setActionError(
              `Too many requests. Please wait ${formatRetryAfter(waitSeconds)} before trying again.`,
            );
            return;
          }
          if (err.status === 503) {
            setActionError('Service temporarily unavailable. Please try again.');
            return;
          }
          setActionError(err.message || 'Could not accept invite. Please try again.');
          return;
        }

        setActionError('Could not reach the server. Check your connection and try again.');
      } finally {
        setAcceptingInviteId(null);
        isAcceptingRef.current = false;
      }
    },
    [acceptingInviteId, currentUser, invitesQuery, router],
  );

  const handlePasteContinue = useCallback(async () => {
    if (isAcceptingRef.current || acceptingInviteId) {
      return;
    }

    const parsed = parseInviteLinkInput(linkInput);
    if (parsed.status === 'empty') {
      setLinkError('Paste an invite link to continue.');
      return;
    }
    if (parsed.status !== 'valid') {
      setLinkError('Enter a valid invite link.');
      return;
    }

    setLinkError(null);
    await savePendingInvite(parsed.token);
    router.push('/invite' as Href);
  }, [acceptingInviteId, linkInput, router]);

  const invites = invitesQuery.data ?? [];
  const showInitialLoading = invitesQuery.isLoading && !invitesQuery.data;
  const showLoadError = invitesQuery.isError && !invitesQuery.data;

  return (
    <View style={styles.root}>
      <KeyboardAwareScreen
        testID="your-invites-screen"
        baseBottomPadding={theme.spacing.space32}
        topAppBar={
          <TopAppBar
            testID="your-invites-top-bar"
            title="Your invites"
            navIcon="arrow_back"
            navLabel="Back"
            navTestID="your-invites-back-button"
            onNav={acceptingInviteId ? undefined : handleBack}
          />
        }
        scrollViewProps={{
          refreshControl: (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                void handleRefresh();
              }}
              colors={[theme.colors.primary]}
              tintColor={theme.colors.primary}
            />
          ),
        }}
        contentContainerStyle={[
          styles.content,
          {
            paddingHorizontal: theme.spacing.screenPadding,
            paddingTop: theme.spacing.space16,
            gap: theme.spacing.sectionGap,
          },
        ]}
      >
        {actionError ? (
          <Alert
            testID="your-invites-action-error"
            tone="error"
            onClose={() => setActionError(null)}
          >
            {actionError}
          </Alert>
        ) : null}

        {showInitialLoading ? (
          <View testID="your-invites-loading" style={{ gap: theme.spacing.space12 }}>
            <Skeleton width="100%" height={92} />
            <Skeleton width="100%" height={92} />
          </View>
        ) : showLoadError ? (
          <EmptyState
            testID="your-invites-error"
            compact
            tone="error"
            icon="error"
            title="Could not load invites"
            actions={
              <Button
                testID="your-invites-retry-button"
                variant="filled"
                onPress={() => {
                  void invitesQuery.refetch();
                }}
              >
                Retry
              </Button>
            }
          >
            Check your connection and try again.
          </EmptyState>
        ) : invites.length === 0 ? (
          <EmptyState
            testID="your-invites-empty"
            compact
            icon="mail"
            title="No invites yet"
          >
            Invites sent to your email show up here. Ask your manager to send one.
          </EmptyState>
        ) : (
          <View style={{ gap: theme.spacing.space12 }}>
            {invites.map((invite) => {
              const isAcceptingThis = acceptingInviteId === invite.id;
              return (
                <View
                  key={invite.id}
                  testID={`invite-row-${invite.id}`}
                  style={[
                    styles.inviteCard,
                    {
                      backgroundColor: theme.colors.cardSurface,
                      borderColor: theme.colors.outlineVariant,
                      borderRadius: theme.components.cardRadius,
                      padding: theme.spacing.cardPadding,
                      gap: theme.spacing.space12,
                    },
                  ]}
                >
                  <View style={styles.inviteHeader}>
                    <View style={styles.inviteInfo}>
                      <Text
                        testID={`invite-row-team-${invite.id}`}
                        style={{
                          fontFamily: theme.typography.titleMedium.fontFamily,
                          fontSize: theme.typography.titleMedium.fontSize,
                          lineHeight: theme.typography.titleMedium.lineHeight,
                          color: theme.colors.onSurface,
                        }}
                      >
                        {invite.teamName}
                      </Text>
                      <StatusBadge
                        status={invite.role === 'MANAGER' ? 'manager' : 'staff'}
                        testID={`invite-row-role-${invite.id}`}
                      />
                    </View>

                    <Button
                      testID={`invite-row-accept-${invite.id}`}
                      variant="filled"
                      size="medium"
                      loading={isAcceptingThis}
                      disabled={Boolean(acceptingInviteId)}
                      onPress={() => {
                        void handleAcceptInvite(invite);
                      }}
                    >
                      Accept
                    </Button>
                  </View>
                </View>
              );
            })}
          </View>
        )}

        <View
          style={[
            styles.pasteSection,
            {
              borderTopColor: theme.colors.outlineVariant,
              paddingTop: theme.spacing.sectionGap,
              gap: theme.spacing.space12,
            },
          ]}
        >
          <TextField
            testID="paste-invite-link-input"
            label="Paste invite link"
            value={linkInput}
            onChangeText={(text) => {
              setLinkInput(text);
              if (linkError) setLinkError(null);
            }}
            placeholder="https://... or invite code"
            autoCapitalize="none"
            error={linkError}
            disabled={Boolean(acceptingInviteId)}
          />

          <Button
            testID="paste-invite-continue-button"
            variant="outlined"
            size="large"
            fullWidth
            disabled={Boolean(acceptingInviteId)}
            onPress={() => {
              void handlePasteContinue();
            }}
          >
            Continue
          </Button>
        </View>
      </KeyboardAwareScreen>

      <Snackbar
        testID="your-invites-snackbar"
        open={Boolean(snackbarMessage)}
        message={snackbarMessage ?? ''}
        onClose={() => setSnackbarMessage(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
  },
  inviteCard: {
    borderWidth: 1,
  },
  inviteHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  inviteInfo: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 8,
  },
  pasteSection: {
    borderTopWidth: 1,
  },
});
