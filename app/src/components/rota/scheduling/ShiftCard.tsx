/**
 * ROTA - ShiftCard Component
 * Ported from docs/design-system/components/rota/scheduling/ShiftCard.d.ts & .jsx.
 * Displays strictly PRD shift fields: 24h range, title, assignee email + Avatar (or Unassigned),
 * StatusBadge (mine / unassigned), and optional note. Out-of-scope kit extras omitted.
 */

import React from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../../../theme';
import { Icon } from '../../core/Icon';
import { Avatar } from '../../containment/Avatar';
import { StatusBadge, resolveShiftBadges } from './StatusBadge';
import { TimeRange } from './WeekSelector';
import type { PendingCoverOfferSummary } from '../../../lib/shifts';

export interface ShiftCardProps {
  title: string;
  startsAt: string;
  endsAt: string;
  teamTimeZone: string;
  contextDayKey?: string;
  assigneeEmail?: string | null;
  assigneeUserId?: string | null;
  currentUserId?: string;
  note?: string | null;
  isMine?: boolean;
  isUnassigned?: boolean;
  needsCover?: boolean;
  pendingCoverOffer?: PendingCoverOfferSummary | null;
  pendingSwapState?: 'optimistic' | 'pending' | null;
  now?: Date;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function ShiftCard({
  title,
  startsAt,
  endsAt,
  teamTimeZone,
  contextDayKey,
  assigneeEmail,
  assigneeUserId,
  currentUserId,
  note,
  isMine = false,
  isUnassigned = false,
  needsCover = false,
  pendingCoverOffer = null,
  pendingSwapState = null,
  now,
  onPress,
  style,
  testID,
}: ShiftCardProps): React.ReactElement {
  const { theme } = useTheme();

  const effectiveAssigneeId =
    assigneeUserId !== undefined ? assigneeUserId : isUnassigned ? null : isMine ? (currentUserId ?? '__mine__') : '__other__';
  const effectiveCurrentUserId = currentUserId ?? (isMine ? '__mine__' : undefined);

  const { roleBadge, coverBadge } = resolveShiftBadges({
    assigneeUserId: effectiveAssigneeId,
    currentUserId: effectiveCurrentUserId,
    startsAt,
    needsCover,
    pendingCoverOffer,
    now,
  });

  const accentColor = isMine
    ? theme.colors.shiftMineAccent
    : isUnassigned
      ? theme.colors.shiftUnassignedAccent
      : theme.colors.shiftAssignedAccent;

  const trimmedNote = note?.trim() ? note.trim() : null;

  return (
    <Pressable
      testID={testID}
      accessibilityRole={onPress ? 'button' : undefined}
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: theme.colors.cardSurface,
          borderRadius: theme.components.cardRadius,
          borderColor: isUnassigned ? theme.colors.outline : theme.colors.outlineVariant,
          borderStyle: isUnassigned ? 'dashed' : 'solid',
          opacity: onPress && pressed ? 0.9 : 1,
        },
        style,
      ]}
    >
      <View
        importantForAccessibility="no"
        style={[styles.accentRail, { backgroundColor: accentColor }]}
      />

      <View style={styles.content}>
        <View style={styles.topRow}>
          <View style={styles.timeFlex}>
            <TimeRange
              startsAt={startsAt}
              endsAt={endsAt}
              teamTimeZone={teamTimeZone}
              contextDayKey={contextDayKey}
            />
          </View>
          {roleBadge || coverBadge || pendingSwapState ? (
            <View style={styles.badgeStack}>
              {roleBadge ? <StatusBadge status={roleBadge} /> : null}
              {coverBadge ? (
                <StatusBadge testID="shift-card-cover-badge" status={coverBadge} />
              ) : null}
              {pendingSwapState === 'optimistic' ? (
                <StatusBadge
                  testID="shift-card-swap-badge"
                  status="swap-pending"
                  label="Swap requested"
                />
              ) : pendingSwapState === 'pending' ? (
                <StatusBadge testID="shift-card-swap-badge" status="swap-pending" />
              ) : null}
            </View>
          ) : null}
        </View>

        <Text
          numberOfLines={2}
          style={{
            fontFamily: theme.typography.titleMedium.fontFamily,
            fontSize: theme.typography.titleMedium.fontSize,
            lineHeight: theme.typography.titleMedium.lineHeight,
            letterSpacing: theme.typography.titleMedium.letterSpacing,
            color: theme.colors.onSurface,
          }}
        >
          {title}
        </Text>

        <View style={styles.assigneeRow}>
          {assigneeEmail ? (
            <>
              <Avatar name={assigneeEmail} size={24} />
              <Text
                numberOfLines={1}
                style={{
                  flex: 1,
                  fontFamily: theme.typography.bodyMedium.fontFamily,
                  fontSize: theme.typography.bodyMedium.fontSize,
                  lineHeight: theme.typography.bodyMedium.lineHeight,
                  color: theme.colors.onSurface,
                }}
              >
                {assigneeEmail}
              </Text>
            </>
          ) : (
            <>
              <Icon
                name="person_add"
                size={18}
                color={theme.colors.onSurfaceVariant}
              />
              <Text
                style={{
                  fontFamily: theme.typography.bodyMedium.fontFamily,
                  fontSize: theme.typography.bodyMedium.fontSize,
                  lineHeight: theme.typography.bodyMedium.lineHeight,
                  color: theme.colors.onSurfaceVariant,
                }}
              >
                Unassigned
              </Text>
            </>
          )}
        </View>

        {trimmedNote ? (
          <View style={styles.noteRow}>
            <Icon
              name="sticky_note_2"
              size={16}
              color={theme.colors.onSurfaceVariant}
            />
            <Text
              numberOfLines={2}
              style={{
                flex: 1,
                fontFamily: theme.typography.bodySmall.fontFamily,
                fontSize: theme.typography.bodySmall.fontSize,
                lineHeight: theme.typography.bodySmall.lineHeight,
                color: theme.colors.onSurfaceVariant,
              }}
            >
              {trimmedNote}
            </Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'relative',
    overflow: 'hidden',
    borderWidth: 1,
    padding: 16,
    paddingLeft: 20,
    minHeight: 48,
  },
  accentRail: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 4,
  },
  content: {
    gap: 8,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  timeFlex: {
    flex: 1,
    minWidth: 0,
  },
  badgeStack: {
    alignItems: 'flex-end',
    gap: 4,
    flexShrink: 0,
  },
  assigneeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  noteRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
});
