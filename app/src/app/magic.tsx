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

import React, { useState, useEffect, useRef, useCallback } from 'react';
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

export default function MagicScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const params = useLocalSearchParams<{ token?: string | string[] }>();

  const [loading, setLoading] = useState(true);
  const [isTokenUsed, setIsTokenUsed] = useState(false);
  const [errorState, setErrorState] = useState<{
    status?: number;
    title: string;
    message: string;
  } | null>(null);

  const wakingServer = useServerWakeNotice(loading);

  const tokenRef = useRef<string | null>(null);
  const hasStartedRef = useRef(false);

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

        router.replace('/home');
      } catch (err: unknown) {
        setLoading(false);

        if (err instanceof ApiError) {
          if (err.status === 410) {
            // Token expired or already consumed -> Render shared InvalidLink component
            setIsTokenUsed(true);
          } else if (err.status === 429) {
            const waitTime = err.retryAfter ?? 60;
            setErrorState({
              status: 429,
              title: 'Too many requests',
              message: `Please wait ${waitTime} seconds before trying again.`,
            });
          } else if (err.status === 503) {
            setErrorState({
              status: 503,
              title: 'Service busy',
              message: 'Service temporarily unavailable. Please try again.',
            });
          } else if (err.status === 500) {
            setErrorState({
              status: 500,
              title: 'Server error',
              message: 'An unexpected server error occurred. Please try again.',
            });
          } else {
            setErrorState({
              status: err.status,
              title: 'Unable to sign in',
              message: err.message || 'Verification failed. Please try again.',
            });
          }
        } else {
          const isTimeout =
            err instanceof Error &&
            (err.name === 'AbortError' || err.message.toLowerCase().includes('time'));
          setErrorState({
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
    if (hasStartedRef.current) return;
    hasStartedRef.current = true;

    const rawToken = params.token;

    // Decision D: Validate token strictly. Array params or non-matching strings are invalid.
    const isValidToken =
      typeof rawToken === 'string' &&
      /^[A-Za-z0-9_-]{1,128}$/.test(rawToken.trim());

    if (!isValidToken) {
      // Decision 0022 & Decision D: Tokenless or invalid token redirects to /login immediately
      router.replace('/login');
      return;
    }

    const cleanToken = (rawToken as string).trim();
    tokenRef.current = cleanToken;

    // Decision D: Strip token from route immediately to avoid leaking to history/logs/analytics
    router.replace('/magic');

    // Initiate redemption asynchronously
    void (async () => {
      await redeemToken(cleanToken);
    })();
  }, [params.token, redeemToken, router]);

  const handleRetry = () => {
    if (tokenRef.current) {
      setLoading(true);
      setErrorState(null);
      setIsTokenUsed(false);
      redeemToken(tokenRef.current);
    } else {
      router.replace('/login');
    }
  };

  if (isTokenUsed) {
    return (
      <Screen topAppBar={<TopAppBar title="Rota" onNav={() => router.replace('/login')} />}>
        <InvalidLink
          testID="magic-invalid-link"
          title="This link is no longer valid"
          message="This sign-in link has expired or has already been used. Please request a new link to sign in."
          actionLabel="Back to sign in"
          onAction={() => router.replace('/login')}
        />
      </Screen>
    );
  }

  return (
    <Screen
      topAppBar={<TopAppBar title="Rota" onNav={() => router.replace('/login')} />}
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
              onPress={() => router.replace('/login')}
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
