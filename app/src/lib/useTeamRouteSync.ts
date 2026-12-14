/**
 * ROTA — Shared Team Route Sync Hook (Phase 13 / Phase 15)
 * Ensures authenticated users without a team are redirected to /create-team
 * and keeps Zustand activeTeamId aligned with GET /api/v1/me memberships.
 */

import { activityQueryKeys } from './activityKeys';
import { useEffect } from 'react';
import { useRouter, type Href } from 'expo-router';
import { useAuthStore } from './authStore';
import {
  isPendingInviteExpired,
  usePendingInviteStore,
} from './pendingInviteStore';
import { queryClient } from './queryClient';
import {
  showRemovedFromTeamNotice,
  useRemovedNoticeStore,
} from './removedNoticeStore';
import { resolveActiveMembership, teamQueryKeys, useMeQuery } from './teams';
import { shiftQueryKeys } from './shifts';
import { swapQueryKeys } from './swaps';

export function useTeamRouteSync() {
  const router = useRouter();
  const activeTeamId = useAuthStore((s) => s.activeTeamId);
  const setActiveTeamId = useAuthStore((s) => s.setActiveTeamId);
  const setConfirmedTeam = useRemovedNoticeStore((s) => s.setConfirmedTeam);
  const pendingToken = usePendingInviteStore((s) => s.token);
  const pendingSavedAt = usePendingInviteStore((s) => s.savedAt);
  const pendingHydrated = usePendingInviteStore((s) => s.hydrated);

  const meQuery = useMeQuery();
  const meData = meQuery.data;

  useEffect(() => {
    if (
      pendingHydrated &&
      pendingToken &&
      !isPendingInviteExpired(pendingSavedAt)
    ) {
      router.replace('/invite' as Href);
      return;
    }

    if (meData?.memberships && meData.memberships.length > 0) {
      const { firstRunSkippedUserId, needsFirstRunCheck, clearFirstRunSkip } =
        useAuthStore.getState();
      if (firstRunSkippedUserId || needsFirstRunCheck) {
        clearFirstRunSkip();
      }
      return;
    }

    if (meData?.memberships && meData.memberships.length === 0) {
      const {
        needsFirstRunCheck,
        firstRunSkippedUserId,
        setNeedsFirstRunCheck,
      } = useAuthStore.getState();
      const confirmedTeam = useRemovedNoticeStore.getState().confirmedTeam;
      if (
        needsFirstRunCheck &&
        firstRunSkippedUserId !== meData.user.id &&
        !confirmedTeam
      ) {
        setNeedsFirstRunCheck(false);
        router.replace('/start' as Href);
      }
    }
  }, [pendingHydrated, pendingToken, pendingSavedAt, meData, router]);

  useEffect(() => {
    if (!meData?.memberships) {
      return;
    }

    const { team404CheckInFlight, confirmedTeam } =
      useRemovedNoticeStore.getState();
    if (team404CheckInFlight) {
      return;
    }

    if (activeTeamId) {
      const currentMatch = meData.memberships.find(
        (m) => m.teamId === activeTeamId,
      );
      if (currentMatch) {
        if (
          confirmedTeam?.userId !== meData.user.id ||
          confirmedTeam?.teamId !== currentMatch.teamId ||
          confirmedTeam?.teamName !== currentMatch.team.name
        ) {
          setConfirmedTeam({
            userId: meData.user.id,
            teamId: currentMatch.teamId,
            teamName: currentMatch.team.name,
          });
        }
        return;
      }

      if (
        confirmedTeam &&
        confirmedTeam.userId === meData.user.id &&
        confirmedTeam.teamId === activeTeamId
      ) {
        const removedTeamId = confirmedTeam.teamId;
        const removedTeamName = confirmedTeam.teamName;
        setConfirmedTeam(null);
        queryClient.removeQueries({
          queryKey: teamQueryKeys.members(removedTeamId),
        });
        queryClient.removeQueries({
          queryKey: teamQueryKeys.invites(removedTeamId),
        });
        queryClient.removeQueries({
          queryKey: shiftQueryKeys.teamAll(removedTeamId),
        });
        queryClient.removeQueries({
          queryKey: swapQueryKeys.teamAll(removedTeamId),
        });
        queryClient.removeQueries({ queryKey: activityQueryKeys.teamAll(removedTeamId) });
        const nextMembership = resolveActiveMembership(meData, null);
        setActiveTeamId(nextMembership?.teamId ?? null);
        showRemovedFromTeamNotice({
          removedTeamName,
          nextTeamName: nextMembership?.team.name ?? null,
        });
        return;
      }
    }

    if (meData.memberships.length > 0) {
      const active = resolveActiveMembership(meData, activeTeamId);
      if (active && active.teamId !== activeTeamId) {
        setActiveTeamId(active.teamId);
      }
    }
  }, [meData, activeTeamId, setActiveTeamId, setConfirmedTeam]);

  const activeMembership = resolveActiveMembership(meData, activeTeamId);
  const hasNoTeams = Boolean(meData?.memberships && meData.memberships.length === 0);

  return {
    ...meQuery,
    meData,
    activeMembership,
    hasNoTeams,
  };
}
