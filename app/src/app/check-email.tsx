/**
 * ROTA — Check Email Screen (Sub-Phase 10b-1, 10b-2 & Decision 0026)
 * Used by signup, verify-email-needed, and password-reset flows.
 * Email is read strictly from in-memory pendingEmailStore (Decision B). Never in URL, never in SecureStore.
 * If store is empty, shows generic copy and hides Resend button.
 * Resend dispatches POST /api/v1/auth/password-reset/request for reset context,
 * and POST /api/v1/auth/magic-link for signup and verify contexts (never /signup).
 * Note: "Open email app" button removed per Decision 0026 (mailto: opens empty draft instead of inbox).
 */

import React, { useState, useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useTheme } from '../theme';
import { Screen } from '../components/layout/Screen';
import { TopAppBar } from '../components/navigation/TopAppBar';
import { Button } from '../components/actions/Button';
import { Alert } from '../components/feedback/Alert';
import { EmptyState } from '../components/feedback/EmptyState';
import { apiClient, ApiError } from '../lib/apiClient';
import { usePendingEmailStore } from '../lib/pendingEmailStore';
import { useServerWakeNotice } from '../lib/useServerWakeNotice';
import { formatRetryAfter } from '../lib/formatRetryAfter';

export default function CheckEmailScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const params = useLocalSearchParams<{ context?: string }>();

  // Decision B: In-memory store only. Never in URL params, never in SecureStore.
  const email = usePendingEmailStore((s) => s.email);
  const context = params.context || 'signup';

  const [resending, setResending] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [isRateLimited, setIsRateLimited] = useState(false);

  const wakingServer = useServerWakeNotice(resending);

  // Rate limit cooldown countdown
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  // Derived rate-limit feedback: active strictly while cooldown > 0 after a 429 response
  const rateLimitFeedback: { tone: 'error'; message: string } | null =
    cooldown > 0 && isRateLimited
      ? {
          tone: 'error',
          message: `Too many requests. Please wait ${formatRetryAfter(cooldown)} before requesting another link.`,
        }
      : null;
  const displayFeedback = rateLimitFeedback ?? feedback;

  const handleResend = async () => {
    if (!email || resending || cooldown > 0) return;

    setResending(true);
    setFeedback(null);

    try {
      if (context === 'reset') {
        // Password reset link resend
        await apiClient.post('/api/v1/auth/password-reset/request', {
          email: email.toLowerCase(),
        });
      } else {
        // Signup and verify contexts: always dispatch magic-link (never /signup)
        await apiClient.post('/api/v1/auth/magic-link', {
          email: email.toLowerCase(),
        });
      }

      setIsRateLimited(false);
      setCooldown(60);
      setFeedback({
        tone: 'success',
        message: `A new link has been sent to ${email}.`,
      });
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          const waitTime = err.retryAfter ?? 60;
          setCooldown(waitTime);
          setIsRateLimited(true);
          setFeedback(null);
        } else if (err.status === 503) {
          setIsRateLimited(false);
          setFeedback({
            tone: 'error',
            message: 'Service temporarily unavailable. Please try again later.',
          });
        } else if (err.status === 500) {
          setIsRateLimited(false);
          setFeedback({
            tone: 'error',
            message: 'An unexpected error occurred. Please try again later.',
          });
        } else {
          setIsRateLimited(false);
          setFeedback({
            tone: 'error',
            message: err.message || 'Failed to resend link. Please try again.',
          });
        }
      } else {
        setIsRateLimited(false);
        const isTimeout =
          err instanceof Error &&
          (err.name === 'AbortError' || err.message.toLowerCase().includes('time'));
        if (isTimeout) {
          setFeedback({
            tone: 'error',
            message: 'Request timed out. Please check your connection and try again.',
          });
        } else {
          setFeedback({
            tone: 'error',
            message: 'Unable to connect to server. Please check your internet connection.',
          });
        }
      }
    } finally {
      setResending(false);
    }
  };

  // Dynamic context copy per API-CONTRACT, PRD specs, and Decision B:
  // - Empty store (e.g. app restarted on screen): generic copy
  // - Signup: 24h verification link (FR-AUTH-07)
  // - Verify needed: 24h verification link (FR-AUTH-07)
  // - Reset: 30m reset link (FR-AUTH-05)
  let descriptionText = 'We sent you a link. Open it on this device to continue.';
  if (email) {
    if (context === 'signup') {
      descriptionText = `We sent a verification link to ${email}. Tap it on this phone to verify your account and get started. The link expires in 24 hours.`;
    } else if (context === 'verify') {
      descriptionText = `We sent a verification link to ${email}. Tap it on this phone to complete email verification. The link expires in 24 hours.`;
    } else if (context === 'reset') {
      descriptionText = `We sent a password reset link to ${email}. The link works for 30 minutes. If you don't see it, check your spam folder.`;
    } else {
      descriptionText = `We sent a link to ${email}.`;
    }
  }

  return (
    <Screen
      topAppBar={<TopAppBar onNav={() => router.replace('/login')} />}
      scrollable
      contentContainerStyle={[
        styles.container,
        { paddingHorizontal: theme.spacing.screenPadding },
      ]}
    >
      {/* Cold-start wake notice */}
      {wakingServer && (
        <View style={styles.alertWrapper}>
          <Alert tone="info" title="Waking the server up">
            This can take up to a minute on free/dormant backend instances.
          </Alert>
        </View>
      )}

      {/* Result feedback */}
      {displayFeedback && (
        <View style={styles.alertWrapper}>
          <Alert
            tone={displayFeedback.tone}
            title={displayFeedback.message}
            onClose={() => {
              setFeedback(null);
              setIsRateLimited(false);
            }}
          />
        </View>
      )}

      <EmptyState
        icon="mark_email_read"
        tone="primary"
        title="Check your email"
        style={styles.emptyState}
        actions={
          <View style={styles.actions}>
            {/* Decision B: If store is empty, hide Resend button */}
            {Boolean(email) && (
              <Button
                testID="check-email-resend-button"
                size="large"
                fullWidth
                leadingIcon="refresh"
                loading={resending}
                disabled={resending || cooldown > 0}
                onPress={handleResend}
              >
                {cooldown > 0 ? `Resend link in ${cooldown}s` : 'Resend link'}
              </Button>
            )}

            <Button
              testID="check-email-login-button"
              size="large"
              variant={email ? 'text' : 'filled'}
              fullWidth
              onPress={() => router.replace('/login')}
            >
              Back to sign in
            </Button>
          </View>
        }
      >
        {descriptionText}
      </EmptyState>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingTop: 24,
    paddingBottom: 40,
    justifyContent: 'center',
    minHeight: '80%',
  },
  alertWrapper: {
    marginBottom: 20,
  },
  emptyState: {
    paddingHorizontal: 0,
  },
  actions: {
    gap: 12,
    marginTop: 24,
    width: '100%',
  },
});
