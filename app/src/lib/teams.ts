/**
 * ROTA — Teams & Profile Query Helpers (Phase 13)
 * Provides types, IANA time zone detection, and TanStack query hooks for GET /api/v1/me.
 * Adheres to docs/API-CONTRACT.md §9.
 */

import { useQuery } from '@tanstack/react-query';
import { apiClient } from './apiClient';
import { queryClient } from './queryClient';
import { useAuthStore } from './authStore';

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

const FALLBACK_TIME_ZONES: string[] = [
  'UTC',
  'Africa/Lagos',
  'Africa/Johannesburg',
  'Africa/Nairobi',
  'Africa/Cairo',
  'Africa/Accra',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Madrid',
  'Europe/Rome',
  'Europe/Dublin',
  'Asia/Dubai',
  'Asia/Tokyo',
  'Asia/Singapore',
  'Asia/Hong_Kong',
  'Asia/Kolkata',
  'Australia/Sydney',
  'Australia/Melbourne',
  'Pacific/Auckland',
];

/**
 * Returns supported IANA time zones from Intl.supportedValuesOf('timeZone')
 * with a fallback list of common zones if the function is not supported.
 */
export function getSupportedTimeZones(): string[] {
  try {
    if (typeof Intl !== 'undefined' && typeof (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf === 'function') {
      const zones = (Intl as unknown as { supportedValuesOf: (key: string) => string[] }).supportedValuesOf('timeZone');
      if (Array.isArray(zones) && zones.length > 0) {
        if (!zones.includes('UTC')) {
          return ['UTC', ...zones];
        }
        return zones;
      }
    }
  } catch {
    // Fall back to predefined list
  }
  return FALLBACK_TIME_ZONES;
}

/**
 * Resolves the device's current time zone from Intl.DateTimeFormat().resolvedOptions().timeZone.
 * Defaults to 'UTC' if empty or unavailable.
 */
export function getDefaultTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && typeof tz === 'string' && tz.trim().length > 0) {
      return tz;
    }
  } catch {
    // Fall back to UTC
  }
  return 'UTC';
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
