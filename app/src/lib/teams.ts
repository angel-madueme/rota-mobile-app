/**
 * ROTA — Teams, Roster & Invites Query Layer (Phase 13 & Phase 15)
 * Provides types, role sorting, query key factory, and TanStack Query hooks
 * for GET /api/v1/me, GET /teams/:teamId/members, and /teams/:teamId/invites.
 * Adheres to docs/API-CONTRACT.md §9 and Decision 0037/0038.
 */

import { useMutation, useQuery } from '@tanstack/react-query';
import { apiClient } from './apiClient';
import { queryClient } from './queryClient';
import { useAuthStore } from './authStore';
import type { InvitePreview } from './pendingInviteStore';
export {
  CURATED_TIME_ZONES,
  formatFallbackTimeZoneLabel,
  getDefaultTimeZone,
  getTimeZoneOptions,
} from './timeZones';
export type { TimeZoneEntry, TimeZoneSelectOption } from './timeZones';

export const ME_QUERY_KEY = ['me'] as const;

export const teamQueryKeys = {
  me: ME_QUERY_KEY,
  members: (teamId: string) => ['teams', teamId, 'members'] as const,
  invites: (teamId: string) => ['teams', teamId, 'invites'] as const,
  userPendingInvites: (userId: string | null | undefined) =>
    ['invites', 'pending', userId ?? 'anon'] as const,
};

export type TeamRole = 'OWNER' | 'MANAGER' | 'STAFF';
export type InviteRole = 'MANAGER' | 'STAFF';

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
  role: TeamRole;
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

export interface TeamMember {
  id: string;
  userId: string;
  role: TeamRole;
  createdAt: string;
  user: {
    id: string;
    email: string;
  };
}

export interface PendingInvite {
  id: string;
  teamId: string;
  email: string;
  role: InviteRole;
  expiresAt: string;
  createdAt: string;
}

export interface UserPendingInvite {
  id: string;
  teamName: string;
  role: InviteRole;
}

export interface CreateInviteInput {
  email: string;
  role: InviteRole;
}

export interface RevokeInviteResponse {
  id: string;
  revoked: true;
}

export interface UpdateMemberRoleInput {
  userId: string;
  role: InviteRole;
}

export interface UpdateMemberRoleResponse {
  membership: {
    id: string;
    teamId: string;
    userId: string;
    role: InviteRole;
    createdAt: string;
  };
}

export interface RemoveMemberResponse {
  id: string;
  userId: string;
  removed: true;
}

export interface AcceptInviteResponse {
  membership: {
    id: string;
    teamId: string;
    userId: string;
    role: TeamRole;
    createdAt: string;
  };
  team: {
    id: string;
    name: string;
  };
}

/**
 * Fetches the current user profile and team memberships from GET /api/v1/me.
 */
export function fetchMe(): Promise<MeData> {
  return apiClient.get<MeData>('/api/v1/me');
}

/**
 * Validates and previews a pending invite token without authentication or consuming it.
 */
export function previewInvite(token: string): Promise<InvitePreview> {
  return apiClient.post<InvitePreview>(
    '/api/v1/invites/preview',
    { token },
    { skipAuth: true },
  );
}

/**
 * Accepts a pending invite by token for the signed-in user.
 */
export function acceptInvite(token: string): Promise<AcceptInviteResponse> {
  return apiClient.post<AcceptInviteResponse>('/api/v1/invites/accept', { token });
}

/**
 * Fetches active pending invites addressed to the signed-in verified user's email.
 */
export function fetchUserPendingInvites(): Promise<UserPendingInvite[]> {
  return apiClient.get<UserPendingInvite[]>('/api/v1/invites/pending');
}

/**
 * Accepts a pending invite by inviteId for the signed-in verified user.
 */
export function acceptInviteById(inviteId: string): Promise<AcceptInviteResponse> {
  return apiClient.post<AcceptInviteResponse>(
    `/api/v1/invites/${encodeURIComponent(inviteId)}/accept`,
    {},
  );
}

const ROLE_SORT_ORDER: Record<TeamRole, number> = {
  OWNER: 0,
  MANAGER: 1,
  STAFF: 2,
};

/**
 * Sorts team members by role hierarchy (Owner, Manager, Staff) and then by createdAt ascending.
 */
export function sortTeamMembers(members: readonly TeamMember[]): TeamMember[] {
  return [...members].sort((a, b) => {
    const roleDiff = ROLE_SORT_ORDER[a.role] - ROLE_SORT_ORDER[b.role];
    if (roleDiff !== 0) {
      return roleDiff;
    }
    const aTime = Date.parse(a.createdAt);
    const bTime = Date.parse(b.createdAt);
    if (!Number.isNaN(aTime) && !Number.isNaN(bTime) && aTime !== bTime) {
      return aTime - bTime;
    }
    return a.createdAt.localeCompare(b.createdAt);
  });
}

/**
 * Resolves the active team membership from /me data and persisted activeTeamId.
 */
export function resolveActiveMembership(
  meData: MeData | undefined,
  activeTeamId: string | null,
): TeamMembership | undefined {
  if (!meData?.memberships || meData.memberships.length === 0) {
    return undefined;
  }
  return meData.memberships.find((m) => m.teamId === activeTeamId) ?? meData.memberships[0];
}

/**
 * Formats an ISO expiration timestamp into a compact readable date string.
 */
export function formatInviteExpiryDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  try {
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(parsed);
  } catch {
    return isoDate.slice(0, 10);
  }
}

/**
 * Hook to fetch current user profile and team memberships from GET /api/v1/me.
 */
export function useMeQuery() {
  const status = useAuthStore((s) => s.status);
  return useQuery<MeData>(
    {
      queryKey: ME_QUERY_KEY,
      queryFn: fetchMe,
      enabled: status === 'signedIn',
      staleTime: 1000 * 60 * 5,
    },
    queryClient,
  );
}

/**
 * Hook to fetch pending invites addressed to the signed-in user's verified email.
 */
export function useUserPendingInvitesQuery(enabled: boolean = true) {
  const status = useAuthStore((s) => s.status);
  const userId = useAuthStore((s) => s.user?.id);
  return useQuery<UserPendingInvite[]>(
    {
      queryKey: teamQueryKeys.userPendingInvites(userId),
      queryFn: fetchUserPendingInvites,
      enabled: status === 'signedIn' && enabled,
      staleTime: 1000 * 30,
      retry: false,
    },
    queryClient,
  );
}

/**
 * Hook to fetch the team roster from GET /api/v1/teams/:teamId/members.
 */
export function useTeamMembersQuery(teamId: string | null | undefined) {
  const status = useAuthStore((s) => s.status);
  return useQuery<TeamMember[]>(
    {
      queryKey: teamQueryKeys.members(teamId ?? ''),
      queryFn: () => apiClient.get<TeamMember[]>(`/api/v1/teams/${teamId}/members`),
      enabled: status === 'signedIn' && Boolean(teamId),
      staleTime: 1000 * 60 * 5,
    },
    queryClient,
  );
}

/**
 * Hook to fetch pending invites from GET /api/v1/teams/:teamId/invites (OWNER only).
 * Never fires for non-Owner roles (`enabledByRole` must be true).
 */
export function useTeamInvitesQuery(
  teamId: string | null | undefined,
  enabledByRole: boolean,
) {
  const status = useAuthStore((s) => s.status);
  return useQuery<PendingInvite[]>(
    {
      queryKey: teamQueryKeys.invites(teamId ?? ''),
      queryFn: () => apiClient.get<PendingInvite[]>(`/api/v1/teams/${teamId}/invites`),
      enabled: status === 'signedIn' && Boolean(teamId) && enabledByRole,
      staleTime: 1000 * 60,
    },
    queryClient,
  );
}

/**
 * Mutation to create or refresh an invite via POST /api/v1/teams/:teamId/invites.
 */
export function useCreateInviteMutation(teamId: string | null | undefined) {
  return useMutation<PendingInvite, unknown, CreateInviteInput>(
    {
      mutationFn: async (input) => {
        if (!teamId) {
          throw new Error('Active team is required to send an invite');
        }
        return apiClient.post<PendingInvite>(`/api/v1/teams/${teamId}/invites`, input);
      },
      onSuccess: async () => {
        if (teamId) {
          await queryClient.invalidateQueries({
            queryKey: teamQueryKeys.invites(teamId),
          });
        }
      },
    },
    queryClient,
  );
}

/**
 * Mutation to revoke a pending invite via DELETE /api/v1/teams/:teamId/invites/:inviteId.
 */
export function useRevokeInviteMutation(teamId: string | null | undefined) {
  return useMutation<RevokeInviteResponse, unknown, string>(
    {
      mutationFn: async (inviteId) => {
        if (!teamId) {
          throw new Error('Active team is required to cancel an invite');
        }
        return apiClient.delete<RevokeInviteResponse>(
          `/api/v1/teams/${teamId}/invites/${inviteId}`,
        );
      },
      onSuccess: async () => {
        if (teamId) {
          await queryClient.invalidateQueries({
            queryKey: teamQueryKeys.invites(teamId),
          });
        }
      },
    },
    queryClient,
  );
}

export function useUpdateMemberRoleMutation(teamId: string | null | undefined) {
  return useMutation<UpdateMemberRoleResponse, unknown, UpdateMemberRoleInput>(
    {
      mutationFn: async ({ userId, role }) => {
        if (!teamId) {
          throw new Error('Active team is required to update a member role');
        }
        return apiClient.patch<UpdateMemberRoleResponse>(
          `/api/v1/teams/${teamId}/members/${userId}`,
          { role },
        );
      },
      onSuccess: async () => {
        if (teamId) {
          await queryClient.invalidateQueries({
            queryKey: teamQueryKeys.members(teamId),
          });
        }
      },
    },
    queryClient,
  );
}

export function useRemoveMemberMutation(teamId: string | null | undefined) {
  return useMutation<RemoveMemberResponse, unknown, string>(
    {
      mutationFn: async (userId) => {
        if (!teamId) {
          throw new Error('Active team is required to remove a member');
        }
        return apiClient.delete<RemoveMemberResponse>(
          `/api/v1/teams/${teamId}/members/${userId}`,
        );
      },
      onSuccess: async () => {
        if (teamId) {
          await Promise.all([
            queryClient.invalidateQueries({
              queryKey: teamQueryKeys.members(teamId),
            }),
            queryClient.invalidateQueries({
              queryKey: teamQueryKeys.invites(teamId),
            }),
          ]);
        }
      },
    },
    queryClient,
  );
}
