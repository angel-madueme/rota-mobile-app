/**
 * ROTA — Team Tab Screen (Phase 15 & Phase 17b)
 * Displays the active team header and sorted team roster ("Members") for every role.
 * Owner also gets "Invite member" (InviteSheet), "Manage member" (ManageMemberSheet + Remove Dialog),
 * "Pending invites", and "Cancel invite" (Dialog).
 */

import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import * as ExpoRouter from 'expo-router';
import { useRouter, type Href } from 'expo-router';
import { useTheme } from '../../theme';
import { Screen } from '../../components/layout/Screen';
import { TopAppBar } from '../../components/navigation/TopAppBar';
import { Button } from '../../components/actions/Button';
import { Alert } from '../../components/feedback/Alert';
import { EmptyState } from '../../components/feedback/EmptyState';
import { Skeleton } from '../../components/feedback/Skeleton';
import { Snackbar } from '../../components/feedback/Snackbar';
import { Divider, ListItem } from '../../components/containment/ListItem';
import { Dialog } from '../../components/overlays/Dialog';
import { InviteSheet } from '../../components/rota/people/InviteSheet';
import { ManageMemberSheet } from '../../components/rota/people/ManageMemberSheet';
import {
  RemovedFromTeamDialog,
  RemovedNoticeHostContext,
} from '../../components/rota/people/RemovedFromTeamDialog';
import {
  StatusBadge,
  type StatusBadgeStatus,
} from '../../components/rota/scheduling/StatusBadge';
import { Splash } from '../../components/brand/Splash';
import { ApiError } from '../../lib/apiClient';
import { useAuthStore } from '../../lib/authStore';
import { useTeamRouteSync } from '../../lib/useTeamRouteSync';
import { mapInviteError } from '../../lib/inviteErrors';
import { mapMemberManageError } from '../../lib/memberErrors';
import {
  showRemovedFromTeamNotice,
  useRemovedNoticeStore,
} from '../../lib/removedNoticeStore';
import { clearToast, useToastStore } from '../../lib/toastStore';
import { queryClient } from '../../lib/queryClient';
import { shiftQueryKeys } from '../../lib/shifts';
import {
  ME_QUERY_KEY,
  fetchMe,
  formatInviteExpiryDate,
  resolveActiveMembership,
  sortTeamMembers,
  teamQueryKeys,
  useCreateInviteMutation,
  useRemoveMemberMutation,
  useRevokeInviteMutation,
  useTeamInvitesQuery,
  useTeamMembersQuery,
  useUpdateMemberRoleMutation,
  type MeData,
  type PendingInvite,
  type TeamMember,
  type TeamMembership,
  type TeamRole,
} from '../../lib/teams';

const noopFocusEffect: typeof ExpoRouter.useFocusEffect = () => {};
const useTeamFocusEffect =
  typeof ExpoRouter.useFocusEffect === 'function'
    ? ExpoRouter.useFocusEffect
    : noopFocusEffect;

function roleToBadgeStatus(role: TeamRole): StatusBadgeStatus {
  if (role === 'OWNER') return 'owner';
  if (role === 'MANAGER') return 'manager';
  return 'staff';
}

interface TeamScreenContentProps {
  meData: MeData | undefined;
  meLoading: boolean;
  meError: boolean;
  refetchMe: ReturnType<typeof useTeamRouteSync>['refetch'];
  activeMembership: TeamMembership | undefined;
  hasNoTeams: boolean;
}

export default function TeamScreen(): React.ReactElement {
  const teamSwitchEpoch = useAuthStore((s) => s.teamSwitchEpoch);
  const hasNoticeHost = useContext(RemovedNoticeHostContext);
  const {
    meData,
    isLoading: meLoading,
    isError: meError,
    refetch: refetchMe,
    activeMembership,
    hasNoTeams,
  } = useTeamRouteSync();

  const teamId = activeMembership?.teamId ?? null;
  const contentKey = teamId ? `${teamId}:${teamSwitchEpoch}` : 'initial';

  return (
    <>
      <TeamScreenContent
        key={contentKey}
        meData={meData}
        meLoading={meLoading}
        meError={meError}
        refetchMe={refetchMe}
        activeMembership={activeMembership}
        hasNoTeams={hasNoTeams}
      />
      {!hasNoticeHost ? <RemovedFromTeamDialog /> : null}
    </>
  );
}

function TeamScreenContent({
  meData,
  meLoading,
  meError,
  refetchMe,
  activeMembership,
  hasNoTeams,
}: TeamScreenContentProps): React.ReactElement {
  const router = useRouter();
  const { theme } = useTheme();
  const currentUserId = useAuthStore((s) => s.user?.id);
  const setActiveTeamId = useAuthStore((s) => s.setActiveTeamId);

  const teamId = activeMembership?.teamId ?? null;
  const isOwner = activeMembership?.role === 'OWNER';

  const membersQuery = useTeamMembersQuery(teamId);
  const invitesQuery = useTeamInvitesQuery(teamId, isOwner);
  const createInviteMutation = useCreateInviteMutation(teamId);
  const revokeInviteMutation = useRevokeInviteMutation(teamId);
  const updateMemberRoleMutation = useUpdateMemberRoleMutation(teamId);
  const removeMemberMutation = useRemoveMemberMutation(teamId);

  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [inviteSheetOpen, setInviteSheetOpen] = useState(false);
  const [manageTarget, setManageTarget] = useState<TeamMember | null>(null);
  const [removeConfirmOpen, setRemoveConfirmOpen] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [isRemovingMember, setIsRemovingMember] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<PendingInvite | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const isCancellingRef = useRef(false);
  const isRemovingMemberRef = useRef(false);
  const handledNotFoundRef = useRef<string | null>(null);
  const isCheckingTeamRemovalRef = useRef(false);
  const queuedToast = useToastStore((s) => s.message);
  const visibleSnackbarMessage = snackbarMessage ?? queuedToast;

  const sortedMembers = useMemo(
    () => sortTeamMembers(membersQuery.data ?? []),
    [membersQuery.data],
  );

  const pendingInvites = useMemo(
    () => invitesQuery.data ?? [],
    [invitesQuery.data],
  );

  const handleRefreshMeAndRoute = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
    const result = await refetchMe();
    if (result.data?.memberships && result.data.memberships.length === 0) {
      router.replace('/create-team');
    }
  }, [refetchMe, router]);

  const handleRefresh = useCallback(async () => {
    setManualRefreshing(true);
    try {
      await refetchMe();
      if (teamId) {
        await membersQuery.refetch();
        if (isOwner) {
          await invitesQuery.refetch();
        }
      }
    } finally {
      setManualRefreshing(false);
    }
  }, [refetchMe, membersQuery, invitesQuery, teamId, isOwner]);

  const handleRetry = useCallback(async () => {
    await refetchMe();
    if (teamId) {
      await membersQuery.refetch();
      if (isOwner) {
        await invitesQuery.refetch();
      }
    }
  }, [refetchMe, membersQuery, invitesQuery, teamId, isOwner]);

  const handleInviteSuccess = useCallback(
    async (sentEmail: string) => {
      setInviteSheetOpen(false);
      setSnackbarMessage(`Invite sent to ${sentEmail}.`);
      if (teamId && isOwner) {
        await invitesQuery.refetch();
      }
    },
    [teamId, isOwner, invitesQuery],
  );

  const handleConfirmCancelInvite = useCallback(async () => {
    if (!cancelTarget || isCancellingRef.current || isCancelling) {
      return;
    }

    isCancellingRef.current = true;
    setIsCancelling(true);
    setCancelError(null);

    try {
      await revokeInviteMutation.mutateAsync(cancelTarget.id);
      setCancelTarget(null);
      setSnackbarMessage('Invite cancelled.');
      await invitesQuery.refetch();
    } catch (err: unknown) {
      const outcome = mapInviteError(err, {
        hasPendingInvites: pendingInvites.length > 0,
        treatNotFoundAsSuccess: true,
      });

      if (outcome.action === 'quiet') {
        return;
      }
      if (outcome.action === 'silent_refetch_invites') {
        setCancelTarget(null);
        await invitesQuery.refetch();
        return;
      }
      if (outcome.action === 'close_and_refetch_me') {
        setCancelTarget(null);
        await handleRefreshMeAndRoute();
        return;
      }
      if (outcome.action === 'show') {
        setCancelError(outcome.message);
      }
    } finally {
      setIsCancelling(false);
      isCancellingRef.current = false;
    }
  }, [
    cancelTarget,
    isCancelling,
    revokeInviteMutation,
    invitesQuery,
    pendingInvites.length,
    handleRefreshMeAndRoute,
  ]);

  const refetchRosterOnFocusRef = useRef<() => void>(() => {});
  useEffect(() => {
    refetchRosterOnFocusRef.current = () => {
      if (teamId && membersQuery.isFetched && !membersQuery.isFetching) {
        void membersQuery.refetch();
      }
    };
  }, [teamId, membersQuery]);

  useTeamFocusEffect(
    useCallback(() => {
      refetchRosterOnFocusRef.current();
    }, []),
  );

  const membersNotFound =
    Boolean(teamId) &&
    membersQuery.isError &&
    membersQuery.error instanceof ApiError &&
    membersQuery.error.status === 404;
  const invitesNotFound =
    Boolean(teamId) &&
    isOwner &&
    invitesQuery.isError &&
    invitesQuery.error instanceof ApiError &&
    invitesQuery.error.status === 404;

  const notFoundKey = membersNotFound
    ? `members:${teamId}:${membersQuery.errorUpdatedAt}`
    : invitesNotFound
      ? `invites:${teamId}:${invitesQuery.errorUpdatedAt}`
      : null;

  useEffect(() => {
    if (!teamId || !notFoundKey) {
      return;
    }
    if (handledNotFoundRef.current === notFoundKey || isCheckingTeamRemovalRef.current) {
      return;
    }

    handledNotFoundRef.current = notFoundKey;
    isCheckingTeamRemovalRef.current = true;
    useRemovedNoticeStore.getState().setTeam404CheckInFlight(true);
    const removedTeamId = teamId;
    const cachedMe = queryClient.getQueryData<MeData>(ME_QUERY_KEY);
    const cachedTeamName =
      cachedMe?.memberships.find((m) => m.teamId === removedTeamId)?.team.name ??
      activeMembership?.team.name ??
      'this team';

    void (async () => {
      try {
        const freshMe = await queryClient.fetchQuery({
          queryKey: ME_QUERY_KEY,
          queryFn: fetchMe,
          staleTime: 0,
        });
        const stillInTeam = freshMe.memberships.some((m) => m.teamId === removedTeamId);
        if (stillInTeam) {
          return;
        }

        useRemovedNoticeStore.getState().clearConfirmedTeamIfId(removedTeamId);
        setInviteSheetOpen(false);
        setCancelTarget(null);
        setCancelError(null);
        setManageTarget(null);
        setRemoveConfirmOpen(false);
        setRemoveError(null);
        setSnackbarMessage(null);

        queryClient.removeQueries({ queryKey: teamQueryKeys.members(removedTeamId) });
        queryClient.removeQueries({ queryKey: teamQueryKeys.invites(removedTeamId) });
        queryClient.removeQueries({ queryKey: shiftQueryKeys.teamAll(removedTeamId) });
        setActiveTeamId(null);

        const nextMembership = resolveActiveMembership(freshMe, null);
        if (nextMembership) {
          setActiveTeamId(nextMembership.teamId);
          router.replace('/home/team' as Href);
        } else {
          router.replace('/create-team' as Href);
        }

        showRemovedFromTeamNotice({
          removedTeamName: cachedTeamName,
          nextTeamName: nextMembership?.team.name ?? null,
        });
      } catch {
        // Ignore /me verification failure; existing query error UI or 401 handler remains active.
      } finally {
        useRemovedNoticeStore.getState().setTeam404CheckInFlight(false);
        isCheckingTeamRemovalRef.current = false;
      }
    })();
  }, [teamId, notFoundKey, activeMembership, setActiveTeamId, router]);

  const handleOpenManageMember = useCallback((member: TeamMember) => {
    setRemoveConfirmOpen(false);
    setRemoveError(null);
    setManageTarget(member);
  }, []);

  const handleCloseManageMember = useCallback(() => {
    if (isRemovingMemberRef.current || isRemovingMember) {
      return;
    }
    setRemoveConfirmOpen(false);
    setRemoveError(null);
    setManageTarget(null);
  }, [isRemovingMember]);

  const handleRoleSaved = useCallback(async () => {
    setRemoveConfirmOpen(false);
    setRemoveError(null);
    setManageTarget(null);
    setSnackbarMessage('Role updated.');
    if (teamId) {
      await membersQuery.refetch();
    }
  }, [teamId, membersQuery]);

  const handleCloseMemberSheetWithSnackbar = useCallback(
    async (message: string) => {
      setRemoveConfirmOpen(false);
      setRemoveError(null);
      setManageTarget(null);
      setSnackbarMessage(message);
      if (teamId) {
        await membersQuery.refetch();
      }
    },
    [teamId, membersQuery],
  );

  const handleConfirmRemoveMember = useCallback(async () => {
    const target = manageTarget;
    if (!target || isRemovingMemberRef.current || isRemovingMember) {
      return;
    }

    isRemovingMemberRef.current = true;
    setIsRemovingMember(true);
    setRemoveError(null);

    try {
      await removeMemberMutation.mutateAsync(target.userId);
      setRemoveConfirmOpen(false);
      setRemoveError(null);
      setManageTarget(null);
      setSnackbarMessage(`${target.user.email} removed.`);
      if (teamId) {
        await membersQuery.refetch();
        if (isOwner) {
          await invitesQuery.refetch();
        }
      }
    } catch (err: unknown) {
      const outcome = mapMemberManageError(err, 'remove');
      if (outcome.action === 'quiet') {
        return;
      }
      if (outcome.action === 'close_refresh_snackbar') {
        await handleCloseMemberSheetWithSnackbar(outcome.message);
        return;
      }
      setRemoveError(outcome.message);
    } finally {
      setIsRemovingMember(false);
      isRemovingMemberRef.current = false;
    }
  }, [
    manageTarget,
    isRemovingMember,
    removeMemberMutation,
    teamId,
    membersQuery,
    isOwner,
    invitesQuery,
    handleCloseMemberSheetWithSnackbar,
  ]);

  if (hasNoTeams) {
    return <Splash isWaking={false} testID="team-loading-splash" />;
  }

  const teamName = activeMembership?.team.name ?? 'Team';
  const showInitialLoading =
    (meLoading && !meData) ||
    (Boolean(teamId) && membersQuery.isLoading && !membersQuery.data);
  const showError =
    (meError && !meData) ||
    (Boolean(teamId) && membersQuery.isError && !membersQuery.data);

  return (
    <View style={styles.root}>
      <Screen
        testID="team-screen"
        includeBottomInset={false}
        topAppBar={<TopAppBar testID="team-top-bar" title={teamName} />}
        scrollable
        scrollViewProps={{
          refreshControl: (
            <RefreshControl
              refreshing={manualRefreshing}
              onRefresh={handleRefresh}
              colors={[theme.colors.primary]}
              tintColor={theme.colors.primary}
            />
          ),
        }}
        contentContainerStyle={[
          styles.container,
          {
            paddingHorizontal: theme.spacing.screenPadding,
            paddingTop: theme.spacing.space16,
            paddingBottom: theme.spacing.space32,
          },
        ]}
      >
        {showInitialLoading ? (
          <View testID="team-loading-skeleton" style={styles.skeletonGroup}>
            <Skeleton height={20} width={110} radius={6} />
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
              <View style={styles.skeletonRow}>
                <Skeleton height={20} width="65%" />
                <Skeleton height={24} width={72} radius={12} />
              </View>
              <Divider />
              <View style={styles.skeletonRow}>
                <Skeleton height={20} width="55%" />
                <Skeleton height={24} width={80} radius={12} />
              </View>
            </View>
          </View>
        ) : showError ? (
          <EmptyState
            testID="team-error-state"
            tone="error"
            icon="alert-circle"
            title="Could not load team"
            actions={
              <Button
                testID="team-retry-button"
                variant="filled"
                onPress={handleRetry}
              >
                Retry
              </Button>
            }
          >
            Unable to connect to server. Please check your internet connection.
          </EmptyState>
        ) : (
          <View style={styles.body}>
            {isOwner ? (
              <Button
                testID="team-invite-member-button"
                variant="filled"
                size="large"
                fullWidth
                leadingIcon="person_add"
                onPress={() => setInviteSheetOpen(true)}
              >
                Invite member
              </Button>
            ) : null}

            {/* Roster section */}
            <View style={styles.section}>
              <Text
                accessibilityRole="header"
                style={[
                  styles.sectionTitle,
                  {
                    fontFamily: theme.typography.titleMedium.fontFamily,
                    fontSize: theme.typography.titleMedium.fontSize,
                    lineHeight: theme.typography.titleMedium.lineHeight,
                    color: theme.colors.onBackground,
                  },
                ]}
              >
                Members
              </Text>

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
                {sortedMembers.length === 0 ? (
                  <EmptyState compact icon="users" title="No members yet">
                    Team members appear here once they join.
                  </EmptyState>
                ) : (
                  sortedMembers.map((member, index) => {
                    const isSelf = Boolean(currentUserId && member.userId === currentUserId);
                    const canManageMember = isOwner && !isSelf && member.role !== 'OWNER';
                    return (
                      <React.Fragment key={member.id}>
                        {index > 0 ? <Divider /> : null}
                        <ListItem
                          testID={`member-row-${member.userId}`}
                          headline={member.user.email}
                          lines={1}
                          onPress={
                            canManageMember
                              ? () => handleOpenManageMember(member)
                              : undefined
                          }
                          accessibilityLabel={
                            canManageMember ? `Manage member ${member.user.email}` : undefined
                          }
                          trailingIcon={canManageMember ? 'chevron-right' : undefined}
                          trailing={
                            <View style={styles.badges}>
                              {isSelf ? (
                                <StatusBadge
                                  testID={`member-you-tag-${member.userId}`}
                                  status="mine"
                                  label="You"
                                />
                              ) : null}
                              <StatusBadge
                                testID={`member-role-badge-${member.userId}`}
                                status={roleToBadgeStatus(member.role)}
                              />
                            </View>
                          }
                        />
                      </React.Fragment>
                    );
                  })
                )}
              </View>
            </View>

            {/* Owner-only Pending invites section */}
            {isOwner ? (
              <View testID="pending-invites-section" style={styles.section}>
                <Text
                  accessibilityRole="header"
                  style={[
                    styles.sectionTitle,
                    {
                      fontFamily: theme.typography.titleMedium.fontFamily,
                      fontSize: theme.typography.titleMedium.fontSize,
                      lineHeight: theme.typography.titleMedium.lineHeight,
                      color: theme.colors.onBackground,
                    },
                  ]}
                >
                  Pending invites
                </Text>

                {invitesQuery.isLoading && !invitesQuery.data ? (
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
                    <View style={styles.skeletonRow}>
                      <Skeleton height={20} width="70%" />
                      <Skeleton height={24} width={68} radius={12} />
                    </View>
                  </View>
                ) : invitesQuery.isError && !invitesQuery.data ? (
                  <EmptyState
                    compact
                    tone="error"
                    icon="alert-circle"
                    title="Could not load pending invites"
                    actions={
                      <Button
                        testID="pending-invites-retry-button"
                        variant="outlined"
                        onPress={() => invitesQuery.refetch()}
                      >
                        Retry
                      </Button>
                    }
                  >
                    Check your connection and try again.
                  </EmptyState>
                ) : pendingInvites.length === 0 ? (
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
                    <EmptyState
                      compact
                      testID="pending-invites-empty"
                      icon="mail"
                      title="No pending invites."
                    >
                      Invite team members so they can join your team.
                    </EmptyState>
                  </View>
                ) : (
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
                    {pendingInvites.map((invite, index) => (
                      <React.Fragment key={invite.id}>
                        {index > 0 ? <Divider /> : null}
                        <View testID={`pending-invite-row-${invite.id}`} style={styles.inviteRow}>
                          <ListItem
                            headline={invite.email}
                            supporting={`Expires ${formatInviteExpiryDate(invite.expiresAt)}`}
                            lines={2}
                            trailing={
                              <StatusBadge
                                status={invite.role === 'MANAGER' ? 'manager' : 'staff'}
                              />
                            }
                          />
                          <View style={styles.inviteActions}>
                            <Button
                              testID={`cancel-invite-${invite.id}`}
                              variant="text"
                              size="medium"
                              destructive
                              onPress={() => {
                                setCancelError(null);
                                setCancelTarget(invite);
                              }}
                            >
                              Cancel invite
                            </Button>
                          </View>
                        </View>
                      </React.Fragment>
                    ))}
                  </View>
                )}
              </View>
            ) : null}
          </View>
        )}
      </Screen>

      {visibleSnackbarMessage ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.snackbarWrap,
            {
              paddingHorizontal: theme.spacing.screenPadding,
              bottom: theme.spacing.space16,
            },
          ]}
        >
          <Snackbar
            testID="team-snackbar"
            open={Boolean(visibleSnackbarMessage)}
            message={visibleSnackbarMessage}
            onClose={() => {
              setSnackbarMessage(null);
              clearToast();
            }}
          />
        </View>
      ) : null}

      <InviteSheet
        open={inviteSheetOpen}
        hasPendingInvites={pendingInvites.length > 0}
        onClose={() => setInviteSheetOpen(false)}
        onSubmitInvite={(input) => createInviteMutation.mutateAsync(input)}
        onSuccess={handleInviteSuccess}
        onRefetchMe={handleRefreshMeAndRoute}
      />

      <ManageMemberSheet
        open={Boolean(manageTarget)}
        member={manageTarget}
        removing={isRemovingMember}
        onClose={handleCloseManageMember}
        onSubmitRoleChange={(userId, role) =>
          updateMemberRoleMutation.mutateAsync({ userId, role })
        }
        onRoleSaved={handleRoleSaved}
        onCloseWithSnackbar={handleCloseMemberSheetWithSnackbar}
        onRequestRemove={() => {
          setRemoveError(null);
          setRemoveConfirmOpen(true);
        }}
      />

      <Dialog
        testID="remove-member-dialog"
        open={Boolean(manageTarget) && removeConfirmOpen}
        onClose={() => {
          if (isRemovingMemberRef.current || isRemovingMember) return;
          setRemoveConfirmOpen(false);
          setRemoveError(null);
        }}
        title={`Remove ${manageTarget?.user.email ?? 'member'}?`}
        dismissLabel="Keep member"
        onDismiss={() => {
          if (isRemovingMemberRef.current || isRemovingMember) return;
          setRemoveConfirmOpen(false);
          setRemoveError(null);
        }}
        confirmLabel="Remove"
        destructive
        confirmLoading={isRemovingMember}
        onConfirm={handleConfirmRemoveMember}
      >
        <View style={styles.dialogBody}>
          {removeError ? (
            <Alert
              testID="remove-member-error"
              tone="error"
              title={removeError}
            />
          ) : null}
          <Text
            style={{
              fontFamily: theme.typography.bodyMedium.fontFamily,
              fontSize: theme.typography.bodyMedium.fontSize,
              lineHeight: theme.typography.bodyMedium.lineHeight,
              color: theme.colors.onSurfaceVariant,
            }}
          >
            {`This member will lose access to ${teamName}. They can be invited again.`}
          </Text>
        </View>
      </Dialog>

      <Dialog
        testID="cancel-invite-dialog"
        open={Boolean(cancelTarget)}
        onClose={() => {
          if (isCancelling) return;
          setCancelTarget(null);
          setCancelError(null);
        }}
        title="Cancel invite?"
        dismissLabel="Keep invite"
        onDismiss={() => {
          setCancelTarget(null);
          setCancelError(null);
        }}
        confirmLabel="Cancel invite"
        destructive
        confirmLoading={isCancelling}
        onConfirm={handleConfirmCancelInvite}
      >
        <View style={styles.dialogBody}>
          {cancelError ? (
            <Alert
              testID="cancel-invite-error"
              tone="error"
              title={cancelError}
            />
          ) : null}
          <Text
            style={{
              fontFamily: theme.typography.bodyMedium.fontFamily,
              fontSize: theme.typography.bodyMedium.fontSize,
              lineHeight: theme.typography.bodyMedium.lineHeight,
              color: theme.colors.onSurfaceVariant,
            }}
          >
            {`${cancelTarget?.email ?? ''} will no longer be able to join with this invite.`}
          </Text>
        </View>
      </Dialog>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  container: {
    flexGrow: 1,
  },
  body: {
    gap: 24,
  },
  skeletonGroup: {
    gap: 12,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    gap: 12,
  },
  section: {
    gap: 12,
  },
  sectionTitle: {
    includeFontPadding: false,
  },
  card: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
  },
  inviteRow: {
    paddingBottom: 4,
  },
  inviteActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  dialogBody: {
    gap: 12,
  },
  snackbarWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
});
