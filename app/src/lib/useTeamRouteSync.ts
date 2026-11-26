/**
 * ROTA — Shared Team Route Sync Hook (Phase 13 / Phase 15)
 * Ensures authenticated users without a team are redirected to /create-team
 * and keeps Zustand activeTeamId aligned with GET /api/v1/me memberships.
 */

import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { useAuthStore } from './authStore';
import { resolveActiveMembership, useMeQuery } from './teams';

export function useTeamRouteSync() {
  const router = useRouter();
  const activeTeamId = useAuthStore((s) => s.activeTeamId);
  const setActiveTeamId = useAuthStore((s) => s.setActiveTeamId);

  const meQuery = useMeQuery();
  const meData = meQuery.data;

  useEffect(() => {
    if (meData?.memberships && meData.memberships.length === 0) {
      router.replace('/create-team');
    }
  }, [meData, router]);

  useEffect(() => {
    if (meData?.memberships && meData.memberships.length > 0) {
      const active = resolveActiveMembership(meData, activeTeamId);
      if (active && active.teamId !== activeTeamId) {
        setActiveTeamId(active.teamId);
      }
    }
  }, [meData, activeTeamId, setActiveTeamId]);

  const activeMembership = resolveActiveMembership(meData, activeTeamId);
  const hasNoTeams = Boolean(meData?.memberships && meData.memberships.length === 0);

  return {
    ...meQuery,
    meData,
    activeMembership,
    hasNoTeams,
  };
}
