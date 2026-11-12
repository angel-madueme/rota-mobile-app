/**
 * ROTA — Check Email Screen (Sub-Phase 10b-1)
 * Used by signup, verify-email-needed, and magic-link flows.
 * Provides dynamic expiration copy, native email app launcher, and rate-limited resend.
 * Resend strictly dispatches POST /api/v1/auth/magic-link, never /signup (Plan Correction 2).
 */

import React, { useState, useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as Linking from 'expo-linking';
import { useTheme } from '../theme';
import { Screen } from '../components/layout/Screen';
import { TopAppBar } from '../components/navigation/TopAppBar';
import { Button } from '../components/actions/Button';
import { Alert } from '../components/feedback/Alert';
import { EmptyState } from '../components/feedback/EmptyState';
import { apiClient, ApiError } from '../lib/apiClient';
import { useServerWakeNotice } from '../lib/useServerWakeNotice';

export default function CheckEmailScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const params = useLocalSearchParams<{ email?: string; context?: string }>();

  const email = (params.email || '').trim();
  const context = params.context || 'signup';

  const [resending, setResending] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [cooldown, setCooldown] = useState(0);

  const wakingServer = useServerWakeNotice(resending);

  // Rate limit cooldown countdown
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const handleOpenEmailApp = async () => {
    try {
      await Linking.openURL('mailto:');
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Could not open email application automatically.',
      });
    }
  };

  const handleResend = async () => {
    if (!email || resending || cooldown > 0) return;

    setResending(true);
    setFeedback(null);

    try {
      // Plan Correction 2: Resend NEVER calls signup; always calls POST /auth/magic-link
      await apiClient.post('/api/v1/auth/magic-link', {
        email: email.toLowerCase(),
      });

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
          setFeedback({
            tone: 'error',
            message: `Too many requests. Please wait ${waitTime} seconds before requesting another link.`,
          });
        } else if (err.status === 503) {
          setFeedback({
            tone: 'error',
            message: 'Service temporarily unavailable. Please try again later.',
          });
        } else if (err.status === 500) {
          setFeedback({
            tone: 'error',
            message: 'An unexpected error occurred. Please try again later.',
          });
        } else {
          setFeedback({
            tone: 'error',
            message: err.message || 'Failed to resend link. Please try again.',
          });
        }
      } else {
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

  // Dynamic context copy per API-CONTRACT and PRD specs:
  // - Signup: 24h verification link (FR-AUTH-07)
  // - Magic link: 15m sign-in link (FR-AUTH-01)
  // - Verify needed: 24h verification link (FR-AUTH-07)
  let descriptionText = `We sent a link to ${email || 'your email address'}.`;
  if (context === 'signup') {
    descriptionText = `We sent a verification link to ${
      email || 'your email'
    }. Tap it on this phone to verify your account and get started. The link expires in 24 hours.`;
  } else if (context === 'magic') {
    descriptionText = `We sent a sign-in link to ${
      email || 'your email'
    }. Tap it on this phone to log in. The link expires in 15 minutes and works once.`;
  } else if (context === 'verify') {
    descriptionText = `We sent a verification link to ${
      email || 'your email'
    }. Tap it on this phone to complete email verification. The link expires in 24 hours.`;
  }

  return (
    <Screen
      topAppBar={<TopAppBar title="Rota" onNav={() => router.replace('/login')} />}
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
      {feedback && (
        <View style={styles.alertWrapper}>
          <Alert
            tone={feedback.tone}
            title={feedback.message}
            onClose={() => setFeedback(null)}
          />
        </View>
      )}

      <EmptyState
        icon="mark_email_read"
        tone="primary"
        title="Check your email"
        actions={
          <View style={styles.actions}>
            <Button
              testID="check-email-open-app-button"
              size="large"
              fullWidth
              leadingIcon="mail"
              onPress={handleOpenEmailApp}
            >
              Open email app
            </Button>

            <Button
              testID="check-email-resend-button"
              size="large"
              variant="outlined"
              fullWidth
              leadingIcon="refresh"
              loading={resending}
              disabled={resending || cooldown > 0}
              onPress={handleResend}
            >
              {cooldown > 0 ? `Resend link in ${cooldown}s` : 'Resend link'}
            </Button>

            <Button
              testID="check-email-login-button"
              size="large"
              variant="text"
              fullWidth
              onPress={() => router.replace('/login')}
            >
              Back to log in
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
  actions: {
    gap: 12,
    marginTop: 24,
    width: '100%',
  },
});
