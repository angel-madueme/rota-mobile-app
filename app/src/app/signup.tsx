/**
 * ROTA — Sign Up Screen (Sub-Phase 10b-1 & 10b-2)
 * Email and password registration with Option A dynamic password checklist.
 * Neutral response routing to /check-email per PRD FR-AUTH-07.
 * Enforces Decision A (10-128 chars, inline error, no silent truncation)
 * and Decision B (in-memory email store, no email in URL params).
 */

import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../theme';
import { KeyboardAwareScreen } from '../components/core/KeyboardAwareScreen';
import { TopAppBar } from '../components/navigation/TopAppBar';
import { TextField } from '../components/inputs/TextField';
import { Button } from '../components/actions/Button';
import { Alert } from '../components/feedback/Alert';
import { Icon } from '../components/core/Icon';
import { apiClient, ApiError } from '../lib/apiClient';
import { setPendingEmail } from '../lib/pendingEmailStore';
import {
  isPendingInviteExpired,
  usePendingInviteStore,
} from '../lib/pendingInviteStore';
import { useServerWakeNotice } from '../lib/useServerWakeNotice';
import { formatRetryAfter } from '../lib/formatRetryAfter';
import {
  validatePasswordRules,
  isPasswordValid,
  hasWhitespace,
  PASSWORD_NO_SPACES_ERROR,
} from '../lib/passwordRules';

export default function SignUpScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const pendingToken = usePendingInviteStore((s) => s.token);
  const pendingSavedAt = usePendingInviteStore((s) => s.savedAt);
  const pendingPreviewEmail = usePendingInviteStore((s) => s.preview?.email ?? null);
  const lockedInviteEmail =
    pendingToken && !isPendingInviteExpired(pendingSavedAt) && pendingPreviewEmail
      ? pendingPreviewEmail.trim()
      : null;

  // Form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordFocused, setPasswordFocused] = useState(false);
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
  const showPasswordRules = passwordFocused || password.length > 0;
  const passwordRules = validatePasswordRules(password);
  const passwordValid = isPasswordValid(password);

  // Derived rate-limit message: shown strictly while cooldown > 0, auto-clearing when cooldown hits 0
  const rateLimitMsg =
    cooldown > 0
      ? `Too many requests. Please wait ${formatRetryAfter(cooldown)} before trying again.`
      : null;
  const displayError = rateLimitMsg ?? errorMsg;

  const handleSignUp = async () => {
    if (!emailValid || !passwordValid || loading || cooldown > 0) {
      if (hasWhitespace(password)) {
        setPasswordError(PASSWORD_NO_SPACES_ERROR);
      } else if (password.length > 128) {
        setPasswordError('Password cannot exceed 128 characters.');
      } else if (!passwordValid) {
        setPasswordError('Password does not meet all requirements.');
      }
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    const emailToSubmit = effectiveEmail.trim().toLowerCase();

    try {
      await apiClient.post('/api/v1/auth/signup', {
        email: emailToSubmit,
        password,
      });

      // FR-AUTH-07 & Decision B: Store email in memory store only; route without email param
      setPendingEmail(emailToSubmit);
      router.push({
        pathname: '/check-email',
        params: { context: 'signup' },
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

  const handleNavBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/login');
    }
  };

  const isSubmitDisabled =
    !emailValid ||
    !passwordValid ||
    password.length > 128 ||
    hasWhitespace(password) ||
    loading ||
    cooldown > 0;

  return (
    <KeyboardAwareScreen
      topAppBar={<TopAppBar onNav={handleNavBack} />}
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
          Enter your email and create a password to set up your account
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
      {displayError && (
        <View style={styles.alertWrapper}>
          <Alert
            testID="signup-error-alert"
            tone="error"
            title={displayError}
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
          testID="signup-password-input"
          label="Password"
          type="password"
          leadingIcon="lock"
          autoComplete="new-password"
          textContentType="newPassword"
          value={password}
          onFocus={() => setPasswordFocused(true)}
          onBlur={() => {}}
          onChangeText={(val) => {
            setPassword(val);
            if (errorMsg) setErrorMsg(null);
            // Decision 0029 & Decision A: Show error on whitespace or > 128 characters without silent truncation
            if (hasWhitespace(val)) {
              setPasswordError(PASSWORD_NO_SPACES_ERROR);
            } else if (val.length > 128) {
              setPasswordError('Password cannot exceed 128 characters.');
            } else {
              setPasswordError(null);
            }
          }}
          error={passwordError}
          disabled={loading}
        />

        {/* 5-Rule Password Checklist (Decision 0027) */}
        {showPasswordRules && (
          <View testID="password-rules-checklist" style={styles.checklistContainer}>
            {passwordRules.map((rule) => (
              <View
                key={rule.id}
                testID={`signup-rule-${rule.id}`}
                style={styles.checklistRow}
              >
                <Icon
                  name={rule.met ? 'check_circle' : 'radio_button_unchecked'}
                  size={18}
                  color={rule.met ? theme.colors.success : theme.colors.outline}
                />
                <Text
                  style={[
                    styles.checklistText,
                    {
                      fontFamily: theme.typography.bodySmall.fontFamily,
                      fontSize: theme.typography.bodySmall.fontSize,
                      color: rule.met ? theme.colors.textSuccess : theme.colors.onSurfaceVariant,
                    },
                  ]}
                >
                  {rule.label}
                </Text>
              </View>
            ))}
          </View>
        )}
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

        <Button
          testID="signup-login-button"
          variant="text"
          size="large"
          fullWidth
          disabled={loading}
          onPress={() => router.replace('/login')}
        >
          Already have an account? Log in
        </Button>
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
  checklistContainer: {
    gap: 8,
    marginTop: -8,
    marginBottom: 4,
    paddingHorizontal: 4,
  },
  checklistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  checklistText: {
    includeFontPadding: false,
  },
  actions: {
    gap: 12,
  },
});
