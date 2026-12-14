/**
 * ROTA — Invite Deep Link, Preview & Accept Screen (Phase 16b, Decision 0040)
 * Handles rota://invite?token=... across closed, background, and active states.
 * - Validates token shape, persists token in expo-secure-store, strips URL params immediately.
 * - Signed out: fetches preview, shows "You're invited" with Create account / Sign in / Not now.
 * - Signed in: auto-accepts when autoAccept=true (after signup+verify or login), or fetches preview
 *   and asks "Join {teamName}?" when opened while already signed in.
 * - Handles 200 OK, 410 (refetch /me first), 403 FORBIDDEN (wrong account), 403 EMAIL_NOT_VERIFIED,
 *   401 (quiet), 429 Retry-After, 503, 500, and offline/timeout errors cleanly.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useTheme } from '../theme';
import { Screen } from '../components/layout/Screen';
import { TopAppBar } from '../components/navigation/TopAppBar';
import { Button } from '../components/actions/Button';
import { Alert } from '../components/feedback/Alert';
import { CircularProgress } from '../components/feedback/CircularProgress';
import { InvalidLink } from '../components/auth/InvalidLink';
import { StatusBadge } from '../components/rota/scheduling/StatusBadge';
import { ApiError } from '../lib/apiClient';
import { useAuthStore } from '../lib/authStore';
import { parseTokenParam } from '../lib/deepLinkParams';
import { formatRetryAfter } from '../lib/formatRetryAfter';
import { formatCountdown } from '../lib/formatCountdown';
import { hasSeenOnboarding } from '../lib/onboardingStore';
import { setPendingEmail } from '../lib/pendingEmailStore';
import { queryClient } from '../lib/queryClient';
import { showToast } from '../lib/toastStore';
import { useServerWakeNotice } from '../lib/useServerWakeNotice';
import {
  clearPendingInvite,
  hydratePendingInvite,
  isPendingInviteExpired,
  savePendingInvite,
  setPendingInviteAutoAccept,
  setPendingInvitePreview,
  usePendingInviteStore,
  type InvitePreview,
} from '../lib/pendingInviteStore';
import {
  ME_QUERY_KEY,
  acceptInvite,
  fetchMe,
  previewInvite,
  teamQueryKeys,
  type InviteRole,
  type MeData,
} from '../lib/teams';

interface InviteErrorBanner {
  status?: number;
  title: string;
  message: string;
}

type InvalidScreenState = {
  actionLabel: string;
  target: Href;
} | null;

function formatRoleLabel(role: InviteRole): string {
  return role === 'MANAGER' ? 'Manager' : 'Staff';
}

function mapRetryableError(
  err: unknown,
  fallbackTitle: string,
  fallbackMessage: string,
): {
  kind: '429' | 'error';
  retryAfter?: number;
  error: InviteErrorBanner;
} {
  if (err instanceof ApiError) {
    if (err.status === 429) {
      const waitSeconds = err.retryAfter ?? 60;
      return {
        kind: '429',
        retryAfter: waitSeconds,
        error: {
          status: 429,
          title: 'Too many requests',
          message: `Please wait ${formatRetryAfter(waitSeconds)} before trying again.`,
        },
      };
    }
    if (err.status === 503) {
      return {
        kind: 'error',
        error: {
          status: 503,
          title: 'Service busy',
          message: 'Service temporarily unavailable. Please try again.',
        },
      };
    }
    if (err.status >= 500) {
      return {
        kind: 'error',
        error: {
          status: err.status,
          title: 'Server error',
          message: 'Something went wrong on the server. Please try again.',
        },
      };
    }
    return {
      kind: 'error',
      error: {
        status: err.status,
        title: fallbackTitle,
        message: err.message || fallbackMessage,
      },
    };
  }

  const isTimeout =
    err instanceof Error &&
    (err.name === 'AbortError' || err.message.toLowerCase().includes('time'));
  return {
    kind: 'error',
    error: {
      title: isTimeout ? 'Request timed out' : 'Connection failed',
      message: isTimeout
        ? 'The server took too long to respond. Please check your connection and try again.'
        : 'Unable to connect to server. Please check your internet connection.',
    },
  };
}

function InviteLoadingView({
  testID,
  label,
  wakingServer = false,
  onNav,
}: {
  testID: string;
  label: string;
  wakingServer?: boolean;
  onNav: () => void;
}): React.ReactElement {
  const { theme } = useTheme();
  return (
    <Screen
      testID={testID}
      topAppBar={<TopAppBar navTestID="invite-back-button" onNav={onNav} />}
      scrollable
      contentContainerStyle={[
        styles.centeredContainer,
        { paddingHorizontal: theme.spacing.screenPadding },
      ]}
    >
      {wakingServer ? (
        <View style={styles.alertWrapper}>
          <Alert tone="info" title="Waking the server up">
            This can take up to a minute on free/dormant backend instances.
          </Alert>
        </View>
      ) : null}

      <View style={styles.loadingBlock}>
        <CircularProgress size={48} />
        <Text
          style={[
            styles.loadingText,
            {
              fontFamily: theme.typography.titleMedium.fontFamily,
              fontSize: theme.typography.titleMedium.fontSize,
              lineHeight: theme.typography.titleMedium.lineHeight,
              color: theme.colors.onSurface,
            },
          ]}
        >
          {label}
        </Text>
      </View>
    </Screen>
  );
}

function InviteErrorView({
  error,
  cooldown,
  onRetry,
  onNotNow,
  onNav,
}: {
  error: InviteErrorBanner;
  cooldown: number;
  onRetry: () => void;
  onNotNow: () => void;
  onNav: () => void;
}): React.ReactElement {
  const { theme } = useTheme();
  const displayMessage =
    cooldown > 0
      ? `Please wait ${formatRetryAfter(cooldown)} before trying again.`
      : error.message;

  return (
    <Screen
      testID="invite-screen"
      topAppBar={<TopAppBar navTestID="invite-back-button" onNav={onNav} />}
      scrollable
      contentContainerStyle={[
        styles.container,
        { paddingHorizontal: theme.spacing.screenPadding },
      ]}
    >
      <View style={styles.errorStack}>
        <Alert testID="invite-error-alert" tone="error" title={error.title}>
          {displayMessage}
        </Alert>

        <View style={styles.actions}>
          <Button
            testID="invite-retry-button"
            variant="filled"
            size="large"
            fullWidth
            disabled={cooldown > 0}
            onPress={onRetry}
          >
            {cooldown > 0 ? `Try again in ${formatCountdown(cooldown)}` : 'Try again'}
          </Button>

          <Button
            testID="invite-not-now-button"
            variant="text"
            size="large"
            fullWidth
            onPress={onNotNow}
          >
            Not now
          </Button>
        </View>
      </View>
    </Screen>
  );
}

function InviteDetailsCard({
  preview,
  signedInEmail,
}: {
  preview: InvitePreview;
  signedInEmail?: string | null;
}): React.ReactElement {
  const { theme } = useTheme();
  return (
    <View
      testID="invite-preview-card"
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.cardSurface,
          borderColor: theme.colors.outlineVariant,
          borderRadius: theme.components.cardRadius,
          padding: theme.spacing.cardPadding,
          gap: theme.spacing.space12,
        },
      ]}
    >
      <View style={styles.badgeRow}>
        <StatusBadge status={preview.role === 'MANAGER' ? 'manager' : 'staff'} />
      </View>

      <Text
        testID="invite-summary-text"
        style={[
          styles.summaryText,
          {
            fontFamily: theme.typography.titleMedium.fontFamily,
            fontSize: theme.typography.titleMedium.fontSize,
            lineHeight: theme.typography.titleMedium.lineHeight,
            color: theme.colors.onSurface,
          },
        ]}
      >
        {`Join ${preview.teamName} as ${formatRoleLabel(preview.role)}.`}
      </Text>

      <Text
        testID="invite-email-text"
        style={[
          styles.emailText,
          {
            fontFamily: theme.typography.bodyMedium.fontFamily,
            fontSize: theme.typography.bodyMedium.fontSize,
            lineHeight: theme.typography.bodyMedium.lineHeight,
            color: theme.colors.onSurfaceVariant,
          },
        ]}
      >
        {`Invite for ${preview.email}`}
      </Text>

      {signedInEmail ? (
        <Text
          testID="invite-signed-in-as-text"
          style={[
            styles.emailText,
            {
              fontFamily: theme.typography.bodySmall.fontFamily,
              fontSize: theme.typography.bodySmall.fontSize,
              lineHeight: theme.typography.bodySmall.lineHeight,
              color: theme.colors.onSurfaceVariant,
            },
          ]}
        >
          {`Signed in as ${signedInEmail}`}
        </Text>
      ) : null}
    </View>
  );
}

export default function InviteScreen(): React.ReactElement {
  const router = useRouter();
  const { theme } = useTheme();
  const params = useLocalSearchParams<{ token?: string | string[] }>();

  const status = useAuthStore((s) => s.status);
  const currentUser = useAuthStore((s) => s.user);
  const pendingToken = usePendingInviteStore((s) => s.token);
  const pendingSavedAt = usePendingInviteStore((s) => s.savedAt);
  const preview = usePendingInviteStore((s) => s.preview);
  const autoAccept = usePendingInviteStore((s) => s.autoAccept);
  const hydrated = usePendingInviteStore((s) => s.hydrated);

  const [previewLoading, setPreviewLoading] = useState(false);
  const [acceptLoading, setAcceptLoading] = useState(false);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [invalidState, setInvalidState] = useState<InvalidScreenState>(null);
  const [wrongAccount, setWrongAccount] = useState(false);
  const [previewError, setPreviewError] = useState<InviteErrorBanner | null>(null);
  const [acceptError, setAcceptError] = useState<InviteErrorBanner | null>(null);
  const [meRefetchPendingAfter410, setMeRefetchPendingAfter410] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [previewRetryCount, setPreviewRetryCount] = useState(0);
  const [acceptRetryCount, setAcceptRetryCount] = useState(0);

  const isFetchingPreviewRef = useRef(false);
  const isAcceptingRef = useRef(false);
  const isRefetchingAfter410Ref = useRef(false);
  const lastPreviewKeyRef = useRef<string | null>(null);
  const autoAcceptKeyRef = useRef<string | null>(null);
  const lastCapturedParamRef = useRef<string | null>(null);
  const invalidParamRedirectRef = useRef(false);
  const exitedOrCompletedRef = useRef(false);

  const isBusy = status === 'loading' || !hydrated || previewLoading || acceptLoading;
  const wakingServer = useServerWakeNotice(isBusy);

  // Hydrate pending invite on mount when screen launches standalone (e.g. cold deep link)
  useEffect(() => {
    void hydratePendingInvite();
  }, []);

  // Countdown timer for 429 rate-limit waits
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const navigateQuietFallback = useCallback(() => {
    if (status === 'signedIn') {
      router.replace('/home' as Href);
    } else {
      router.replace('/login');
    }
  }, [router, status]);

  const handleNavBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      navigateQuietFallback();
    }
  }, [router, navigateQuietFallback]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleNavBack();
      return true;
    });
    return () => sub.remove();
  }, [handleNavBack]);

  // Refetch GET /api/v1/me on signed-in 410 before clearing the pending invite
  const handleSignedIn410 = useCallback(async () => {
    if (isRefetchingAfter410Ref.current) {
      return;
    }
    isRefetchingAfter410Ref.current = true;
    setPreviewLoading(false);
    setAcceptLoading(true);
    setAcceptError(null);

    try {
      const freshMe = await queryClient.fetchQuery<MeData>({
        queryKey: ME_QUERY_KEY,
        queryFn: fetchMe,
        staleTime: 0,
      });

      const expectedTeamName = usePendingInviteStore.getState().preview?.teamName;
      exitedOrCompletedRef.current = true;
      await clearPendingInvite();

      const memberships = freshMe?.memberships ?? [];
      if (memberships.length > 0) {
        const matched = expectedTeamName
          ? memberships.find((m) => m.team.name === expectedTeamName)
          : undefined;
        if (matched) {
          useAuthStore.getState().setActiveTeamId(matched.teamId);
        }
        setMeRefetchPendingAfter410(false);
        setInvalidState({
          actionLabel: 'Continue',
          target: '/home' as Href,
        });
      } else {
        setMeRefetchPendingAfter410(false);
        const { firstRunSkippedUserId, user, setNeedsFirstRunCheck } = useAuthStore.getState();
        const noTeamTarget =
          firstRunSkippedUserId && firstRunSkippedUserId === user?.id ? '/home' : '/start';
        setNeedsFirstRunCheck(false);
        setInvalidState({
          actionLabel: 'Continue',
          target: noTeamTarget as Href,
        });
      }
    } catch {
      // Retain pending invite until /me check succeeds so user does not hit stale routing
      setMeRefetchPendingAfter410(true);
      setAcceptError({
        title: 'Could not verify invite status',
        message: 'Unable to check your team memberships. Please try again.',
      });
    } finally {
      setAcceptLoading(false);
      isRefetchingAfter410Ref.current = false;
    }
  }, []);

  // Capture incoming deep link token param, persist it, and immediately strip from route params
  useEffect(() => {
    const parsed = parseTokenParam(params.token);

    if (parsed.status === 'valid') {
      invalidParamRedirectRef.current = false;
      exitedOrCompletedRef.current = false;

      if (lastCapturedParamRef.current !== parsed.token) {
        lastCapturedParamRef.current = parsed.token;
        lastPreviewKeyRef.current = null;
        autoAcceptKeyRef.current = null;
        setInvalidState(null);
        setWrongAccount(false);
        setPreviewError(null);
        setAcceptError(null);
        setMeRefetchPendingAfter410(false);
        setCooldown(0);
        void savePendingInvite(parsed.token);
      }

      if (typeof router.setParams === 'function') {
        router.setParams({ token: undefined });
      }
      return;
    }

    if (parsed.status === 'empty' || parsed.status === 'invalid') {
      invalidParamRedirectRef.current = true;
      if (typeof router.setParams === 'function') {
        router.setParams({ token: undefined });
      }
      if (status !== 'loading' && hydrated) {
        navigateQuietFallback();
      }
    }
  }, [params.token, router, status, hydrated, navigateQuietFallback]);

  // If no incoming token and no active non-expired pending invite exists, exit quietly
  useEffect(() => {
    if (status === 'loading' || !hydrated) {
      return;
    }
    if (exitedOrCompletedRef.current || invalidState || invalidParamRedirectRef.current) {
      return;
    }

    const parsed = parseTokenParam(params.token);
    if (parsed.status === 'valid') {
      return;
    }

    if (!pendingToken) {
      navigateQuietFallback();
      return;
    }

    if (isPendingInviteExpired(pendingSavedAt)) {
      exitedOrCompletedRef.current = true;
      void clearPendingInvite().then(() => {
        navigateQuietFallback();
      });
    }
  }, [
    status,
    hydrated,
    params.token,
    pendingToken,
    pendingSavedAt,
    invalidState,
    navigateQuietFallback,
  ]);

  const runPreview = useCallback(
    async (tokenToPreview: string, signedInMode: boolean) => {
      if (isFetchingPreviewRef.current) {
        return;
      }
      isFetchingPreviewRef.current = true;
      setPreviewLoading(true);
      setPreviewError(null);

      try {
        const data = await previewInvite(tokenToPreview);
        await setPendingInvitePreview(data);
      } catch (err: unknown) {
        if (err instanceof ApiError && err.status === 410) {
          if (signedInMode) {
            isFetchingPreviewRef.current = false;
            await handleSignedIn410();
            return;
          }
          exitedOrCompletedRef.current = true;
          await clearPendingInvite();
          setInvalidState({
            actionLabel: 'Continue',
            target: '/login' as Href,
          });
          return;
        }

        const mapped = mapRetryableError(
          err,
          'Unable to load invite',
          'Unable to load this invite. Please try again.',
        );
        if (mapped.kind === '429') {
          setCooldown(mapped.retryAfter ?? 60);
        }
        setPreviewError(mapped.error);
      } finally {
        setPreviewLoading(false);
        isFetchingPreviewRef.current = false;
      }
    },
    [handleSignedIn410],
  );

  const runAccept = useCallback(
    async (tokenToAccept: string) => {
      if (isAcceptingRef.current || isRefetchingAfter410Ref.current) {
        return;
      }
      isAcceptingRef.current = true;
      setAcceptLoading(true);
      setAcceptError(null);
      setWrongAccount(false);
      setMeRefetchPendingAfter410(false);
      setCooldown(0);

      try {
        const result = await acceptInvite(tokenToAccept);
        exitedOrCompletedRef.current = true;
        await clearPendingInvite();

        useAuthStore.getState().clearFirstRunSkip();
        useAuthStore.getState().setActiveTeamId(result.team.id);
        showToast(`You joined ${result.team.name}.`);

        await queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
        await queryClient.invalidateQueries({
          queryKey: teamQueryKeys.members(result.team.id),
        });
        try {
          await queryClient.fetchQuery({
            queryKey: ME_QUERY_KEY,
            queryFn: fetchMe,
            staleTime: 0,
          });
        } catch {
          // Cache was invalidated; TeamScreen will reload on arrival
        }

        router.replace('/home' as Href);
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          if (err.status === 401) {
            // Session expiry clears tokens in apiClient; keep error quiet
            return;
          }

          if (err.status === 403 && err.code === 'EMAIL_NOT_VERIFIED') {
            await setPendingInviteAutoAccept(true);
            const signedInEmail = useAuthStore.getState().user?.email;
            if (signedInEmail) {
              setPendingEmail(signedInEmail);
            }
            router.replace('/verify-email-needed');
            return;
          }

          if (err.status === 403) {
            setWrongAccount(true);
            return;
          }

          if (err.status === 410) {
            isAcceptingRef.current = false;
            await handleSignedIn410();
            return;
          }
        }

        const mapped = mapRetryableError(
          err,
          'Could not accept invite',
          'Could not accept this invite. Please try again.',
        );
        if (mapped.kind === '429') {
          setCooldown(mapped.retryAfter ?? 60);
        }
        setAcceptError(mapped.error);
      } finally {
        setAcceptLoading(false);
        isAcceptingRef.current = false;
      }
    },
    [handleSignedIn410, router],
  );

  // Signed-out preview effect (fetches preview if not already loaded)
  useEffect(() => {
    if (status !== 'signedOut' || !hydrated || !pendingToken) {
      return;
    }
    if (exitedOrCompletedRef.current || invalidState || invalidParamRedirectRef.current) {
      return;
    }
    if (isPendingInviteExpired(pendingSavedAt)) {
      return;
    }
    if (preview && previewRetryCount === 0) {
      return;
    }

    const attemptKey = `out:${pendingToken}:${previewRetryCount}`;
    if (lastPreviewKeyRef.current === attemptKey) {
      return;
    }
    lastPreviewKeyRef.current = attemptKey;
    void runPreview(pendingToken, false);
  }, [
    status,
    hydrated,
    pendingToken,
    pendingSavedAt,
    preview,
    invalidState,
    previewRetryCount,
    runPreview,
  ]);

  // Signed-in autoAccept or preview-for-confirmation effect
  useEffect(() => {
    if (status !== 'signedIn' || !hydrated || !pendingToken) {
      return;
    }
    if (
      exitedOrCompletedRef.current ||
      invalidState ||
      wrongAccount ||
      meRefetchPendingAfter410 ||
      invalidParamRedirectRef.current
    ) {
      return;
    }
    if (isPendingInviteExpired(pendingSavedAt)) {
      return;
    }

    if (autoAccept) {
      const attemptKey = `accept:${pendingToken}:${acceptRetryCount}`;
      if (autoAcceptKeyRef.current === attemptKey) {
        return;
      }
      autoAcceptKeyRef.current = attemptKey;
      void runAccept(pendingToken);
      return;
    }

    if (!preview) {
      const previewKey = `in:${pendingToken}:${previewRetryCount}`;
      if (lastPreviewKeyRef.current === previewKey) {
        return;
      }
      lastPreviewKeyRef.current = previewKey;
      void runPreview(pendingToken, true);
    }
  }, [
    status,
    hydrated,
    pendingToken,
    pendingSavedAt,
    autoAccept,
    preview,
    invalidState,
    wrongAccount,
    meRefetchPendingAfter410,
    acceptRetryCount,
    previewRetryCount,
    runAccept,
    runPreview,
  ]);

  const handleRetryPreview = () => {
    if (!pendingToken || cooldown > 0 || isFetchingPreviewRef.current) {
      return;
    }
    setPreviewError(null);
    setPreviewRetryCount((c) => c + 1);
  };

  const handleRetryAccept = () => {
    if (!pendingToken || cooldown > 0 || isAcceptingRef.current || isRefetchingAfter410Ref.current) {
      return;
    }
    if (meRefetchPendingAfter410) {
      void handleSignedIn410();
      return;
    }
    setAcceptError(null);
    if (autoAccept) {
      setAcceptRetryCount((c) => c + 1);
    } else {
      void runAccept(pendingToken);
    }
  };

  const handleAcceptPress = () => {
    if (!pendingToken || isAcceptingRef.current || acceptLoading || switchingAccount) {
      return;
    }
    void runAccept(pendingToken);
  };

  const handleCreateAccount = async () => {
    await setPendingInviteAutoAccept(true);
    router.push('/signup');
  };

  const handleSignIn = async () => {
    await setPendingInviteAutoAccept(true);
    router.push('/login');
  };

  const handleSwitchAccount = async () => {
    if (switchingAccount || isAcceptingRef.current) {
      return;
    }
    setSwitchingAccount(true);
    try {
      await useAuthStore.getState().logout({ preservePendingInvite: true });
      setWrongAccount(false);
      setAcceptError(null);
      setAcceptLoading(false);
      setCooldown(0);
      autoAcceptKeyRef.current = null;
      lastPreviewKeyRef.current = null;
    } finally {
      setSwitchingAccount(false);
    }
  };

  const handleNotNow = async () => {
    exitedOrCompletedRef.current = true;
    await clearPendingInvite();

    if (status === 'signedIn') {
      let memberships = queryClient.getQueryData<MeData>(ME_QUERY_KEY)?.memberships;
      if (!memberships) {
        try {
          const freshMe = await queryClient.fetchQuery<MeData>({
            queryKey: ME_QUERY_KEY,
            queryFn: fetchMe,
          });
          memberships = freshMe.memberships;
        } catch {
          router.replace('/home' as Href);
          return;
        }
      }
      const { firstRunSkippedUserId, user, setNeedsFirstRunCheck } = useAuthStore.getState();
      const noTeamTarget =
        firstRunSkippedUserId && firstRunSkippedUserId === user?.id ? '/home' : '/start';
      if (memberships.length === 0) {
        setNeedsFirstRunCheck(false);
      }
      router.replace((memberships.length === 0 ? noTeamTarget : '/home') as Href);
      return;
    }

    const seen = await hasSeenOnboarding();
    router.replace(seen ? '/login' : '/onboarding');
  };

  if (status === 'loading' || !hydrated) {
    return (
      <InviteLoadingView
        testID="invite-loading-screen"
        label="Loading invite…"
        onNav={handleNavBack}
      />
    );
  }

  if (invalidState) {
    return (
      <Screen
        testID="invite-screen"
        topAppBar={<TopAppBar navTestID="invite-back-button" onNav={handleNavBack} />}
      >
        <InvalidLink
          testID="invite-invalid-link"
          title="This link is no longer valid"
          message="This invite may have expired or been cancelled. Ask the team Owner to send you a new one."
          actionLabel={invalidState.actionLabel}
          onAction={() => router.replace(invalidState.target)}
        />
      </Screen>
    );
  }

  if (status === 'signedIn' && wrongAccount) {
    return (
      <Screen
        testID="invite-wrong-account-screen"
        topAppBar={<TopAppBar navTestID="invite-back-button" onNav={handleNavBack} />}
      >
        <InvalidLink
          testID="invite-wrong-account"
          icon="user"
          tone="error"
          title="Wrong account"
          message="This invite was sent to a different email address."
          actionLabel="Sign out and switch account"
          onAction={handleSwitchAccount}
          secondaryActionLabel="Not now"
          onSecondaryAction={handleNotNow}
        />
      </Screen>
    );
  }

  if (previewLoading) {
    return (
      <InviteLoadingView
        testID="invite-loading-screen"
        label="Checking invite…"
        wakingServer={wakingServer}
        onNav={handleNavBack}
      />
    );
  }

  if (status === 'signedIn' && acceptLoading && autoAccept) {
    return (
      <InviteLoadingView
        testID="invite-accepting-screen"
        label={preview?.teamName ? `Joining ${preview.teamName}…` : 'Joining team…'}
        wakingServer={wakingServer}
        onNav={handleNavBack}
      />
    );
  }

  if (previewError) {
    return (
      <InviteErrorView
        error={previewError}
        cooldown={cooldown}
        onRetry={handleRetryPreview}
        onNotNow={handleNotNow}
        onNav={handleNavBack}
      />
    );
  }

  if (status === 'signedIn' && acceptError && (autoAccept || meRefetchPendingAfter410)) {
    return (
      <InviteErrorView
        error={acceptError}
        cooldown={cooldown}
        onRetry={handleRetryAccept}
        onNotNow={handleNotNow}
        onNav={handleNavBack}
      />
    );
  }

  if (status === 'signedOut' && preview) {
    return (
      <Screen
        testID="invite-screen"
        topAppBar={<TopAppBar navTestID="invite-back-button" onNav={handleNavBack} />}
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
                lineHeight: theme.typography.headlineMedium.lineHeight,
                color: theme.colors.onBackground,
              },
            ]}
          >
            You&apos;re invited
          </Text>
        </View>

        <InviteDetailsCard preview={preview} />

        <View style={styles.actions}>
          <Button
            testID="invite-create-account-button"
            variant="filled"
            size="large"
            fullWidth
            onPress={handleCreateAccount}
          >
            Create account
          </Button>

          <Button
            testID="invite-sign-in-button"
            variant="outlined"
            size="large"
            fullWidth
            onPress={handleSignIn}
          >
            Sign in
          </Button>

          <Button
            testID="invite-not-now-button"
            variant="text"
            size="large"
            fullWidth
            onPress={handleNotNow}
          >
            Not now
          </Button>
        </View>
      </Screen>
    );
  }

  if (status === 'signedIn' && preview) {
    const confirmErrorMessage =
      cooldown > 0
        ? `Please wait ${formatRetryAfter(cooldown)} before trying again.`
        : acceptError?.message;

    return (
      <Screen
        testID="invite-confirm-screen"
        topAppBar={<TopAppBar navTestID="invite-back-button" onNav={handleNavBack} />}
        scrollable
        contentContainerStyle={[
          styles.container,
          { paddingHorizontal: theme.spacing.screenPadding },
        ]}
      >
        <View style={styles.header}>
          <Text
            testID="invite-confirm-title"
            style={[
              styles.title,
              {
                fontFamily: theme.typography.headlineMedium.fontFamily,
                fontSize: theme.typography.headlineMedium.fontSize,
                lineHeight: theme.typography.headlineMedium.lineHeight,
                color: theme.colors.onBackground,
              },
            ]}
          >
            {`Join ${preview.teamName}?`}
          </Text>
        </View>

        {wakingServer ? (
          <View style={styles.alertWrapper}>
            <Alert tone="info" title="Waking the server up">
              This can take up to a minute on free/dormant backend instances.
            </Alert>
          </View>
        ) : null}

        {acceptError ? (
          <Alert testID="invite-error-alert" tone="error" title={acceptError.title}>
            {confirmErrorMessage}
          </Alert>
        ) : null}

        <InviteDetailsCard preview={preview} signedInEmail={currentUser?.email} />

        <View style={styles.actions}>
          <Button
            testID="invite-accept-button"
            variant="filled"
            size="large"
            fullWidth
            loading={acceptLoading}
            disabled={acceptLoading || cooldown > 0}
            onPress={acceptError ? handleRetryAccept : handleAcceptPress}
          >
            {cooldown > 0 ? `Try again in ${formatCountdown(cooldown)}` : 'Join team'}
          </Button>

          <Button
            testID="invite-not-now-button"
            variant="text"
            size="large"
            fullWidth
            disabled={acceptLoading}
            onPress={handleNotNow}
          >
            Not now
          </Button>
        </View>
      </Screen>
    );
  }

  return (
    <InviteLoadingView
      testID="invite-loading-screen"
      label="Loading invite…"
      onNav={handleNavBack}
    />
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    paddingTop: 24,
    paddingBottom: 40,
    gap: 24,
  },
  centeredContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingBottom: 40,
  },
  header: {
    gap: 8,
  },
  title: {
    includeFontPadding: false,
  },
  card: {
    borderWidth: 1,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  summaryText: {
    flexShrink: 1,
    includeFontPadding: false,
  },
  emailText: {
    flexShrink: 1,
    includeFontPadding: false,
  },
  actions: {
    gap: 12,
    width: '100%',
  },
  loadingBlock: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
    paddingVertical: 48,
  },
  loadingText: {
    includeFontPadding: false,
  },
  alertWrapper: {
    marginBottom: 8,
  },
  errorStack: {
    gap: 20,
    width: '100%',
  },
});
