/**
 * ROTA — Create Team Screen (Phase 13)
 * For a signed-in, verified user with no team.
 * Enforces API-CONTRACT.md §9 contract, validation, IANA time zones, and design system tokens.
 */

import React, { useContext, useState, useEffect, useMemo, useRef } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useTheme } from '../theme';
import { KeyboardAwareScreen } from '../components/core/KeyboardAwareScreen';
import { useScreenInsets } from '../components/layout/Screen';
import { TOP_APP_BAR_HEIGHT } from '../components/navigation/TopAppBar';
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
import { useSignOut } from '../lib/useSignOut';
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

export default function CreateTeamScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const insets = useScreenInsets();
  const hasNoticeHost = useContext(RemovedNoticeHostContext);
  const setActiveTeamId = useAuthStore((s) => s.setActiveTeamId);
  const { loggingOut, handleLogout } = useSignOut();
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
  const isSubmitDisabled = trimmedName.length === 0 || !timeZone || loading || loggingOut;

  const handleCreateTeam = async () => {
    setHasAttemptedSubmit(true);
    setGeneralError(null);
    setServerNameError(null);

    if (trimmedName.length < 2 || trimmedName.length > 60) {
      return;
    }

    if (isSubmittingRef.current || loading || loggingOut) {
      return;
    }

    isSubmittingRef.current = true;
    setLoading(true);

    try {
      const response = await apiClient.post<CreateTeamResponse>('/api/v1/teams', {
        name: trimmedName,
        timeZone,
      });

      // Update active team in store
      setActiveTeamId(response.id);

      // Invalidate and refetch GET /api/v1/me in query cache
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
    <View style={styles.root}>
      <KeyboardAwareScreen
        baseBottomPadding={40}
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
              lineHeight: theme.typography.headlineMedium.lineHeight,
              color: theme.colors.onBackground,
            },
          ]}
        >
          Create your team
        </Text>
        <Text
          style={[
            styles.subtitle,
            {
              fontFamily: theme.typography.bodyMedium.fontFamily,
              fontSize: theme.typography.bodyMedium.fontSize,
              lineHeight: theme.typography.bodyMedium.lineHeight,
              color: theme.colors.onSurfaceVariant,
            },
          ]}
        >
          Name your team and set its time zone. Shifts show in this time zone for everyone.
        </Text>
      </View>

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
          disabled={loading || loggingOut}
          autoCapitalize="words"
          style={styles.field}
        />

        <SelectField
          testID="create-team-timezone-select"
          label="Time zone"
          options={timeZoneOptions}
          value={timeZone}
          onChange={(tz) => setTimeZone(tz)}
          searchable
          disabled={loading || loggingOut}
          placeholder="Search time zone"
          style={styles.field}
        />

        <Button
          testID="create-team-submit-button"
          variant="filled"
          size="large"
          fullWidth
          onPress={handleCreateTeam}
          disabled={isSubmitDisabled}
          loading={loading}
          style={styles.button}
        >
          Create team
        </Button>

        <View
          style={[
            styles.inviteSignOutSection,
            { marginTop: theme.spacing.sectionGap, gap: theme.spacing.stackSm },
          ]}
        >
          <Text
            testID="create-team-invite-helper"
            style={[
              styles.inviteHelperText,
              {
                fontFamily: theme.typography.bodyMedium.fontFamily,
                fontSize: theme.typography.bodyMedium.fontSize,
                lineHeight: theme.typography.bodyMedium.lineHeight,
                color: theme.colors.onSurfaceVariant,
              },
            ]}
          >
            Waiting for an invite? Open the invite link from your email and you will join that team.
          </Text>

          <Button
            testID="create-team-signout-button"
            variant="text"
            size="medium"
            onPress={handleLogout}
            loading={loggingOut}
            disabled={loading || loggingOut}
          >
            Sign out
          </Button>
        </View>
      </View>
      </KeyboardAwareScreen>

      {!hasNoticeHost ? <RemovedFromTeamDialog /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  container: {
    paddingBottom: 40,
  },
  header: {
    marginBottom: 24,
  },
  title: {
    marginBottom: 8,
  },
  subtitle: {
    marginBottom: 8,
  },
  alert: {
    marginBottom: 16,
  },
  form: {
    width: '100%',
  },
  field: {
    marginBottom: 20,
  },
  button: {
    marginTop: 8,
  },
  inviteSignOutSection: {
    alignItems: 'center',
  },
  inviteHelperText: {
    textAlign: 'center',
  },
});
