/**
 * ROTA — Team Switcher Bottom Sheet (Phase 18a)
 * Displays all memberships returned by GET /api/v1/me inside a modal BottomSheet
 * so multi-team members can switch their active team from Settings.
 */

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../../theme';
import { Button } from '../../actions/Button';
import { Icon } from '../../core/Icon';
import { Divider, ListItem } from '../../containment/ListItem';
import { Alert } from '../../feedback/Alert';
import { EmptyState } from '../../feedback/EmptyState';
import { Skeleton } from '../../feedback/Skeleton';
import { BottomSheet } from '../../overlays/BottomSheet';
import {
  STATUS,
  StatusBadge,
  type StatusBadgeStatus,
} from '../scheduling/StatusBadge';
import type { TeamMembership, TeamRole } from '../../../lib/teams';

export interface TeamSwitcherSheetProps {
  open: boolean;
  memberships: TeamMembership[];
  activeTeamId: string | null;
  loading: boolean;
  hasError: boolean;
  onRetry: () => void;
  onSelectTeam: (membership: TeamMembership) => void;
  onClose: () => void;
}

function mapRoleToBadgeStatus(role: TeamRole): StatusBadgeStatus {
  switch (role) {
    case 'OWNER':
      return 'owner';
    case 'MANAGER':
      return 'manager';
    case 'STAFF':
      return 'staff';
  }
}

function SelectedRolePill({
  status,
  testID,
}: {
  status: StatusBadgeStatus;
  testID: string;
}): React.ReactElement {
  const { theme } = useTheme();
  const meta = STATUS[status] ?? STATUS.unassigned;
  const fg = theme.colors[meta.fgKey];

  return (
    <View
      testID={testID}
      accessibilityRole="text"
      style={[
        styles.selectedRolePill,
        {
          borderRadius: theme.shape.full,
          backgroundColor: theme.colors.surfaceContainerLowest,
        },
      ]}
    >
      <Icon name={meta.icon} size={16} color={fg} />
      <Text
        style={{
          fontFamily: theme.typography.labelMedium.fontFamily,
          fontSize: theme.typography.labelMedium.fontSize,
          lineHeight: theme.typography.labelMedium.lineHeight,
          color: fg,
        }}
      >
        {meta.label}
      </Text>
    </View>
  );
}

function TeamSwitcherSkeleton(): React.ReactElement {
  const { theme } = useTheme();

  return (
    <View testID="switch-team-skeleton" style={styles.skeletonList}>
      {[0, 1].map((idx) => (
        <View
          key={idx}
          style={[
            styles.skeletonRow,
            {
              backgroundColor: theme.colors.cardSurface,
              borderColor: theme.colors.outlineVariant,
              borderRadius: theme.components.cardRadius,
              paddingHorizontal: theme.spacing.space16,
              minHeight: theme.components.listItemHeight1,
            },
          ]}
        >
          <Skeleton width="52%" height={18} />
          <Skeleton width={76} height={24} radius={12} />
        </View>
      ))}
    </View>
  );
}

export function TeamSwitcherSheet({
  open,
  memberships,
  activeTeamId,
  loading,
  hasError,
  onRetry,
  onSelectTeam,
  onClose,
}: TeamSwitcherSheetProps): React.ReactElement {
  const { theme } = useTheme();
  const hasCachedTeams = memberships.length > 0;

  return (
    <BottomSheet
      testID="switch-team-sheet"
      open={open}
      onClose={onClose}
      title="Switch team"
    >
      {!hasCachedTeams && loading ? (
        <TeamSwitcherSkeleton />
      ) : !hasCachedTeams && hasError ? (
        <EmptyState
          testID="switch-team-error-empty"
          compact
          tone="error"
          icon="error"
          title="Could not load teams"
          actions={
            <Button
              testID="switch-team-retry-button"
              variant="filled"
              size="sheet"
              fullWidth
              onPress={onRetry}
            >
              Retry
            </Button>
          }
        >
          Check your connection and try again.
        </EmptyState>
      ) : (
        <View style={styles.content}>
          {hasError ? (
            <Alert
              testID="switch-team-refresh-error"
              tone="error"
              title="Could not refresh your teams. Check your connection and try again."
            />
          ) : null}

          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.cardSurface,
                borderColor: theme.colors.outlineVariant,
                borderRadius: theme.components.cardRadius,
              },
            ]}
          >
            {memberships.map((membership, index) => {
              const isActive = membership.teamId === activeTeamId;
              const badgeStatus = mapRoleToBadgeStatus(membership.role);

              return (
                <React.Fragment key={membership.teamId}>
                  {index > 0 ? <Divider /> : null}
                  <ListItem
                    testID={`switch-team-row-${membership.teamId}`}
                    headline={membership.team.name}
                    lines={1}
                    selected={isActive}
                    accessibilityLabel={isActive ? 'Current team' : undefined}
                    onPress={() => onSelectTeam(membership)}
                    trailing={
                      <View style={styles.trailingBadgeWrap}>
                        {isActive ? (
                          <SelectedRolePill
                            testID={`switch-team-role-${membership.teamId}`}
                            status={badgeStatus}
                          />
                        ) : (
                          <StatusBadge
                            testID={`switch-team-role-${membership.teamId}`}
                            status={badgeStatus}
                          />
                        )}
                      </View>
                    }
                  />
                </React.Fragment>
              );
            })}
          </View>
        </View>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 12,
  },
  skeletonList: {
    gap: 10,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    paddingVertical: 12,
  },
  card: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  trailingBadgeWrap: {
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'center',
  },
  selectedRolePill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 24,
    paddingHorizontal: 10,
    paddingLeft: 6,
    paddingVertical: 2,
  },
});
