/**
 * ROTA — Sign Up Screen (Sub-Phase 10b-1)
 * Email and password registration with Option A dynamic password checklist.
 * Neutral response routing to /check-email per PRD FR-AUTH-07.
 */

import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../theme';
import { Screen } from '../components/layout/Screen';
import { TopAppBar } from '../components/navigation/TopAppBar';
import { TextField } from '../components/inputs/TextField';
import { Button } from '../components/actions/Button';
import { Alert } from '../components/feedback/Alert';
import { Icon } from '../components/core/Icon';
import { apiClient, ApiError } from '../lib/apiClient';
import { useServerWakeNotice } from '../lib/useServerWakeNotice';

export default function SignUpScreen() {
  const router = useRouter();
  const { theme } = useTheme();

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
    return () => clearInterval(timer);
  }, [cooldown]);

  const emailValid = /^\S+@\S+\.\S+$/.test(email.trim());
  const isPasswordValid = password.length >= 10;

  const handleSignUp = async () => {
    if (!emailValid || !isPasswordValid || loading || cooldown > 0) return;

    setLoading(true);
    setErrorMsg(null);

    try {
      await apiClient.post('/api/v1/auth/signup', {
        email: email.trim().toLowerCase(),
        password,
      });

      // FR-AUTH-07: Neutral response whether email exists or not
      router.push({
        pathname: '/check-email',
        params: { email: email.trim().toLowerCase(), context: 'signup' },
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
        } else if (err.status === 400) {
          setErrorMsg(err.message || 'Please check your email and password format.');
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

  const isSubmitDisabled = !emailValid || !isPasswordValid || loading || cooldown > 0;

  return (
    <Screen
      topAppBar={<TopAppBar title="Rota" onNav={() => router.back()} />}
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
          Create your account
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
          Start scheduling shifts for your team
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

      {/* Error alert */}
      {errorMsg && (
        <View style={styles.alertWrapper}>
          <Alert
            testID="signup-error-alert"
            tone="error"
            title={errorMsg}
            onClose={() => setErrorMsg(null)}
          />
        </View>
      )}

      {/* Form inputs */}
      <View style={styles.form}>
        <TextField
          testID="signup-email-input"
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

        <TextField
          testID="signup-password-input"
          label="Password"
          type="password"
          leadingIcon="lock"
          autoComplete="new-password"
          textContentType="newPassword"
          value={password}
          onChangeText={(val) => {
            setPassword(val);
            if (errorMsg) setErrorMsg(null);
            if (passwordError) setPasswordError(null);
          }}
          error={passwordError}
          disabled={loading}
        />

        {/* Option A Dynamic Password Checklist */}
        <View style={styles.checklistRow}>
          <Icon
            name={isPasswordValid ? 'check_circle' : 'radio_button_unchecked'}
            size={18}
            color={isPasswordValid ? theme.colors.success : theme.colors.outline}
          />
          <Text
            style={[
              styles.checklistText,
              {
                fontFamily: theme.typography.bodySmall.fontFamily,
                fontSize: theme.typography.bodySmall.fontSize,
                color: isPasswordValid ? theme.colors.textSuccess : theme.colors.onSurfaceVariant,
              },
            ]}
          >
            At least 10 characters
          </Text>
        </View>
      </View>

      {/* Actions */}
      <View style={styles.actions}>
        <Button
          testID="signup-submit-button"
          size="large"
          fullWidth
          loading={loading}
          disabled={isSubmitDisabled}
          onPress={handleSignUp}
        >
          {cooldown > 0 ? `Try again in ${cooldown}s` : 'Create account'}
        </Button>

        <View style={styles.divider} />

        <Button
          testID="signup-login-button"
          size="large"
          variant="text"
          fullWidth
          disabled={loading}
          onPress={() => router.push('/login')}
        >
          Already have an account? Log in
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
  checklistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: -8,
    paddingHorizontal: 4,
  },
  checklistText: {
    includeFontPadding: false,
  },
  actions: {
    gap: 12,
  },
  divider: {
    height: 8,
  },
});
