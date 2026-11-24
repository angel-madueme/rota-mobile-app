/**
 * ROTA — Verify Email Needed Screen (Sub-Phase 10b-1)
 * User decision: Option A (PHASE-10-PLAN §2.2).
 * Rendered when login returns 403 EMAIL_NOT_VERIFIED.
 * Displays warning alert, prefilled email, "Email me a sign-in link" action, and "Back to log in".
 */

import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useTheme } from '../theme';
import { Screen } from '../components/layout/Screen';
import { TopAppBar } from '../components/navigation/TopAppBar';
import { TextField } from '../components/inputs/TextField';
import { Button } from '../components/actions/Button';
import { Alert } from '../components/feedback/Alert';
import { apiClient, ApiError } from '../lib/apiClient';
import { usePendingEmailStore, setPendingEmail } from '../lib/pendingEmailStore';
import { useServerWakeNotice } from '../lib/useServerWakeNotice';
import { formatRetryAfter } from '../lib/formatRetryAfter';

export default function VerifyEmailNeededScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const params = useLocalSearchParams<{ email?: string }>();

  // Decision B: In-memory store fallback to params for resilience
  const storedEmail = usePendingEmailStore((s) => s.email);
  const email = (storedEmail || params.email || '').trim();

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  const wakingServer = useServerWakeNotice(loading);

  // Rate-limit countdown timer
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  // Derived rate-limit message: shown strictly while cooldown > 0, auto-clearing when cooldown hits 0
  const rateLimitMsg =
    cooldown > 0
      ? `Too many requests. Please wait ${formatRetryAfter(cooldown)} before trying again.`
      : null;
  const displayError = rateLimitMsg ?? errorMsg;

  const handleRequestMagicLink = async () => {
    if (!email || loading || cooldown > 0) return;

    setLoading(true);
    setErrorMsg(null);

    try {
      await apiClient.post('/api/v1/auth/magic-link', {
        email: email.toLowerCase(),
      });

      setPendingEmail(email.toLowerCase());
      router.push({
        pathname: '/check-email',
        params: { context: 'verify' },
      });
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          const waitTime = err.retryAfter ?? 60;
          setCooldown(waitTime);
          setErrorMsg(null);
        } else if (err.status === 503) {
          setErrorMsg('Service temporarily unavailable. Please try again.');
        } else if (err.status === 500) {
          setErrorMsg('An unexpected error occurred. Please try again later.');
        } else {
          setErrorMsg(err.message || 'Failed to send sign-in link. Please try again.');
        }
      } else {
        const isTimeout =
          err instanceof Error &&
          (err.name === 'AbortError' || err.message.toLowerCase().includes('time'));
        if (isTimeout) {
          setErrorMsg('Request timed out. Please check your connection and try again.');
        } else {
          setErrorMsg('Unable to connect to server. Please check your internet connection.');
        }
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen
      topAppBar={<TopAppBar onNav={() => router.replace('/login')} />}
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
          Verify your email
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
          Your account was created but your email address has not yet been verified
        </Text>
      </View>

      {/* Render cold-start wake notice */}
      {wakingServer && (
        <View style={styles.alertWrapper}>
          <Alert tone="info" title="Waking the server up">
            This can take up to a minute on free/dormant backend instances.
          </Alert>
        </View>
      )}

      {/* Option A Warning Alert */}
      <View style={styles.alertWrapper}>
        <Alert
          testID="verify-email-warning-alert"
          tone="warning"
          title="Please verify your email before logging in"
        >
          Check your inbox for the verification email we sent, or request a fresh sign-in link below.
        </Alert>
      </View>

      {/* Dynamic error alert */}
      {displayError && (
        <View style={styles.alertWrapper}>
          <Alert tone="error" title={displayError} onClose={() => setErrorMsg(null)} />
        </View>
      )}

      {/* Prefilled email display */}
      <View style={styles.form}>
        <TextField
          testID="verify-email-input"
          label="Email"
          type="email"
          leadingIcon="mail"
          value={email}
          readOnly
          disabled
        />
      </View>

      {/* Actions */}
      <View style={styles.actions}>
        <Button
          testID="verify-email-magic-button"
          size="large"
          fullWidth
          leadingIcon="mail"
          loading={loading}
          disabled={!email || loading || cooldown > 0}
          onPress={handleRequestMagicLink}
        >
          {cooldown > 0 ? `Try again in ${cooldown}s` : 'Email me a sign-in link'}
        </Button>

        <Button
          testID="verify-email-login-button"
          size="large"
          variant="text"
          fullWidth
          disabled={loading}
          onPress={() => router.replace('/login')}
        >
          Back to log in
        </Button>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingTop: 16,
    paddingBottom: 40,
  },
  header: {
    marginBottom: 20,
  },
  title: {
    fontWeight: '700',
    marginBottom: 8,
    includeFontPadding: false,
  },
  subtitle: {
    includeFontPadding: false,
  },
  alertWrapper: {
    marginBottom: 16,
  },
  form: {
    marginBottom: 24,
  },
  actions: {
    gap: 12,
  },
});
