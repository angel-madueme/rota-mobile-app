/**
 * ROTA — Manage Member Bottom Sheet (Phase 17b)
 * Allows the Owner to change a non-Owner member's role (Manager or Staff)
 * or trigger member removal confirmation.
 * Composed from shared BottomSheet, SegmentedButton, Alert, and Button.
 */

import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../../theme';
import { Button } from '../../actions/Button';
import { SegmentedButton } from '../../actions/SegmentedButton';
import { useKeyboardAware } from '../../core/KeyboardAwareScreen';
import { Alert } from '../../feedback/Alert';
import { BottomSheet } from '../../overlays/BottomSheet';
import { mapMemberManageError } from '../../../lib/memberErrors';
import type { InviteRole, TeamMember } from '../../../lib/teams';

export interface ManageMemberSheetProps {
  open: boolean;
  member: TeamMember | null;
  removing: boolean;
  onClose: () => void;
  onSubmitRoleChange: (userId: string, role: InviteRole) => Promise<unknown>;
  onRoleSaved: () => Promise<void> | void;
  onCloseWithSnackbar: (message: string) => Promise<void> | void;
  onRequestRemove: () => void;
}

interface ManageMemberSheetBodyProps {
  email: string;
  selectedRole: InviteRole;
  onChangeRole: (role: InviteRole) => void;
  saveError: string | null;
  busy: boolean;
  onRequestRemove: () => void;
}

function ManageMemberSheetBody({
  email,
  selectedRole,
  onChangeRole,
  saveError,
  busy,
  onRequestRemove,
}: ManageMemberSheetBodyProps): React.ReactElement {
  const { theme } = useTheme();
  const { scrollToTop } = useKeyboardAware();

  useEffect(() => {
    if (saveError) {
      scrollToTop();
    }
  }, [saveError, scrollToTop]);

  return (
    <View style={styles.body}>
      {saveError ? (
        <Alert
          testID="manage-member-error"
          tone="error"
          title={saveError}
        />
      ) : null}

      <Text
        testID="manage-member-email"
        style={{
          fontFamily: theme.typography.bodyMedium.fontFamily,
          fontSize: theme.typography.bodyMedium.fontSize,
          lineHeight: theme.typography.bodyMedium.lineHeight,
          color: theme.colors.onSurfaceVariant,
        }}
      >
        {email}
      </Text>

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
          testID="manage-member-role-segmented"
          ariaLabel={`Role for ${email}`}
          value={selectedRole}
          onChange={(nextRole) => {
            if (busy) return;
            onChangeRole(nextRole as InviteRole);
          }}
          options={[
            {
              value: 'MANAGER',
              label: 'Manager',
              testID: 'manage-member-role-manager',
              disabled: busy,
            },
            {
              value: 'STAFF',
              label: 'Staff',
              testID: 'manage-member-role-staff',
              disabled: busy,
            },
          ]}
        />
      </View>

      <View style={{ paddingTop: theme.spacing.space16 }}>
        <Button
          testID="manage-member-remove-button"
          variant="outlined"
          size="large"
          fullWidth
          destructive
          leadingIcon="delete"
          disabled={busy}
          ariaLabel={`Remove ${email} from team`}
          onPress={() => {
            if (busy) return;
            onRequestRemove();
          }}
        >
          Remove from team
        </Button>
      </View>
    </View>
  );
}

function ManageMemberSheetInner({
  open,
  member,
  removing,
  onClose,
  onSubmitRoleChange,
  onRoleSaved,
  onCloseWithSnackbar,
  onRequestRemove,
}: ManageMemberSheetProps): React.ReactElement | null {
  const initialRole: InviteRole = member?.role === 'MANAGER' ? 'MANAGER' : 'STAFF';
  const [selectedRole, setSelectedRole] = useState<InviteRole>(initialRole);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isSavingRef = useRef(false);

  const busy = saving || removing;
  const email = member?.user.email ?? '';
  const isSaveDisabled = !member || selectedRole === initialRole || busy;

  const handleClose = () => {
    if (busy) return;
    setSaveError(null);
    onClose();
  };

  const handleSave = async () => {
    if (!member || selectedRole === initialRole || isSavingRef.current || busy) {
      return;
    }

    setSaveError(null);
    isSavingRef.current = true;
    setSaving(true);

    try {
      await onSubmitRoleChange(member.userId, selectedRole);
      await onRoleSaved();
    } catch (err: unknown) {
      const outcome = mapMemberManageError(err, 'save');
      if (outcome.action === 'quiet') {
        return;
      }
      if (outcome.action === 'close_refresh_snackbar') {
        setSaveError(null);
        await onCloseWithSnackbar(outcome.message);
        return;
      }
      setSaveError(outcome.message);
    } finally {
      setSaving(false);
      isSavingRef.current = false;
    }
  };

  return (
    <BottomSheet
      testID="manage-member-sheet"
      open={open}
      onClose={handleClose}
      title="Manage member"
      actions={
        <Button
          testID="manage-member-save-button"
          variant="filled"
          size="large"
          fullWidth
          loading={saving}
          disabled={isSaveDisabled}
          ariaLabel={`Save role changes for ${email}`}
          onPress={handleSave}
        >
          Save changes
        </Button>
      }
    >
      <ManageMemberSheetBody
        email={email}
        selectedRole={selectedRole}
        onChangeRole={(nextRole) => {
          setSelectedRole(nextRole);
          if (saveError) setSaveError(null);
        }}
        saveError={saveError}
        busy={busy}
        onRequestRemove={onRequestRemove}
      />
    </BottomSheet>
  );
}

export function ManageMemberSheet(
  props: ManageMemberSheetProps,
): React.ReactElement | null {
  const sheetKey =
    props.open && props.member
      ? `${props.member.userId}:${props.member.role}`
      : 'closed';
  return <ManageMemberSheetInner key={sheetKey} {...props} />;
}

const styles = StyleSheet.create({
  body: {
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
