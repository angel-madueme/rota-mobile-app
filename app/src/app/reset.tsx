/**
 * ROTA — Password Reset Screen (Sub-Phase 10b-2 & Decision 0026)
 * Handles both:
 * 1. Request Reset Form (no token provided): dispatches POST /api/v1/auth/password-reset/request
 *    and routes to /check-email with context=reset and in-memory email store.
 * 2. Confirm New Password Form (token provided via deep link):
 *    - Validates token format ^[A-Za-z0-9_-]{1,128}$ (single string).
 *    - Immediately strips token from route via router.setParams({ token: undefined }) to prevent leaks.
 *    - Performs pre-flight check via POST /api/v1/auth/password-reset/check (Decision 0026).
 *    - If check returns 410, immediately renders shared InvalidLink component without showing form.
 *    - If check returns 200 or fails with non-410 (network/500/404/etc), falls back to showing form.
 *    - Survives screen remounts via resetAttemptStore.
 *    - Validates password length 10 to 128 characters without silent truncation.
 *    - On submit, dispatches POST /api/v1/auth/password-reset/confirm with { token, password }.
 *    - On 200 OK, wipes local sessions/cache without network logout and navigates to /login with success notice.
 */

import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, BackHandler } from 'react-native';
import { useRouter, useLocalSearchParams, type Href } from 'expo-router';
import { useTheme } from '../theme';
import { Screen } from '../components/layout/Screen';
import { KeyboardAwareScreen } from '../components/core/KeyboardAwareScreen';
import { TopAppBar } from '../components/navigation/TopAppBar';
import { TextField } from '../components/inputs/TextField';
import { Button } from '../components/actions/Button';
import { Alert } from '../components/feedback/Alert';
import { CircularProgress } from '../components/feedback/CircularProgress';
import { Icon } from '../components/core/Icon';
import { InvalidLink } from '../components/auth/InvalidLink';
import { apiClient, ApiError } from '../lib/apiClient';
import { useAuthStore } from '../lib/authStore';
import { setPendingEmail, clearPendingEmail } from '../lib/pendingEmailStore';
import { useServerWakeNotice } from '../lib/useServerWakeNotice';
import {
  validatePasswordRules,
  isPasswordValid,
  hasWhitespace,
  PASSWORD_NO_SPACES_ERROR,
} from '../lib/passwordRules';
import {
  useResetAttemptStore,
  clearResetAttempt,
  getResetAttemptToken,
} from '../lib/resetAttemptStore';
import { formatRetryAfter } from '../lib/formatRetryAfter';
import { parseTokenParam } from '../lib/deepLinkParams';

let inFlightCheckToken: string | null = null;

async function executeTokenCheck(tokenToCheck: string) {
  if (inFlightCheckToken === tokenToCheck) {
    return;
  }
  inFlightCheckToken = tokenToCheck;
  try {
    const res = await apiClient.post<{ valid: boolean }>(
      '/api/v1/auth/password-reset/check',
      { token: tokenToCheck }
    );
    if (res.valid) {
      useResetAttemptStore.getState().setCheckStatus('valid');
    } else {
      useResetAttemptStore.getState().setCheckStatus('invalid');
    }
  } catch (err: unknown) {
    if (err instanceof ApiError && err.status === 410) {
      useResetAttemptStore.getState().setCheckStatus('invalid');
    } else {
      // Fallback for ANY other error (network error, timeout, 429, 500, 503, 404):
      // Fall back to showing the form. Confirm route is the final authority.
      useResetAttemptStore.getState().setCheckStatus('valid');
    }
  } finally {
    inFlightCheckToken = null;
  }
}

export default function ResetScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const params = useLocalSearchParams<{ token?: string | string[] }>();

  const status = useAuthStore((s) => s.status);
  const { checkStatus } = useResetAttemptStore();
  const [dismissedInvalid, setDismissedInvalid] = useState(false);

  const parsedToken = parseTokenParam(params.token);

  // Determine token format validity directly during render (Decision 0031)
  // Missing token (e.g. Forgot password? or rota://reset) renders request form
  // Empty token (token=) or invalid characters/length renders InvalidLink without calling server
  const isTokenMalformed =
    !dismissedInvalid &&
    (parsedToken.status === 'empty' || parsedToken.status === 'invalid');

  const [mode, setMode] = useState<'request' | 'confirm'>(() => {
    const parsed = parseTokenParam(params.token);
    if (parsed.status === 'valid') {
      const clean = parsed.token;
      const current = useResetAttemptStore.getState();
      if (current.token !== clean) {
        current.startCheck(clean);
      }
      return 'confirm';
    }
    if (getResetAttemptToken()) {
      return 'confirm';
    }
    return 'request';
  });

  // Request form state
  const [requestEmail, setRequestEmail] = useState('');
  const [requestLoading, setRequestLoading] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [requestCooldown, setRequestCooldown] = useState(0);

  // Confirm form state
  const [password, setPassword] = useState('');
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [passwordFieldError, setPasswordFieldError] = useState<string | null>(null);
  const [confirmFieldError, setConfirmFieldError] = useState<string | null>(null);

  const wakingServer = useServerWakeNotice(
    requestLoading || confirmLoading || checkStatus === 'checking'
  );

  // Rate-limit cooldown countdown
  useEffect(() => {
    if (requestCooldown <= 0) return;
    const timer = setTimeout(() => {
      setRequestCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearTimeout(timer);
  }, [requestCooldown]);

  // Derived rate-limit message: shown strictly while requestCooldown > 0, auto-clearing when requestCooldown hits 0
  const requestRateLimitMsg =
    requestCooldown > 0
      ? `Too many requests. Please wait ${formatRetryAfter(requestCooldown)} before trying again.`
      : null;
  const displayRequestError = requestRateLimitMsg ?? requestError;

  // Pre-flight check and token stripping
  useEffect(() => {
    const parsed = parseTokenParam(params.token);

    if (parsed.status === 'valid') {
      const clean = parsed.token;
      const current = useResetAttemptStore.getState();

      if (current.token !== clean) {
        // A new link (different token) starts a fresh check
        current.startCheck(clean);
        if (typeof router.setParams === 'function') {
          router.setParams({ token: undefined });
        }
        void executeTokenCheck(clean);
      } else {
        if (typeof router.setParams === 'function') {
          router.setParams({ token: undefined });
        }
        if (current.checkStatus === 'checking') {
          void executeTokenCheck(clean);
        }
      }
      return;
    }

    // No route token in params: ensure in-progress check is triggered if initiated in constructor
    const current = useResetAttemptStore.getState();
    if (current.token && current.checkStatus === 'checking') {
      void executeTokenCheck(current.token);
    }
  }, [params.token, router]);

  // Validation
  const isEmailValid = /^\S+@\S+\.\S+$/.test(requestEmail.trim());
  const showPasswordRules = passwordFocused || password.length > 0;
  const passwordRules = validatePasswordRules(password);
  const isPasswordValidNow = isPasswordValid(password);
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
          setRequestError(null);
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

    if (!isPasswordValidNow || !doPasswordsMatch || confirmLoading) {
      if (hasWhitespace(password)) {
        setPasswordFieldError(PASSWORD_NO_SPACES_ERROR);
      } else if (password.length > 128) {
        setPasswordFieldError('Password cannot exceed 128 characters.');
      } else if (!isPasswordValidNow) {
        setPasswordFieldError('Password does not meet all requirements.');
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
          useResetAttemptStore.getState().setCheckStatus('invalid');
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
    setDismissedInvalid(true);
    clearResetAttempt();
    setMode('request');
    if (typeof router.setParams === 'function') {
      router.setParams({ token: undefined });
    }
  };

  const handleNavBack = useCallback(() => {
    clearResetAttempt();
    if (router.canGoBack()) {
      router.back();
    } else if (status === 'signedIn') {
      router.replace('/home' as Href);
    } else {
      router.replace('/login');
    }
  }, [router, status]);

  const handleExitToLogin = useCallback(() => {
    clearResetAttempt();
    if (status === 'signedIn') {
      router.replace('/home' as Href);
    } else {
      router.replace('/login');
    }
  }, [router, status]);

  // Hardware back button behavior (Phase 10c & Decision 0031)
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (router.canGoBack()) {
        router.back();
      } else if (status === 'signedIn') {
        router.replace('/home' as Href);
      } else {
        router.replace('/login');
      }
      return true;
    });
    return () => sub.remove();
  }, [router, status]);

  // State: Token was malformed or expired/used (410)
  if (isTokenMalformed || checkStatus === 'invalid') {
    return (
      <Screen topAppBar={<TopAppBar onNav={handleNavBack} />}>
        <InvalidLink
          testID="reset-invalid-link"
          title="This link is no longer valid"
          message={
            isTokenMalformed
              ? 'The password reset link is invalid or malformed.'
              : 'This password reset link has expired or has already been used.'
          }
          actionLabel="Request a new reset link"
          onAction={switchToRequestForm}
          secondaryActionLabel="Back to sign in"
          onSecondaryAction={handleExitToLogin}
        />
      </Screen>
    );
  }

  // State: Pre-flight token check in progress
  if (mode === 'confirm' && checkStatus === 'checking') {
    return (
      <Screen
        topAppBar={<TopAppBar onNav={handleNavBack} />}
        contentContainerStyle={[
          styles.container,
          { paddingHorizontal: theme.spacing.screenPadding },
        ]}
      >
        {wakingServer && (
          <View style={styles.alertWrapper}>
            <Alert tone="info" title="Waking the server up">
              This can take up to a minute on free/dormant backend instances.
            </Alert>
          </View>
        )}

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
            Checking reset link…
          </Text>
        </View>
      </Screen>
    );
  }

  // --- Render Mode: Request Reset Form ---
  if (mode === 'request') {
    const isRequestDisabled = !isEmailValid || requestLoading || requestCooldown > 0;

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

        {displayRequestError && (
          <View style={styles.alertWrapper}>
            <Alert
              testID="reset-request-error-alert"
              tone="error"
              title={displayRequestError}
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
            onPress={handleExitToLogin}
          >
            Back to sign in
          </Button>
        </View>
      </KeyboardAwareScreen>
    );
  }

  // --- Render Mode: Confirm New Password Form ---
  const isConfirmDisabled =
    !isPasswordValidNow ||
    !doPasswordsMatch ||
    hasWhitespace(password) ||
    password.length > 128 ||
    confirmLoading ||
    password.length === 0 ||
    confirmPassword.length === 0;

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
          onFocus={() => setPasswordFocused(true)}
          onBlur={() => {}}
          onChangeText={(val) => {
            setPassword(val);
            if (confirmError) setConfirmError(null);
            // Decision 0029 & Decision A: Show error on whitespace or > 128 characters without silent truncation
            if (hasWhitespace(val)) {
              setPasswordFieldError(PASSWORD_NO_SPACES_ERROR);
            } else if (val.length > 128) {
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

        {/* 5-Rule Password Checklist (Decision 0027) */}
        {showPasswordRules && (
          <View testID="password-rules-checklist" style={styles.checklistContainer}>
            {passwordRules.map((rule) => (
              <View
                key={rule.id}
                testID={`reset-rule-${rule.id}`}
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
                      color: rule.met
                        ? theme.colors.textSuccess
                        : theme.colors.onSurfaceVariant,
                    },
                  ]}
                >
                  {rule.label}
                </Text>
              </View>
            ))}
          </View>
        )}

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
          onPress={handleExitToLogin}
        >
          Back to sign in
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
  loadingContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    gap: 16,
  },
  loadingText: {
    includeFontPadding: false,
  },
});
