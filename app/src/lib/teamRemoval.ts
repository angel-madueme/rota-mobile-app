/**
 * ROTA - Shared Team Removal Verification on 404 (Phase 20, Decision 0045)
 * Refetches /api/v1/me to distinguish a deleted shift (404 on resource only)
 * from membership removal (404 because the team is no longer accessible).
 */

import { activityQueryKeys } from './activityKeys';
import { queryClient } from './queryClient';
import {
  fetchMe,
  ME_QUERY_KEY,
  resolveActiveMembership,
  teamQueryKeys,
  type MeData,
} from './teams';
import { shiftQueryKeys } from './shifts';
import { swapQueryKeys } from './swaps';
import {
  showRemovedFromTeamNotice,
  useRemovedNoticeStore,
} from './removedNoticeStore';

export type Team404CheckResult =
  | { removed: false }
  | { removed: true; nextTeamId: string | null };

/**
 * Checks fresh /me after any team-scoped 404. If the user is no longer a member of `teamId`,
 * purges that team's cached queries, updates activeTeamId, and triggers the removal dialog.
 */
export async function handleTeam404RemovalCheck(
  teamId: string,
  fallbackTeamName: string | undefined,
  setActiveTeamId: (teamId: string | null) => void,
): Promise<Team404CheckResult> {
  const cachedMe = queryClient.getQueryData<MeData>(ME_QUERY_KEY);
  const cachedTeamName =
    cachedMe?.memberships.find((m) => m.teamId === teamId)?.team.name ??
    fallbackTeamName ??
    'this team';

  useRemovedNoticeStore.getState().setTeam404CheckInFlight(true);
  try {
    const freshMe = await queryClient.fetchQuery({
      queryKey: ME_QUERY_KEY,
      queryFn: fetchMe,
      staleTime: 0,
    });
    const stillInTeam = freshMe.memberships.some((m) => m.teamId === teamId);
    if (stillInTeam) {
      return { removed: false };
    }

    useRemovedNoticeStore.getState().clearConfirmedTeamIfId(teamId);
    queryClient.removeQueries({ queryKey: teamQueryKeys.members(teamId) });
    queryClient.removeQueries({ queryKey: teamQueryKeys.invites(teamId) });
    queryClient.removeQueries({ queryKey: shiftQueryKeys.teamAll(teamId) });
    queryClient.removeQueries({ queryKey: swapQueryKeys.teamAll(teamId) });
    queryClient.removeQueries({ queryKey: activityQueryKeys.teamAll(teamId) });

    setActiveTeamId(null);
    const nextMembership = resolveActiveMembership(freshMe, null);
    if (nextMembership) {
      setActiveTeamId(nextMembership.teamId);
    }

    showRemovedFromTeamNotice({
      removedTeamName: cachedTeamName,
      nextTeamName: nextMembership?.team.name ?? null,
    });

    return {
      removed: true,
      nextTeamId: nextMembership?.teamId ?? null,
    };
  } finally {
    useRemovedNoticeStore.getState().setTeam404CheckInFlight(false);
  }
}
