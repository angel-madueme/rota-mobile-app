/**
 * ROTA — Magic Link & Verification Redemption Screen (Sub-Phase 10b-2)
 * Redeems single-use MAGIC (15m) or VERIFY_EMAIL (24h) token via POST /api/v1/auth/magic-link/verify.
 * Enforces Decision Record 0022 and Decision D:
 * - Read token from route param, accept only ^[A-Za-z0-9_-]{1,128}$ (single string).
 * - Remove token from route immediately via router.replace('/magic') to prevent leakage.
 * - If missing or invalid format: router.replace('/login').
 * - Renders shared InvalidLink component on 410 TOKEN_USED.
 * - Clears TanStack QueryClient if user switching occurs.
 */

import React, { useEffect, useCallback } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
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

export default function MagicScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const params = useLocalSearchParams<{ token?: string | string[] }>();

  const { phase, errorState } = useMagicAttemptStore();
  const loading = phase === 'redeeming';
  const isTokenUsed = phase === 'invalid';

  const wakingServer = useServerWakeNotice(loading);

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

        router.replace('/home');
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
              message: `Please wait ${waitTime} seconds before trying again.`,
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
    const rawToken = params.token;
    const hasRouteToken = rawToken !== undefined && rawToken !== null && rawToken !== '';

    if (hasRouteToken) {
      // Validate format strictly (Decision D)
      const isValidToken =
        typeof rawToken === 'string' &&
        /^[A-Za-z0-9_-]{1,128}$/.test(rawToken.trim());

      if (!isValidToken) {
        clearMagicAttempt();
        router.replace('/login');
        return;
      }

      const cleanToken = (rawToken as string).trim();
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

    // No token in route params -> check in-memory store for active attempt
    const currentAttempt = useMagicAttemptStore.getState();
    if (!currentAttempt.token || currentAttempt.phase === 'idle') {
      router.replace('/login');
      return;
    }
  }, [params.token, redeemToken, router]);

  const handleRetry = () => {
    const currentAttempt = useMagicAttemptStore.getState();
    if (currentAttempt.token) {
      currentAttempt.startAttempt(currentAttempt.token);
      void redeemToken(currentAttempt.token);
    } else {
      router.replace('/login');
    }
  };

  const handleNavBack = () => {
    clearMagicAttempt();
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/login');
    }
  };

  const handleExit = () => {
    clearMagicAttempt();
    router.replace('/login');
  };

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
