/**
 * ROTA — Password Reset Screen (Sub-Phase 10b-2)
 * Handles both:
 * 1. Request Reset Form (no token provided): dispatches POST /api/v1/auth/password-reset/request
 *    and routes to /check-email with context=reset and in-memory email store.
 * 2. Confirm New Password Form (token provided via deep link):
 *    - Validates token format ^[A-Za-z0-9_-]{1,128}$ (single string).
 *    - Immediately strips token from route via router.replace('/reset') to prevent leaks.
 *    - Validates password length 10 to 128 characters without silent truncation.
 *    - On submit, dispatches POST /api/v1/auth/password-reset/confirm with { token, password }.
 *    - On 200 OK, wipes local sessions/cache without network logout and navigates to /login with success notice.
 *    - On 410 TOKEN_USED, renders shared InvalidLink component.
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
import { Icon } from '../components/core/Icon';
import { InvalidLink } from '../components/auth/InvalidLink';
import { apiClient, ApiError } from '../lib/apiClient';
import { useAuthStore } from '../lib/authStore';
import { setPendingEmail, clearPendingEmail } from '../lib/pendingEmailStore';
import { useServerWakeNotice } from '../lib/useServerWakeNotice';
import {
  setResetAttemptToken,
  clearResetAttempt,
  getResetAttemptToken,
} from '../lib/resetAttemptStore';

export default function ResetScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const params = useLocalSearchParams<{ token?: string | string[] }>();

  // Determine initial state from params.token synchronously or from in-memory store
  const [tokenInvalid, setTokenInvalid] = useState(() => {
    const raw = params.token;
    if (raw === undefined || raw === null || raw === '') return false;
    return !(typeof raw === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(raw.trim()));
  });

  const [mode, setMode] = useState<'request' | 'confirm'>(() => {
    const raw = params.token;
    if (raw && typeof raw === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(raw.trim())) {
      setResetAttemptToken(raw.trim());
      return 'confirm';
    }
    if (getResetAttemptToken()) {
      return 'confirm';
    }
    return 'request';
  });

  const [tokenUsed, setTokenUsed] = useState(false);

  // Request form state
  const [requestEmail, setRequestEmail] = useState('');
  const [requestLoading, setRequestLoading] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [requestCooldown, setRequestCooldown] = useState(0);

  // Confirm form state
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [passwordFieldError, setPasswordFieldError] = useState<string | null>(null);
  const [confirmFieldError, setConfirmFieldError] = useState<string | null>(null);

  const wakingServer = useServerWakeNotice(requestLoading || confirmLoading);

  // Rate-limit cooldown countdown
  useEffect(() => {
    if (requestCooldown <= 0) return;
    const timer = setTimeout(() => {
      setRequestCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearTimeout(timer);
  }, [requestCooldown]);

  // Capture valid token in in-memory store and strip param without remount (Decision D)
  useEffect(() => {
    const raw = params.token;
    if (raw && typeof raw === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(raw.trim())) {
      const clean = raw.trim();
      setResetAttemptToken(clean);
      if (typeof router.setParams === 'function') {
        router.setParams({ token: undefined });
      }
    }
  }, [params.token, router]);

  // Validation
  const isEmailValid = /^\S+@\S+\.\S+$/.test(requestEmail.trim());
  const isPasswordLengthValid = password.length >= 10 && password.length <= 128;
  const doPasswordsMatch = password === confirmPassword;

  // --- Handlers: Request Reset Flow ---
  const handleRequestSubmit = async () => {
    if (!isEmailValid || requestLoading || requestCooldown > 0) return;

    setRequestLoading(true);
    setRequestError(null);

    const emailToSubmit = requestEmail.trim().toLowerCase();

    try {
      await apiClient.post('/api/v1/auth/password-reset/request', {
        email: emailToSubmit,
      });

      // Decision B: Store email in in-memory store only, never in URL
      setPendingEmail(emailToSubmit);
      router.push({
        pathname: '/check-email',
        params: { context: 'reset' },
      });
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          const waitTime = err.retryAfter ?? 60;
          setRequestCooldown(waitTime);
          setRequestError(`Too many requests. Please wait ${waitTime} seconds before trying again.`);
        } else if (err.status === 503) {
          setRequestError('Service temporarily unavailable. Please try again.');
        } else if (err.status === 500) {
          setRequestError('An unexpected error occurred. Please try again later.');
        } else {
          setRequestError(err.message || 'Failed to send reset link. Please try again.');
        }
      } else {
        const isTimeout =
          err instanceof Error &&
          (err.name === 'AbortError' || err.message.toLowerCase().includes('time'));
        setRequestError(
          isTimeout
            ? 'Request timed out. Please check your connection and try again.'
            : 'Unable to connect to server. Please check your internet connection.'
        );
      }
    } finally {
      setRequestLoading(false);
    }
  };

  // --- Handlers: Confirm New Password Flow ---
  const handleConfirmSubmit = async () => {
    const tokenToSubmit =
      getResetAttemptToken() ||
      (typeof params.token === 'string' ? params.token.trim() : null);

    if (!tokenToSubmit) {
      setConfirmError('Reset token is missing or expired. Please request a new link.');
      return;
    }

    if (!isPasswordLengthValid || !doPasswordsMatch || confirmLoading) {
      if (password.length > 128) {
        setPasswordFieldError('Password cannot exceed 128 characters.');
      } else if (password.length < 10) {
        setPasswordFieldError('Password must be at least 10 characters.');
      }
      if (!doPasswordsMatch) {
        setConfirmFieldError('Passwords do not match.');
      }
      return;
    }

    setConfirmLoading(true);
    setConfirmError(null);
    setPasswordFieldError(null);
    setConfirmFieldError(null);

    try {
      // API Contract §5.9: POST /api/v1/auth/password-reset/confirm with body { token, password }
      await apiClient.post('/api/v1/auth/password-reset/confirm', {
        token: tokenToSubmit,
        password,
      });

      // API Contract §4.1 Rule 3: Password reset does NOT log the user in.
      // All existing sessions have been revoked on the server; wipe local tokens and query cache.
      await useAuthStore.getState().clearSessionLocally();
      clearResetAttempt();
      clearPendingEmail();

      // Navigate to /login with notice
      router.replace({
        pathname: '/login',
        params: { notice: 'password_reset' },
      });
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.status === 410) {
          // Token expired or already consumed -> Render shared InvalidLink component
          setTokenUsed(true);
        } else if (err.status === 400) {
          // Validation error -> retain input values, display inline message
          setConfirmError(err.message || 'Password does not meet requirements.');
        } else if (err.status === 429) {
          setConfirmError('Too many attempts. Please wait a moment before trying again.');
        } else if (err.status === 503) {
          setConfirmError('Service temporarily unavailable. Please try again.');
        } else if (err.status === 500) {
          setConfirmError('An unexpected error occurred. Please try again.');
        } else {
          setConfirmError(err.message || 'Failed to update password. Please try again.');
        }
      } else {
        const isTimeout =
          err instanceof Error &&
          (err.name === 'AbortError' || err.message.toLowerCase().includes('time'));
        setConfirmError(
          isTimeout
            ? 'Request timed out. Please check your connection and try again.'
            : 'Unable to connect to server. Please check your internet connection.'
        );
      }
    } finally {
      setConfirmLoading(false);
    }
  };

  const switchToRequestForm = () => {
    setTokenInvalid(false);
    setTokenUsed(false);
    clearResetAttempt();
    setMode('request');
  };

  const handleNavBack = () => {
    clearResetAttempt();
    router.replace('/login');
  };

  // State: Token was malformed or expired (410)
  if (tokenInvalid || tokenUsed) {
    return (
      <Screen topAppBar={<TopAppBar title="Rota" onNav={handleNavBack} />}>
        <InvalidLink
          testID="reset-invalid-link"
          title="This link is no longer valid"
          message={
            tokenInvalid
              ? 'The password reset link is invalid or malformed.'
              : 'This password reset link has expired or has already been used.'
          }
          actionLabel="Request a new reset link"
          onAction={switchToRequestForm}
          secondaryActionLabel="Back to sign in"
          onSecondaryAction={handleNavBack}
        />
      </Screen>
    );
  }

  // --- Render Mode: Request Reset Form ---
  if (mode === 'request') {
    const isRequestDisabled = !isEmailValid || requestLoading || requestCooldown > 0;

    return (
      <Screen
        topAppBar={<TopAppBar title="Rota" onNav={handleNavBack} />}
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
            Reset your password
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
            Enter the email associated with your account and we will send you a link to reset your password.
          </Text>
        </View>

        {wakingServer && (
          <View style={styles.alertWrapper}>
            <Alert tone="info" title="Waking the server up">
              This can take up to a minute on free/dormant backend instances.
            </Alert>
          </View>
        )}

        {requestError && (
          <View style={styles.alertWrapper}>
            <Alert
              testID="reset-request-error-alert"
              tone="error"
              title={requestError}
              onClose={() => setRequestError(null)}
            />
          </View>
        )}

        <View style={styles.form}>
          <TextField
            testID="reset-request-email-input"
            label="Email"
            type="email"
            leadingIcon="mail"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
            value={requestEmail}
            onChangeText={(val) => {
              setRequestEmail(val);
              if (requestError) setRequestError(null);
            }}
            disabled={requestLoading}
          />
        </View>

        <View style={styles.actions}>
          <Button
            testID="reset-request-submit-button"
            size="large"
            fullWidth
            loading={requestLoading}
            disabled={isRequestDisabled}
            onPress={handleRequestSubmit}
          >
            {requestCooldown > 0
              ? `Try again in ${requestCooldown}s`
              : 'Send reset link'}
          </Button>

          <Button
            testID="reset-request-login-button"
            variant="text"
            size="large"
            fullWidth
            disabled={requestLoading}
            onPress={handleNavBack}
          >
            Back to sign in
          </Button>
        </View>
      </Screen>
    );
  }

  // --- Render Mode: Confirm New Password Form ---
  const isConfirmDisabled =
    !isPasswordLengthValid ||
    !doPasswordsMatch ||
    confirmLoading ||
    password.length === 0 ||
    confirmPassword.length === 0;

  return (
    <Screen
      topAppBar={<TopAppBar title="Rota" onNav={handleNavBack} />}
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
          Choose a new password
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
          Enter a new password for your account. You will use it to sign in on all your devices.
        </Text>
      </View>

      {wakingServer && (
        <View style={styles.alertWrapper}>
          <Alert tone="info" title="Waking the server up">
            This can take up to a minute on free/dormant backend instances.
          </Alert>
        </View>
      )}

      {confirmError && (
        <View style={styles.alertWrapper}>
          <Alert
            testID="reset-confirm-error-alert"
            tone="error"
            title={confirmError}
            onClose={() => setConfirmError(null)}
          />
        </View>
      )}

      <View style={styles.form}>
        <TextField
          testID="reset-password-input"
          label="New password"
          type="password"
          leadingIcon="lock"
          autoComplete="new-password"
          textContentType="newPassword"
          value={password}
          onChangeText={(val) => {
            setPassword(val);
            if (confirmError) setConfirmError(null);
            // Decision A: Show error on > 128 without silent truncation
            if (val.length > 128) {
              setPasswordFieldError('Password cannot exceed 128 characters.');
            } else {
              setPasswordFieldError(null);
            }
            if (confirmPassword && val !== confirmPassword) {
              setConfirmFieldError('Passwords do not match.');
            } else if (confirmPassword && val === confirmPassword) {
              setConfirmFieldError(null);
            }
          }}
          error={passwordFieldError}
          disabled={confirmLoading}
        />

        {/* Dynamic length policy indicator */}
        <View style={styles.checklistRow}>
          <Icon
            name={isPasswordLengthValid ? 'check_circle' : 'radio_button_unchecked'}
            size={18}
            color={isPasswordLengthValid ? theme.colors.success : theme.colors.outline}
          />
          <Text
            style={[
              styles.checklistText,
              {
                fontFamily: theme.typography.bodySmall.fontFamily,
                fontSize: theme.typography.bodySmall.fontSize,
                color: isPasswordLengthValid
                  ? theme.colors.textSuccess
                  : theme.colors.onSurfaceVariant,
              },
            ]}
          >
            10 to 128 characters
          </Text>
        </View>

        <TextField
          testID="reset-confirm-password-input"
          label="Confirm new password"
          type="password"
          leadingIcon="lock"
          autoComplete="new-password"
          textContentType="newPassword"
          value={confirmPassword}
          onChangeText={(val) => {
            setConfirmPassword(val);
            if (confirmError) setConfirmError(null);
            if (password && val !== password) {
              setConfirmFieldError('Passwords do not match.');
            } else {
              setConfirmFieldError(null);
            }
          }}
          error={confirmFieldError}
          disabled={confirmLoading}
        />
      </View>

      <View style={styles.actions}>
        <Button
          testID="reset-submit-button"
          size="large"
          fullWidth
          loading={confirmLoading}
          disabled={isConfirmDisabled}
          onPress={handleConfirmSubmit}
        >
          Save new password
        </Button>

        <Button
          testID="reset-confirm-login-button"
          variant="text"
          size="large"
          fullWidth
          disabled={confirmLoading}
          onPress={handleNavBack}
        >
          Back to sign in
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
    marginBottom: 4,
    paddingHorizontal: 4,
  },
  checklistText: {
    includeFontPadding: false,
  },
  actions: {
    gap: 12,
  },
});
