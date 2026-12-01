/**
 * ROTA — Invite Deep Link & Preview/Accept Screen (Phase 16b, Decision 0040)
 * Handles rota://invite?token=... across closed, background, and active states.
 * Validates token shape, stores token in expo-secure-store, strips URL params immediately,
 * and shows preview details (Create account / Sign in / Not now) when signed out.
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
import { useServerWakeNotice } from '../lib/useServerWakeNotice';
import {
  clearPendingInvite,
  hydratePendingInvite,
  isPendingInviteExpired,
  savePendingInvite,
  setPendingInviteAutoAccept,
  setPendingInvitePreview,
  usePendingInviteStore,
} from '../lib/pendingInviteStore';
import { previewInvite, type InviteRole } from '../lib/teams';

interface InviteErrorBanner {
  status?: number;
  title: string;
  message: string;
}

function formatRoleLabel(role: InviteRole): string {
  return role === 'MANAGER' ? 'Manager' : 'Staff';
}

function mapNetworkOrServerError(err: unknown, fallbackMessage: string): {
  kind: '410' | '429' | 'error';
  retryAfter?: number;
  error?: InviteErrorBanner;
} {
  if (err instanceof ApiError) {
    if (err.status === 410) {
      return { kind: '410' };
    }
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
        title: 'Unable to load invite',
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

export default function InviteScreen(): React.ReactElement {
  const router = useRouter();
  const { theme } = useTheme();
  const params = useLocalSearchParams<{ token?: string | string[] }>();

  const status = useAuthStore((s) => s.status);
  const pendingToken = usePendingInviteStore((s) => s.token);
  const pendingSavedAt = usePendingInviteStore((s) => s.savedAt);
  const preview = usePendingInviteStore((s) => s.preview);
  const hydrated = usePendingInviteStore((s) => s.hydrated);

  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewInvalid, setPreviewInvalid] = useState(false);
  const [previewError, setPreviewError] = useState<InviteErrorBanner | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [previewRetryCount, setPreviewRetryCount] = useState(0);

  const isFetchingPreviewRef = useRef(false);
  const lastPreviewKeyRef = useRef<string | null>(null);
  const lastCapturedParamRef = useRef<string | null>(null);
  const invalidParamRedirectRef = useRef(false);
  const dismissedRef = useRef(false);

  const isBusy = status === 'loading' || !hydrated || previewLoading;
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

  // Capture incoming deep link token param, persist it, and immediately strip from route params
  useEffect(() => {
    const parsed = parseTokenParam(params.token);

    if (parsed.status === 'valid') {
      invalidParamRedirectRef.current = false;
      dismissedRef.current = false;

      if (lastCapturedParamRef.current !== parsed.token) {
        lastCapturedParamRef.current = parsed.token;
        lastPreviewKeyRef.current = null;
        setPreviewInvalid(false);
        setPreviewError(null);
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
    if (dismissedRef.current || previewInvalid || invalidParamRedirectRef.current) {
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
    previewInvalid,
    navigateQuietFallback,
  ]);

  // Load unauthenticated invite preview when signed out and preview is not yet loaded
  const runPreview = useCallback(async (tokenToPreview: string) => {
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
      const mapped = mapNetworkOrServerError(err, 'Unable to load this invite. Please try again.');
      if (mapped.kind === '410') {
        await clearPendingInvite();
        setPreviewInvalid(true);
      } else if (mapped.kind === '429') {
        setCooldown(mapped.retryAfter ?? 60);
        setPreviewError(mapped.error ?? null);
      } else {
        setPreviewError(mapped.error ?? null);
      }
    } finally {
      setPreviewLoading(false);
      isFetchingPreviewRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (status !== 'signedOut' || !hydrated || !pendingToken) {
      return;
    }
    if (dismissedRef.current || previewInvalid || invalidParamRedirectRef.current) {
      return;
    }
    if (isPendingInviteExpired(pendingSavedAt)) {
      return;
    }

    const attemptKey = `${pendingToken}:${previewRetryCount}`;
    if (lastPreviewKeyRef.current === attemptKey) {
      return;
    }
    lastPreviewKeyRef.current = attemptKey;
    void runPreview(pendingToken);
  }, [
    status,
    hydrated,
    pendingToken,
    pendingSavedAt,
    preview,
    previewInvalid,
    previewRetryCount,
    runPreview,
  ]);

  const handleRetryPreview = () => {
    if (!pendingToken || cooldown > 0 || isFetchingPreviewRef.current) {
      return;
    }
    setPreviewError(null);
    setPreviewRetryCount((c) => c + 1);
  };

  const handleCreateAccount = async () => {
    await setPendingInviteAutoAccept(true);
    router.push('/signup');
  };

  const handleSignIn = async () => {
    await setPendingInviteAutoAccept(true);
    router.push('/login');
  };

  const handleNotNow = async () => {
    dismissedRef.current = true;
    await clearPendingInvite();
    if (status === 'signedIn') {
      router.replace('/home' as Href);
      return;
    }
    const seen = await hasSeenOnboarding();
    router.replace(seen ? '/login' : '/onboarding');
  };

  if (status === 'loading' || !hydrated) {
    return (
      <Screen
        testID="invite-loading-screen"
        topAppBar={<TopAppBar navTestID="invite-back-button" onNav={handleNavBack} />}
        contentContainerStyle={[
          styles.centeredContainer,
          { paddingHorizontal: theme.spacing.screenPadding },
        ]}
      >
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
            Loading invite…
          </Text>
        </View>
      </Screen>
    );
  }

  if (previewInvalid) {
    return (
      <Screen
        testID="invite-screen"
        topAppBar={<TopAppBar navTestID="invite-back-button" onNav={handleNavBack} />}
      >
        <InvalidLink
          testID="invite-invalid-link"
          title="This link is no longer valid"
          message="This invite link has expired, been cancelled, or has already been used."
          actionLabel={status === 'signedIn' ? 'Go to team' : 'Back to sign in'}
          onAction={navigateQuietFallback}
        />
      </Screen>
    );
  }

  if (previewLoading) {
    return (
      <Screen
        testID="invite-loading-screen"
        topAppBar={<TopAppBar navTestID="invite-back-button" onNav={handleNavBack} />}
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
            Checking invite…
          </Text>
        </View>
      </Screen>
    );
  }

  if (previewError) {
    const retryMessage =
      cooldown > 0
        ? `Please wait ${formatRetryAfter(cooldown)} before trying again.`
        : previewError.message;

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
        <View style={styles.errorStack}>
          <Alert testID="invite-error-alert" tone="error" title={previewError.title}>
            {retryMessage}
          </Alert>

          <View style={styles.actions}>
            <Button
              testID="invite-retry-button"
              variant="filled"
              size="large"
              fullWidth
              disabled={cooldown > 0}
              onPress={handleRetryPreview}
            >
              {cooldown > 0 ? `Try again in ${formatCountdown(cooldown)}` : 'Try again'}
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
        </View>
      </Screen>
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
        </View>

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

  return (
    <Screen
      testID="invite-loading-screen"
      topAppBar={<TopAppBar navTestID="invite-back-button" onNav={handleNavBack} />}
      contentContainerStyle={[
        styles.centeredContainer,
        { paddingHorizontal: theme.spacing.screenPadding },
      ]}
    >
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
          Loading invite…
        </Text>
      </View>
    </Screen>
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
    marginBottom: 16,
  },
  errorStack: {
    gap: 20,
    width: '100%',
  },
});
