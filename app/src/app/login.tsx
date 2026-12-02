/**
 * ROTA — Login Screen (Sub-Phase 10b-1, 10b-2, 10b-4 & Decision 0028)
 * Supports password authentication. Enforces API-CONTRACT §4.2 error handling matrix,
 * Render cold-start notices, rate-limit cooldown countdown, and Decision A password length rules (1-128 chars).
 * Magic link sign-in toggle and in-screen "Rota" top bar removed per Decision 0028.
 * Stores email in pendingEmailStore (Decision B) when routing to verify-email-needed.
 * Includes "Forgot password?" navigation to /reset.
 */

import React, { useState, useEffect, useRef } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useRouter, useLocalSearchParams, type Href } from 'expo-router';
import { useTheme } from '../theme';
import { KeyboardAwareScreen } from '../components/core/KeyboardAwareScreen';
import { useScreenInsets } from '../components/layout/Screen';
import { TOP_APP_BAR_HEIGHT } from '../components/navigation/TopAppBar';
import { TextField } from '../components/inputs/TextField';
import { Button } from '../components/actions/Button';
import { Alert } from '../components/feedback/Alert';
import { apiClient, ApiError } from '../lib/apiClient';
import { useAuthStore } from '../lib/authStore';
import { setPendingEmail } from '../lib/pendingEmailStore';
import {
  hasActivePendingInvite,
  hydratePendingInvite,
  isPendingInviteExpired,
  usePendingInviteStore,
} from '../lib/pendingInviteStore';
import { useServerWakeNotice } from '../lib/useServerWakeNotice';
import { formatRetryAfter } from '../lib/formatRetryAfter';
import { formatCountdown } from '../lib/formatCountdown';
import { isSpikesEnabled } from '../config/env';

export default function LoginScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const insets = useScreenInsets();
  const params = useLocalSearchParams<{ notice?: string }>();
  const status = useAuthStore((s) => s.status);
  const setSession = useAuthStore((s) => s.setSession);
  const pendingToken = usePendingInviteStore((s) => s.token);
  const pendingSavedAt = usePendingInviteStore((s) => s.savedAt);
  const pendingPreviewEmail = usePendingInviteStore((s) => s.preview?.email ?? null);
  const lockedInviteEmail =
    pendingToken && !isPendingInviteExpired(pendingSavedAt) && pendingPreviewEmail
      ? pendingPreviewEmail.trim()
      : null;

  const hasNavigated = useRef(false);

  useEffect(() => {
    void hydratePendingInvite();
  }, []);

  // Scenario K (Phase 10c & Decision 0031) & Phase 16b invite gate:
  // Redirect once when status becomes "signedIn", routing to /invite first when a pending invite exists.
  useEffect(() => {
    if (status === 'signedIn' && !hasNavigated.current) {
      hasNavigated.current = true;
      const routeNext = () => {
        if (hasActivePendingInvite()) {
          router.replace('/invite' as Href);
        } else {
          router.replace('/home' as Href);
        }
      };

      if (usePendingInviteStore.getState().hydrated) {
        routeNext();
      } else {
        void hydratePendingInvite().then(routeNext);
      }
    }
  }, [status, router]);

  // Form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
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

  const effectiveEmail = lockedInviteEmail ?? email;
  const emailValid = /^\S+@\S+\.\S+$/.test(effectiveEmail.trim());

  // Derived rate-limit message: shown strictly while cooldown > 0, auto-clearing when cooldown hits 0
  const rateLimitMsg =
    cooldown > 0 ? `Too many attempts. Try again in ${formatRetryAfter(cooldown)}.` : null;
  const displayError = rateLimitMsg ?? errorMsg;

  const handlePasswordLogin = async () => {
    if (!effectiveEmail.trim() || !password || password.length > 128 || loading || cooldown > 0) {
      if (password.length > 128) {
        setPasswordError('Password cannot exceed 128 characters.');
      }
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setEmailError(null);
    setPasswordError(null);

    const cleanEmail = effectiveEmail.trim().toLowerCase();

    try {
      const response = await apiClient.post<{
        accessToken: string;
        refreshToken: string;
        user: { id: string; email: string };
      }>('/api/v1/auth/login', {
        email: cleanEmail,
        password,
      });

      // Store tokens and update Zustand state (triggers status === 'signedIn' redirect to /home)
      await setSession({
        accessToken: response.accessToken,
        refreshToken: response.refreshToken,
        user: response.user,
      });
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setErrorMsg('Email or password is incorrect');
          setPassword('');
        } else if (err.status === 403 && err.code === 'EMAIL_NOT_VERIFIED') {
          // Route to verify-email-needed screen (Sub-Phase 10b-1)
          setPendingEmail(cleanEmail);
          router.push('/verify-email-needed');
        } else if (err.status === 429) {
          const waitTime = err.retryAfter ?? 60;
          setCooldown(waitTime);
          setErrorMsg(null);
        } else if (err.status === 503) {
          setErrorMsg('Service temporarily unavailable. Please try again later.');
        } else if (err.status === 500) {
          setErrorMsg('An unexpected error occurred. Please try again later.');
        } else {
          setErrorMsg(err.message || 'Login failed. Please try again.');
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

  const isSubmitDisabled =
    !emailValid || !password || password.length > 128 || loading || cooldown > 0;

  return (
    <KeyboardAwareScreen
      contentContainerStyle={[
        styles.container,
        {
          paddingHorizontal: theme.spacing.screenPadding,
          paddingTop: (insets.top ?? 0) + TOP_APP_BAR_HEIGHT + 16,
        },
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
          Welcome back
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
          Enter your email and password to access your team
        </Text>
      </View>

      {/* Render cold-start wake notice (>5s pending) */}
      {wakingServer && (
        <View style={styles.alertWrapper}>
          <Alert tone="info" title="Waking the server up">
            This can take up to a minute on free/dormant backend instances.
          </Alert>
        </View>
      )}

      {/* Notice alert (e.g. redirected from successful password reset) */}
      {params.notice === 'password_reset' && (
        <View style={styles.alertWrapper}>
          <Alert
            testID="login-notice-alert"
            tone="success"
            title="Password updated"
          >
            Sign in with your new password.
          </Alert>
        </View>
      )}

      {/* Error alert */}
      {displayError && (
        <View style={styles.alertWrapper}>
          <Alert
            testID="login-error-alert"
            tone="error"
            title={displayError}
            onClose={() => setErrorMsg(null)}
          />
        </View>
      )}

      {/* Input fields */}
      <View style={styles.form}>
        <TextField
          testID="login-email-input"
          label="Email"
          type="email"
          leadingIcon="mail"
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
          value={effectiveEmail}
          readOnly={Boolean(lockedInviteEmail)}
          supportingText={
            lockedInviteEmail ? 'This invite is for this email address.' : undefined
          }
          onChangeText={(val) => {
            if (lockedInviteEmail) return;
            setEmail(val);
            if (errorMsg) setErrorMsg(null);
            if (emailError) setEmailError(null);
          }}
          error={emailError}
          disabled={loading}
        />

        <TextField
          testID="login-password-input"
          label="Password"
          type="password"
          leadingIcon="lock"
          autoComplete="current-password"
          textContentType="password"
          value={password}
          onFocus={() => {}}
          onBlur={() => {}}
          onChangeText={(val) => {
            setPassword(val);
            if (errorMsg) setErrorMsg(null);
            // Decision A: Validate max 128 characters without silent truncation
            if (val.length > 128) {
              setPasswordError('Password cannot exceed 128 characters.');
            } else {
              setPasswordError(null);
            }
          }}
          error={passwordError}
          disabled={loading}
        />

        <View style={styles.forgotPasswordContainer}>
          <Button
            testID="login-forgot-password-button"
            variant="text"
            size="small"
            disabled={loading}
            onPress={() => router.push('/reset')}
          >
            Forgot password?
          </Button>
        </View>
      </View>

      {/* Actions */}
      <View style={styles.actions}>
        <Button
          testID="login-submit-button"
          size="large"
          fullWidth
          loading={loading}
          disabled={isSubmitDisabled}
          onPress={handlePasswordLogin}
        >
          {cooldown > 0 ? `Try again in ${formatCountdown(cooldown)}` : 'Log in'}
        </Button>

        <View style={styles.divider} />

        <Button
          testID="login-signup-button"
          variant="outlined"
          size="large"
          fullWidth
          disabled={loading}
          onPress={() => router.push('/signup')}
        >
          Create an account
        </Button>

        {isSpikesEnabled() && (
          <Button
            testID="login-showcase-button"
            variant="text"
            size="large"
            fullWidth
            onPress={() => router.push('/showcase')}
          >
            Component showcase
          </Button>
        )}
      </View>
    </KeyboardAwareScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingBottom: 40,
  },
  header: {
    marginBottom: 24,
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
    gap: 16,
    marginBottom: 24,
  },
  forgotPasswordContainer: {
    alignItems: 'flex-end',
    marginTop: -8,
  },
  actions: {
    gap: 12,
  },
  divider: {
    height: 8,
  },
});
