/**
 * ROTA - RequestSwapSheet Component (Phase 22)
 * Modal BottomSheet opened from ShiftDetailSheet so a shift's current assignee
 * can choose a teammate to swap with and send a swap request.
 */

import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../../theme';
import { Button } from '../../actions/Button';
import { Avatar } from '../../containment/Avatar';
import { ListItem } from '../../containment/ListItem';
import { TextField } from '../../inputs/TextField';
import { BottomSheet } from '../../overlays/BottomSheet';
import { formatSwapShiftWhen } from '../../../lib/shiftTime';
import type { Shift } from '../../../lib/shifts';
import { sortTeamMembers, type TeamMember } from '../../../lib/teams';

export interface RequestSwapSheetProps {
  open: boolean;
  shift: Shift | null;
  teamTimeZone: string;
  currentUserId?: string;
  members: readonly TeamMember[];
  submitting?: boolean;
  onClose: () => void;
  onConfirm: (targetUserId: string) => void;
}

export function RequestSwapSheet({
  open,
  shift,
  teamTimeZone,
  currentUserId,
  members,
  submitting = false,
  onClose,
  onConfirm,
}: RequestSwapSheetProps): React.ReactElement | null {
  if (!open || !shift) {
    return null;
  }

  return (
    <RequestSwapSheetBody
      key={shift.id}
      shift={shift}
      teamTimeZone={teamTimeZone}
      currentUserId={currentUserId}
      members={members}
      submitting={submitting}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}

interface RequestSwapSheetBodyProps extends Omit<RequestSwapSheetProps, 'open' | 'shift'> {
  shift: Shift;
}

function RequestSwapSheetBody({
  shift,
  teamTimeZone,
  currentUserId,
  members,
  submitting = false,
  onClose,
  onConfirm,
}: RequestSwapSheetBodyProps): React.ReactElement {
  const { theme } = useTheme();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  const eligibleMembers = useMemo(() => {
    const others = members.filter((member) => member.userId !== currentUserId);
    return sortTeamMembers(others);
  }, [members, currentUserId]);

  const filteredMembers = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) {
      return eligibleMembers;
    }
    return eligibleMembers.filter((member) =>
      member.user.email.toLowerCase().includes(query),
    );
  }, [eligibleMembers, searchQuery]);

  const shiftWhen = formatSwapShiftWhen(shift.startsAt, shift.endsAt, teamTimeZone);

  return (
    <BottomSheet
      testID="request-swap-sheet"
      open
      onClose={submitting ? undefined : onClose}
      title="Request swap"
      actions={
        <View style={styles.footerRow}>
          <Button
            testID="request-swap-cancel-button"
            variant="outlined"
            disabled={submitting}
            onPress={onClose}
            style={styles.footerButton}
          >
            Cancel
          </Button>
          <Button
            testID="request-swap-send-button"
            variant="filled"
            loading={submitting}
            disabled={!selectedUserId || submitting}
            onPress={() => {
              if (selectedUserId) {
                onConfirm(selectedUserId);
              }
            }}
            style={styles.footerButton}
          >
            Send request
          </Button>
        </View>
      }
    >
      <View style={styles.body}>
        <View
          testID="request-swap-shift-summary"
          style={[
            styles.summaryCard,
            {
              backgroundColor: theme.colors.cardSurface,
              borderColor: theme.colors.outlineVariant,
              borderRadius: theme.components.cardRadius,
            },
          ]}
        >
          <Text
            numberOfLines={2}
            style={{
              fontFamily: theme.typography.titleMedium.fontFamily,
              fontSize: theme.typography.titleMedium.fontSize,
              lineHeight: theme.typography.titleMedium.lineHeight,
              color: theme.colors.onSurface,
            }}
          >
            {shift.title}
          </Text>
          <Text
            style={{
              fontFamily: theme.typography.bodyMedium.fontFamily,
              fontSize: theme.typography.bodyMedium.fontSize,
              lineHeight: theme.typography.bodyMedium.lineHeight,
              color: theme.colors.onSurfaceVariant,
            }}
          >
            {shiftWhen}
          </Text>
        </View>

        <TextField
          testID="request-swap-search"
          label="Swap with"
          leadingIcon="search"
          placeholder="Search team member"
          value={searchQuery}
          onChangeText={setSearchQuery}
          disabled={submitting}
        />

        {eligibleMembers.length === 0 ? (
          <Text
            testID="request-swap-no-members"
            style={{
              fontFamily: theme.typography.bodyMedium.fontFamily,
              fontSize: theme.typography.bodyMedium.fontSize,
              lineHeight: theme.typography.bodyMedium.lineHeight,
              color: theme.colors.onSurfaceVariant,
            }}
          >
            No other team members available to swap with.
          </Text>
        ) : filteredMembers.length === 0 ? (
          <Text
            testID="request-swap-no-matches"
            style={{
              fontFamily: theme.typography.bodyMedium.fontFamily,
              fontSize: theme.typography.bodyMedium.fontSize,
              lineHeight: theme.typography.bodyMedium.lineHeight,
              color: theme.colors.onSurfaceVariant,
            }}
          >
            No team members match your search.
          </Text>
        ) : (
          <View
            style={[
              styles.memberListBox,
              {
                borderColor: theme.colors.outlineVariant,
                borderRadius: theme.components.cardRadius,
              },
            ]}
          >
            <ScrollView
              style={styles.memberScroll}
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
            >
              {filteredMembers.map((member, index) => (
                <ListItem
                  key={member.userId}
                  testID={`request-swap-member-${member.userId}`}
                  headline={member.user.email}
                  leading={<Avatar name={member.user.email} size={32} />}
                  selected={selectedUserId === member.userId}
                  disabled={submitting}
                  divider={index < filteredMembers.length - 1}
                  lines={1}
                  onPress={() => setSelectedUserId(member.userId)}
                />
              ))}
            </ScrollView>
          </View>
        )}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: 12,
  },
  summaryCard: {
    borderWidth: 1,
    padding: 14,
    gap: 2,
  },
  memberListBox: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  memberScroll: {
    maxHeight: 240,
  },
  footerRow: {
    flexDirection: 'row',
    gap: 12,
  },
  footerButton: {
    flex: 1,
  },
});
