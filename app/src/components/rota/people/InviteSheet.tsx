/**
 * ROTA — InviteSheet Component (Phase 15)
 * Modal bottom sheet for inviting a Manager or Staff member by email.
 * Composed from BottomSheet, TextField, SegmentedButton, Alert, and Button.
 */

import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../../theme';
import { BottomSheet } from '../../overlays/BottomSheet';
import { TextField } from '../../inputs/TextField';
import { SegmentedButton } from '../../actions/SegmentedButton';
import { Button } from '../../actions/Button';
import { Alert } from '../../feedback/Alert';
import { useKeyboardAware } from '../../core/KeyboardAwareScreen';
import { mapInviteError } from '../../../lib/inviteErrors';
import type { CreateInviteInput, InviteRole } from '../../../lib/teams';

const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

export interface InviteSheetProps {
  open: boolean;
  hasPendingInvites: boolean;
  onClose: () => void;
  onSubmitInvite: (input: CreateInviteInput) => Promise<unknown>;
  onSuccess: (sentEmail: string) => void | Promise<void>;
  onRefetchMe: () => Promise<void>;
}

interface InviteSheetFormBodyProps {
  email: string;
  onChangeEmail: (text: string) => void;
  role: InviteRole;
  onChangeRole: (role: InviteRole) => void;
  emailError: string | null;
  generalError: string | null;
  sending: boolean;
}

function InviteSheetFormBody({
  email,
  onChangeEmail,
  role,
  onChangeRole,
  emailError,
  generalError,
  sending,
}: InviteSheetFormBodyProps): React.ReactElement {
  const { theme } = useTheme();
  const { scrollToFocusedInput, scrollToEnd } = useKeyboardAware();

  // Keep server/network errors visible right above the Send invite button without scrolling away.
  useEffect(() => {
    if (generalError) {
      scrollToEnd();
    }
  }, [generalError, scrollToEnd]);

  return (
    <View style={styles.form}>
      <TextField
        testID="invite-email-input"
        label="Email address"
        placeholder="staff@example.com"
        type="email"
        value={email}
        onChangeText={onChangeEmail}
        onFocus={() => scrollToFocusedInput()}
        error={emailError ?? undefined}
        keyboardType="email-address"
        autoCapitalize="none"
        disabled={sending}
      />

      <View style={styles.roleGroup}>
        <Text
          style={[
            styles.roleLabel,
            {
              fontFamily: theme.typography.labelLarge.fontFamily,
              fontSize: theme.typography.labelLarge.fontSize,
              lineHeight: theme.typography.labelLarge.lineHeight,
              color: theme.colors.onSurface,
            },
          ]}
        >
          Role
        </Text>
        <SegmentedButton
          testID="invite-role-segmented"
          ariaLabel="Role"
          value={role}
          onChange={(nextRole) => {
            if (sending) return;
            onChangeRole(nextRole as InviteRole);
          }}
          options={[
            { value: 'MANAGER', label: 'Manager', testID: 'invite-role-manager' },
            { value: 'STAFF', label: 'Staff', testID: 'invite-role-staff' },
          ]}
        />
      </View>

      {generalError ? (
        <Alert
          testID="invite-sheet-error"
          tone="error"
          title={generalError}
        />
      ) : null}
    </View>
  );
}

export function InviteSheet({
  open,
  hasPendingInvites,
  onClose,
  onSubmitInvite,
  onSuccess,
  onRefetchMe,
}: InviteSheetProps): React.ReactElement | null {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InviteRole>('STAFF');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    if (!open) {
      isSubmittingRef.current = false;
    }
  }, [open]);

  const resetForm = () => {
    setEmail('');
    setRole('STAFF');
    setEmailError(null);
    setGeneralError(null);
  };

  const handleClose = () => {
    if (sending) return;
    resetForm();
    onClose();
  };

  const trimmedEmail = email.trim();
  const isDisabled = trimmedEmail.length === 0 || sending;

  const handleSendInvite = async () => {
    if (trimmedEmail.length === 0) {
      return;
    }
    setGeneralError(null);

    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setEmailError('Enter a valid email address.');
      return;
    }

    if (isSubmittingRef.current || sending) {
      return;
    }

    const normalizedEmail = trimmedEmail.toLowerCase();
    setEmailError(null);
    isSubmittingRef.current = true;
    setSending(true);

    try {
      await onSubmitInvite({
        email: normalizedEmail,
        role,
      });
      resetForm();
      await onSuccess(normalizedEmail);
    } catch (err: unknown) {
      const outcome = mapInviteError(err, { hasPendingInvites });
      if (outcome.action === 'quiet') {
        return;
      }
      if (outcome.action === 'close_and_refetch_me') {
        resetForm();
        onClose();
        await onRefetchMe();
        return;
      }
      if (outcome.action === 'show') {
        setGeneralError(outcome.message);
      }
    } finally {
      setSending(false);
      isSubmittingRef.current = false;
    }
  };

  return (
    <BottomSheet
      testID="invite-sheet"
      open={open}
      onClose={handleClose}
      title="Invite member"
      actions={
        <Button
          testID="invite-send-button"
          variant="filled"
          size="large"
          fullWidth
          loading={sending}
          disabled={isDisabled}
          onPress={handleSendInvite}
        >
          Send invite
        </Button>
      }
    >
      <InviteSheetFormBody
        email={email}
        onChangeEmail={(text) => {
          setEmail(text);
          if (emailError) setEmailError(null);
          if (generalError) setGeneralError(null);
        }}
        role={role}
        onChangeRole={setRole}
        emailError={emailError}
        generalError={generalError}
        sending={sending}
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: 16,
    paddingBottom: 8,
  },
  roleGroup: {
    gap: 8,
  },
  roleLabel: {
    includeFontPadding: false,
  },
});
