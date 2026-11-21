/**
 * ROTA — Login Screen (Sub-Phase 10b-1 & 10b-2)
 * Supports password authentication and in-place "Email me a link" mode.
 * Enforces API-CONTRACT §4.2 error handling matrix, Render cold-start notices,
 * rate-limit cooldown countdown, and Decision A password length rules (1-128 chars).
 * Stores email strictly in pendingEmailStore (Decision B) without exposing in URL params.
 * Includes "Forgot password?" navigation to /reset.
 */

import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useTheme } from '../theme';
import { KeyboardAwareScreen } from '../components/core/KeyboardAwareScreen';
import { TopAppBar } from '../components/navigation/TopAppBar';
import { TextField } from '../components/inputs/TextField';
import { Button } from '../components/actions/Button';
import { Alert } from '../components/feedback/Alert';
import { apiClient, ApiError } from '../lib/apiClient';
import { useAuthStore } from '../lib/authStore';
import { setPendingEmail } from '../lib/pendingEmailStore';
import { useServerWakeNotice } from '../lib/useServerWakeNotice';
import { isSpikesEnabled } from '../config/env';

export default function LoginScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const params = useLocalSearchParams<{ notice?: string }>();
  const setSession = useAuthStore((s) => s.setSession);

  // Form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isMagicMode, setIsMagicMode] = useState(false);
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

  const emailValid = /^\S+@\S+\.\S+$/.test(email.trim());

  const handlePasswordLogin = async () => {
    if (!email.trim() || !password || password.length > 128 || loading || cooldown > 0) {
      if (password.length > 128) {
        setPasswordError('Password cannot exceed 128 characters.');
      }
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    try {
      const response = await apiClient.post<{
        accessToken: string;
        refreshToken: string;
        user: { id: string; email: string };
      }>('/api/v1/auth/login', {
        email: email.trim().toLowerCase(),
        password,
      });

      await setSession({
        accessToken: response.accessToken,
        refreshToken: response.refreshToken,
        user: response.user,
      });

      router.replace('/home');
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          // PRD FR-AUTH-01 & API-CONTRACT §4.2: single generic message, clear password, retain email
          setPassword('');
          setErrorMsg('Email or password is incorrect');
        } else if (err.status === 403 && err.code === 'EMAIL_NOT_VERIFIED') {
          // Decision B: Store email in memory store only; navigate without email param
          setPendingEmail(email.trim().toLowerCase());
          router.push('/verify-email-needed');
        } else if (err.status === 429) {
          const waitTime = err.retryAfter ?? 60;
          setCooldown(waitTime);
          setErrorMsg(`Too many requests. Please wait ${waitTime} seconds before trying again.`);
        } else if (err.status === 503) {
          setErrorMsg('Service temporarily unavailable. Please try again.');
        } else if (err.status === 500) {
          setErrorMsg('An unexpected error occurred. Please try again later.');
        } else {
          setErrorMsg(err.message || 'An unexpected error occurred. Please try again.');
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

  const handleMagicLink = async () => {
    if (!emailValid || loading || cooldown > 0) return;

    setLoading(true);
    setErrorMsg(null);

    const emailToSubmit = email.trim().toLowerCase();

    try {
      await apiClient.post('/api/v1/auth/magic-link', {
        email: emailToSubmit,
      });

      // Decision B: In-memory store only; navigate to /check-email without email in URL params
      setPendingEmail(emailToSubmit);
      router.push({
        pathname: '/check-email',
        params: { context: 'magic' },
      });
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          const waitTime = err.retryAfter ?? 60;
          setCooldown(waitTime);
          setErrorMsg(`Too many requests. Please wait ${waitTime} seconds before trying again.`);
        } else if (err.status === 503) {
          setErrorMsg('Service temporarily unavailable. Please try again.');
        } else if (err.status === 500) {
          setErrorMsg('An unexpected error occurred. Please try again later.');
        } else {
          setErrorMsg(err.message || 'Failed to send magic link. Please try again.');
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

  const isSubmitDisabled = isMagicMode
    ? !emailValid || loading || cooldown > 0
    : !emailValid || !password || password.length > 128 || loading || cooldown > 0;

  return (
    <KeyboardAwareScreen
      topAppBar={<TopAppBar title="Rota" />}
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
          {isMagicMode ? 'Sign in with link' : 'Welcome back'}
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
          {isMagicMode
            ? 'We will email you a one-time sign-in link'
            : 'Enter your email and password to access your team'}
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
      {errorMsg && (
        <View style={styles.alertWrapper}>
          <Alert
            testID="login-error-alert"
            tone="error"
            title={errorMsg}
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
          value={email}
          onChangeText={(val) => {
            setEmail(val);
            if (errorMsg) setErrorMsg(null);
            if (emailError) setEmailError(null);
          }}
          error={emailError}
          disabled={loading}
        />

        {!isMagicMode && (
          <>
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
          </>
        )}
      </View>

      {/* Actions */}
      <View style={styles.actions}>
        <Button
          testID="login-submit-button"
          size="large"
          fullWidth
          loading={loading}
          disabled={isSubmitDisabled}
          onPress={isMagicMode ? handleMagicLink : handlePasswordLogin}
        >
          {cooldown > 0
            ? `Try again in ${cooldown}s`
            : isMagicMode
            ? 'Email me a sign-in link'
            : 'Log in'}
        </Button>

        <Button
          testID="login-toggle-mode-button"
          variant="text"
          size="large"
          fullWidth
          disabled={loading}
          onPress={() => {
            setIsMagicMode(!isMagicMode);
            setErrorMsg(null);
            setPasswordError(null);
          }}
        >
          {isMagicMode ? 'Sign in with password instead' : 'Email me a link instead'}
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
    paddingTop: 16,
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
