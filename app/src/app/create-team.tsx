/**
 * ROTA — Create Team Screen (Phase 13)
 * For a signed-in, verified user with no team.
 * Enforces API-CONTRACT.md §9 contract, validation, IANA time zones, and design system tokens.
 */

import React, { useCallback, useContext, useState, useEffect, useMemo, useRef } from 'react';
import { BackHandler, View, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useTheme } from '../theme';
import { KeyboardAwareScreen } from '../components/core/KeyboardAwareScreen';
import { GradientBackground } from '../components/layout/GradientBackground';
import { FirstRunHeader } from '../components/rota/people/FirstRunHeader';
import { TextField } from '../components/inputs/TextField';
import { SelectField } from '../components/inputs/SelectField';
import { Button } from '../components/actions/Button';
import { Alert } from '../components/feedback/Alert';
import {
  RemovedFromTeamDialog,
  RemovedNoticeHostContext,
} from '../components/rota/people/RemovedFromTeamDialog';
import { apiClient, ApiError } from '../lib/apiClient';
import { useAuthStore } from '../lib/authStore';
import {
  isPendingInviteExpired,
  usePendingInviteStore,
} from '../lib/pendingInviteStore';
import { queryClient } from '../lib/queryClient';
import {
  ME_QUERY_KEY,
  CreateTeamResponse,
  getDefaultTimeZone,
  getTimeZoneOptions,
  useMeQuery,
} from '../lib/teams';

function getCloseFallbackHref(from: string | string[] | undefined): Href {
  const source = Array.isArray(from) ? from[0] : from;
  if (source === 'team') return '/home/team' as Href;
  if (source === 'schedule') return '/home/schedule' as Href;
  if (source === 'activity') return '/home/activity' as Href;
  return '/start' as Href;
}

export default function CreateTeamScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ from?: string | string[] }>();
  const { theme } = useTheme();
  const hasNoticeHost = useContext(RemovedNoticeHostContext);
  const setActiveTeamId = useAuthStore((s) => s.setActiveTeamId);
  const pendingToken = usePendingInviteStore((s) => s.token);
  const pendingSavedAt = usePendingInviteStore((s) => s.savedAt);
  const pendingHydrated = usePendingInviteStore((s) => s.hydrated);

  // Pending invite must be handled before creating a new team
  useEffect(() => {
    if (
      pendingHydrated &&
      pendingToken &&
      !isPendingInviteExpired(pendingSavedAt)
    ) {
      router.replace('/invite' as Href);
    }
  }, [pendingHydrated, pendingToken, pendingSavedAt, router]);

  // Form state
  const [deviceTimeZone] = useState(() => getDefaultTimeZone());
  const [name, setName] = useState('');
  const [timeZone, setTimeZone] = useState(deviceTimeZone);
  const [nameTouched, setNameTouched] = useState(false);
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [loading, setLoading] = useState(false);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [serverNameError, setServerNameError] = useState<string | null>(null);

  // Submitting ref lock to strictly prevent double-submits on rapid taps
  const isSubmittingRef = useRef(false);

  // Query existing memberships — if user already has a team, skip this screen
  const { data: meData } = useMeQuery();
  useEffect(() => {
    if (meData?.memberships && meData.memberships.length > 0) {
      router.replace('/home' as Href);
    }
  }, [meData, router]);

  // Curated IANA time zones with city labels, auto-including device zone or current value if outside list
  const timeZoneOptions = useMemo(() => {
    return getTimeZoneOptions(deviceTimeZone, timeZone);
  }, [deviceTimeZone, timeZone]);

  // Validation rules
  const trimmedName = name.trim();
  const nameError = useMemo(() => {
    if (!nameTouched && !hasAttemptedSubmit) return null;
    if (trimmedName.length < 2) {
      return 'Team name needs at least 2 characters.';
    }
    if (trimmedName.length > 60) {
      return 'Team name can have up to 60 characters.';
    }
    return serverNameError;
  }, [nameTouched, hasAttemptedSubmit, trimmedName, serverNameError]);

  // Empty (trimmed) disables the button; >= 1 character enables tap validation
  const isSubmitDisabled = trimmedName.length === 0 || !timeZone || loading;

  const handleClose = useCallback(() => {
    const canGoBackFn = (router as { canGoBack?: () => boolean }).canGoBack;
    if (typeof canGoBackFn === 'function' && canGoBackFn()) {
      router.back();
      return;
    }
    router.replace(getCloseFallbackHref(params.from));
  }, [router, params.from]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!isSubmittingRef.current && !loading) {
        handleClose();
      }
      return true;
    });
    return () => sub.remove();
  }, [handleClose, loading]);

  const handleCreateTeam = async () => {
    setHasAttemptedSubmit(true);
    setGeneralError(null);
    setServerNameError(null);

    if (trimmedName.length < 2 || trimmedName.length > 60) {
      return;
    }

    if (isSubmittingRef.current || loading) {
      return;
    }

    isSubmittingRef.current = true;
    setLoading(true);

    try {
      const response = await apiClient.post<CreateTeamResponse>('/api/v1/teams', {
        name: trimmedName,
        timeZone,
      });

      // Clear session skip state and update active team in store
      useAuthStore.getState().clearFirstRunSkip();
      setActiveTeamId(response.id);

      // Invalidate GET /api/v1/me in query cache
      await queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });

      // Land on the signed-in home
      router.replace('/home' as Href);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.status === 400) {
          // If message mentions name, show as field error; otherwise generic message
          const msg = err.message || '';
          if (msg.toLowerCase().includes('name')) {
            setServerNameError(msg);
          } else {
            setGeneralError(msg || 'Could not create the team. Try again.');
          }
        } else if (err.status === 401) {
          // Session terminator has already signed the user out and the auth gate moves them
          return;
        } else if (err.status === 403 && err.code === 'EMAIL_NOT_VERIFIED') {
          // Send unverified user to verify-email-needed screen
          router.push('/verify-email-needed');
        } else {
          setGeneralError(err.message || 'Could not create the team. Try again.');
        }
      } else {
        const isTimeout =
          err instanceof Error &&
          (err.name === 'AbortError' || err.message.toLowerCase().includes('time'));
        if (isTimeout) {
          setGeneralError('Request timed out. Please check your connection and try again.');
        } else {
          setGeneralError('Unable to connect to server. Please check your internet connection.');
        }
      }
    } finally {
      setLoading(false);
      isSubmittingRef.current = false;
    }
  };

  return (
    <GradientBackground testID="create-team-screen">
      <KeyboardAwareScreen
        testID="create-team-keyboard-screen"
        style={styles.transparentScreen}
        baseBottomPadding={theme.spacing.space24}
        contentContainerStyle={[
          styles.container,
          {
            paddingHorizontal: theme.spacing.screenPadding,
            gap: theme.spacing.space24,
          },
        ]}
        footer={
          <Button
            testID="create-team-submit-button"
            variant="filled"
            size="large"
            fullWidth
            onPress={handleCreateTeam}
            disabled={isSubmitDisabled}
            loading={loading}
          >
            Create team
          </Button>
        }
      >
        <FirstRunHeader
          title="Create team"
          subtitle="Name your team and set its time zone. Shifts show in this time zone for everyone."
          onClose={handleClose}
          closeDisabled={loading}
          closeTestID="create-team-close-button"
          titleTestID="create-team-title"
          subtitleTestID="create-team-subtitle"
        />

        {generalError && (
          <Alert
            tone="error"
            style={styles.alert}
            testID="create-team-alert"
          >
            {generalError}
          </Alert>
        )}

        <View style={styles.form}>
          <TextField
            testID="create-team-name-input"
            label="Team name"
            value={name}
            onChangeText={(text) => {
              setName(text);
              if (serverNameError) setServerNameError(null);
            }}
            onBlur={() => setNameTouched(true)}
            placeholder="e.g. Harbour Street Café"
            error={nameError}
            supportingText={nameError ? undefined : '2 to 60 characters'}
            disabled={loading}
            autoCapitalize="words"
            onGradient
            style={styles.field}
          />

          <SelectField
            testID="create-team-timezone-select"
            label="Time zone"
            options={timeZoneOptions}
            value={timeZone}
            onChange={(tz) => setTimeZone(tz)}
            searchable
            disabled={loading}
            placeholder="Search time zone"
            onGradient
            style={styles.field}
          />
        </View>
      </KeyboardAwareScreen>

      {!hasNoticeHost ? <RemovedFromTeamDialog /> : null}
    </GradientBackground>
  );
}

const styles = StyleSheet.create({
  transparentScreen: {
    backgroundColor: 'transparent',
  },
  container: {
    flexGrow: 1,
  },
  alert: {
    marginBottom: 8,
  },
  form: {
    width: '100%',
  },
  field: {
    marginBottom: 20,
  },
});
