/**
 * ROTA — Teams & Profile Query Helpers (Phase 13)
 * Provides types, IANA time zone detection, and TanStack query hooks for GET /api/v1/me.
 * Adheres to docs/API-CONTRACT.md §9.
 */

import { useQuery } from '@tanstack/react-query';
import { apiClient } from './apiClient';
import { queryClient } from './queryClient';
import { useAuthStore } from './authStore';
export {
  CURATED_TIME_ZONES,
  formatFallbackTimeZoneLabel,
  getDefaultTimeZone,
  getTimeZoneOptions,
} from './timeZones';
export type { TimeZoneEntry, TimeZoneSelectOption } from './timeZones';

export const ME_QUERY_KEY = ['me'] as const;

export interface TeamDetails {
  id: string;
  name: string;
  timeZone: string;
  status: string;
  createdAt: string;
}

export interface TeamMembership {
  id: string;
  teamId: string;
  role: 'OWNER' | 'MANAGER' | 'STAFF';
  createdAt: string;
  team: TeamDetails;
}

export interface MeData {
  user: {
    id: string;
    email: string;
    emailVerifiedAt: string | null;
    createdAt: string;
  };
  memberships: TeamMembership[];
}

export interface CreateTeamResponse {
  id: string;
  name: string;
  timeZone: string;
  status: string;
  role: 'OWNER';
  createdAt: string;
}

/**
 * Hook to fetch current user profile and team memberships from GET /api/v1/me.
 */
export function useMeQuery() {
  const status = useAuthStore((s) => s.status);
  return useQuery<MeData>(
    {
      queryKey: ME_QUERY_KEY,
      queryFn: () => apiClient.get<MeData>('/api/v1/me'),
      enabled: status === 'signedIn',
      staleTime: 1000 * 60 * 5, // 5 minutes
    },
    queryClient,
  );
}
