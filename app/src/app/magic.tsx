/**
 * ROTA — Magic Link & Verification Redemption Screen (Sub-Phase 10b-2 & Phase 10c)
 * Redeems single-use MAGIC (15m) or VERIFY_EMAIL (24h) token via POST /api/v1/auth/magic-link/verify.
 * Enforces Decisions 0022, 0031, and Decision D:
 * - Read token from route param using parseTokenParam (^[A-Za-z0-9_-]{1,128}$).
 * - Remove token from route immediately via router.setParams({ token: undefined }) to prevent leakage.
 * - If missing, empty or malformed: renders InvalidLink without calling the server.
 * - Waits for auth store session bootstrap (never redeems while status === 'loading').
 * - If status === 'signedIn': never redeems (prevents burning one-time token); shows "You're already signed in".
 * - Renders shared InvalidLink component on 410 TOKEN_USED.
 * - Hardware back and in-screen back arrow go to /home if signedIn, /login otherwise (when history is empty).
 * - Clears TanStack QueryClient if user switching occurs.
 */

import React, { useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, BackHandler } from 'react-native';
import { useRouter, useLocalSearchParams, type Href } from 'expo-router';
import { useTheme } from '../theme';
import { Screen } from '../components/layout/Screen';
import { TopAppBar } from '../components/navigation/TopAppBar';
import { Button } from '../components/actions/Button';
import { Alert } from '../components/feedback/Alert';
import { CircularProgress } from '../components/feedback/CircularProgress';
import { InvalidLink } from '../components/auth/InvalidLink';
import { apiClient, ApiError } from '../lib/apiClient';
import { useAuthStore } from '../lib/authStore';
import { clearQueryClient } from '../lib/queryClient';
import { useServerWakeNotice } from '../lib/useServerWakeNotice';
import { useMagicAttemptStore, clearMagicAttempt } from '../lib/magicAttemptStore';
import { clearPendingEmail } from '../lib/pendingEmailStore';
import {
  hasActivePendingInvite,
  hydratePendingInvite,
  usePendingInviteStore,
} from '../lib/pendingInviteStore';
import { parseTokenParam } from '../lib/deepLinkParams';
import { formatRetryAfter } from '../lib/formatRetryAfter';

export default function MagicScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const params = useLocalSearchParams<{ token?: string | string[] }>();

  const status = useAuthStore((s) => s.status);
  const { phase, errorState } = useMagicAttemptStore();
  const loading = phase === 'redeeming' || status === 'loading';
  const isTokenUsed = phase === 'invalid';

  const wakingServer = useServerWakeNotice(loading);

  const handleNavBack = useCallback(() => {
    clearMagicAttempt();
    if (router.canGoBack()) {
      router.back();
    } else if (status === 'signedIn') {
      router.replace('/home' as Href);
    } else {
      router.replace('/login');
    }
  }, [router, status]);

  const handleExit = useCallback(() => {
    clearMagicAttempt();
    if (status === 'signedIn') {
      router.replace('/home' as Href);
    } else {
      router.replace('/login');
    }
  }, [router, status]);

  // Hardware back button behavior (Phase 10c & Decision 0031)
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (router.canGoBack()) {
        router.back();
      } else if (status === 'signedIn') {
        router.replace('/home' as Href);
      } else {
        router.replace('/login');
      }
      return true;
    });
    return () => sub.remove();
  }, [router, status]);

  const redeemToken = useCallback(
    async (tokenToVerify: string) => {
      try {
        const response = await apiClient.post<{
          accessToken: string;
          refreshToken: string;
          user: { id: string; email: string };
        }>('/api/v1/auth/magic-link/verify', {
          token: tokenToVerify,
        });

        // User switch check: If a different user was signed in, clear the whole query cache
        const currentUser = useAuthStore.getState().user;
        if (currentUser && currentUser.id !== response.user.id) {
          clearQueryClient();
        }

        await useAuthStore.getState().setSession({
          accessToken: response.accessToken,
          refreshToken: response.refreshToken,
          user: response.user,
        });

        // Clear attempt and pending email on success
        clearMagicAttempt();
        clearPendingEmail();

        if (!usePendingInviteStore.getState().hydrated) {
          await hydratePendingInvite();
        }
        if (hasActivePendingInvite()) {
          router.replace('/invite' as Href);
        } else {
          router.replace('/home' as Href);
        }
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          if (err.status === 410) {
            // Token expired or already consumed -> Render shared InvalidLink component
            useMagicAttemptStore.getState().setInvalid();
          } else if (err.status === 429) {
            const waitTime = err.retryAfter ?? 60;
            useMagicAttemptStore.getState().setError({
              status: 429,
              title: 'Too many requests',
              message: `Please wait ${formatRetryAfter(waitTime)} before trying again.`,
            });
          } else if (err.status === 503) {
            useMagicAttemptStore.getState().setError({
              status: 503,
              title: 'Service busy',
              message: 'Service temporarily unavailable. Please try again.',
            });
          } else if (err.status === 500) {
            useMagicAttemptStore.getState().setError({
              status: 500,
              title: 'Server error',
              message: 'An unexpected server error occurred. Please try again.',
            });
          } else {
            useMagicAttemptStore.getState().setError({
              status: err.status,
              title: 'Unable to sign in',
              message: err.message || 'Verification failed. Please try again.',
            });
          }
        } else {
          const isTimeout =
            err instanceof Error &&
            (err.name === 'AbortError' || err.message.toLowerCase().includes('time'));
          useMagicAttemptStore.getState().setError({
            title: isTimeout ? 'Request timed out' : 'Connection failed',
            message: isTimeout
              ? 'The server took too long to respond. Please check your connection and try again.'
              : 'Unable to connect to server. Please check your internet connection.',
          });
        }
      }
    },
    [router]
  );

  useEffect(() => {
    // Phase 10c cold start race: never redeem or decide while auth store bootstrap is in flight
    if (status === 'loading') {
      return;
    }

    // Phase 10c Scenario C: if already signed in, do NOT call server or burn the token
    if (status === 'signedIn') {
      return;
    }

    const parsed = parseTokenParam(params.token);

    if (parsed.status === 'valid') {
      const cleanToken = parsed.token;
      const currentAttempt = useMagicAttemptStore.getState();

      if (currentAttempt.token !== cleanToken) {
        // A new or different token arrived -> start a fresh attempt
        useMagicAttemptStore.getState().startAttempt(cleanToken);
        if (typeof router.setParams === 'function') {
          router.setParams({ token: undefined });
        }
        void redeemToken(cleanToken);
      } else {
        // Same token already in progress -> strip from route params without remount
        if (typeof router.setParams === 'function') {
          router.setParams({ token: undefined });
        }
      }
      return;
    }

    // Missing, empty or invalid token format:
    // If there is an active attempt in memory already running, keep it
    const activeAttempt = useMagicAttemptStore.getState();
    if (activeAttempt.token && activeAttempt.phase !== 'idle') {
      return;
    }

    // No valid token and no active attempt -> mark invalid directly without making network call
    if (!activeAttempt.token) {
      useMagicAttemptStore.getState().setInvalid();
    }
  }, [params.token, status, redeemToken, router]);

  const handleRetry = () => {
    const currentAttempt = useMagicAttemptStore.getState();
    if (currentAttempt.token) {
      currentAttempt.startAttempt(currentAttempt.token);
      void redeemToken(currentAttempt.token);
    } else {
      handleExit();
    }
  };

  // 1. Cold start race: show loading state while auth store session restore is in flight (Decision 0031)
  if (status === 'loading') {
    return (
      <Screen
        topAppBar={<TopAppBar onNav={handleNavBack} />}
        contentContainerStyle={[
          styles.container,
          { paddingHorizontal: theme.spacing.screenPadding },
        ]}
      >
        {wakingServer && (
          <View style={styles.alertWrapper}>
            <Alert tone="info" title="Waking the server up">
              This can take up to a minute on free/dormant backend instances.
            </Alert>
          </View>
        )}
        <View style={styles.loadingContainer}>
          <CircularProgress size={48} />
          <Text
            style={[
              styles.loadingText,
              {
                fontFamily: theme.typography.titleMedium.fontFamily,
                fontSize: theme.typography.titleMedium.fontSize,
                color: theme.colors.onSurface,
              },
            ]}
          >
            Signing you in…
          </Text>
        </View>
      </Screen>
    );
  }

  // 2. If user is signed in, show notice without burning the token (Scenario C & Decision 0031)
  if (status === 'signedIn') {
    return (
      <Screen topAppBar={<TopAppBar onNav={handleNavBack} />}>
        <InvalidLink
          testID="magic-already-signed-in"
          icon="user"
          tone="primary"
          title="You're already signed in"
          message="Sign out first if this link is for a different account."
          actionLabel="Go to home"
          onAction={() => router.replace('/home' as Href)}
        />
      </Screen>
    );
  }

  // 3. Token used, expired, missing, or malformed -> Render shared InvalidLink component
  if (isTokenUsed) {
    return (
      <Screen topAppBar={<TopAppBar onNav={handleNavBack} />}>
        <InvalidLink
          testID="magic-invalid-link"
          title="This link is no longer valid"
          message="This sign-in link has expired or has already been used. Please request a new link to sign in."
          actionLabel="Back to sign in"
          onAction={handleExit}
        />
      </Screen>
    );
  }

  // 4. Normal loading / error display
  return (
    <Screen
      topAppBar={<TopAppBar onNav={handleNavBack} />}
      contentContainerStyle={[
        styles.container,
        { paddingHorizontal: theme.spacing.screenPadding },
      ]}
    >
      {/* Cold-start wake notice (>5s loading) */}
      {wakingServer && (
        <View style={styles.alertWrapper}>
          <Alert tone="info" title="Waking the server up">
            This can take up to a minute on free/dormant backend instances.
          </Alert>
        </View>
      )}

      {loading ? (
        <View style={styles.loadingContainer}>
          <CircularProgress size={48} />
          <Text
            style={[
              styles.loadingText,
              {
                fontFamily: theme.typography.titleMedium.fontFamily,
                fontSize: theme.typography.titleMedium.fontSize,
                color: theme.colors.onSurface,
              },
            ]}
          >
            Signing you in…
          </Text>
        </View>
      ) : errorState ? (
        <View style={styles.errorContainer}>
          <Alert
            testID="magic-error-alert"
            tone="error"
            title={errorState.title}
          >
            {errorState.message}
          </Alert>

          <View style={styles.actions}>
            <Button
              testID="magic-retry-button"
              size="large"
              fullWidth
              onPress={handleRetry}
            >
              Try again
            </Button>

            <Button
              testID="magic-login-button"
              variant="text"
              size="large"
              fullWidth
              onPress={handleExit}
            >
              Back to sign in
            </Button>
          </View>
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    paddingBottom: 40,
  },
  loadingContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
    paddingVertical: 48,
  },
  loadingText: {
    fontWeight: '600',
    includeFontPadding: false,
  },
  alertWrapper: {
    marginBottom: 20,
  },
  errorContainer: {
    gap: 24,
    width: '100%',
  },
  actions: {
    gap: 12,
    width: '100%',
  },
});
