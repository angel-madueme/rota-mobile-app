/**
 * ROTA - Shift Cover Query & Mutation Hooks (Decision 0058 & 0059)
 * Enforces:
 * - Team-scoped query key factory for GET /api/v1/teams/:teamId/cover-offers.
 * - Server-confirmed cover request, cancel, offer, withdraw, approve, and decline mutations.
 * - Full invalidation across shifts, cover offers, swaps, and activity queries after every cover mutation.
 */

import { useMutation, useQuery } from '@tanstack/react-query';
import { activityQueryKeys } from './activityKeys';
import { apiClient } from './apiClient';
import { useAuthStore } from './authStore';
import { queryClient } from './queryClient';
import { shiftQueryKeys, type Shift } from './shifts';
import { swapQueryKeys } from './swaps';

export type CoverOfferStatus = 'PENDING' | 'APPROVED' | 'DECLINED' | 'CANCELLED';

export interface CoverOfferShiftSummary {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  assigneeUserId: string | null;
  needsCover: boolean;
}

export interface CoverOffer {
  id: string;
  shiftId: string;
  offererUserId: string;
  status: CoverOfferStatus;
  createdAt: string;
  updatedAt: string;
  decidedAt: string | null;
  decidedByUserId: string | null;
  shift: CoverOfferShiftSummary | null;
}

export const coverQueryKeys = {
  teamAll: (teamId: string) => ['teams', teamId, 'coverOffers'] as const,
  list: (teamId: string, status?: CoverOfferStatus) =>
    status
      ? (['teams', teamId, 'coverOffers', status] as const)
      : (['teams', teamId, 'coverOffers', 'ALL'] as const),
};

export async function invalidateCoverRelatedQueries(
  teamId: string | null | undefined,
): Promise<void> {
  if (!teamId) {
    return;
  }
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: shiftQueryKeys.teamAll(teamId) }),
    queryClient.invalidateQueries({ queryKey: coverQueryKeys.teamAll(teamId) }),
    queryClient.invalidateQueries({ queryKey: swapQueryKeys.teamAll(teamId) }),
    queryClient.invalidateQueries({ queryKey: activityQueryKeys.teamAll(teamId) }),
  ]);
}

/**
 * Fetches team cover offers via GET /api/v1/teams/:teamId/cover-offers.
 * Owners and Managers receive all offers; Staff receive only their own.
 */
export function useTeamCoverOffersQuery(
  teamId: string | null | undefined,
  statusFilter?: CoverOfferStatus,
) {
  const authStatus = useAuthStore((s) => s.status);

  return useQuery<CoverOffer[]>(
    {
      queryKey: coverQueryKeys.list(teamId ?? '', statusFilter),
      queryFn: () => {
        if (!teamId) {
          throw new Error('Active team is required to load cover offers');
        }
        return apiClient.get<CoverOffer[]>(`/api/v1/teams/${teamId}/cover-offers`, {
          params: statusFilter ? { status: statusFilter } : undefined,
        });
      },
      enabled: authStatus === 'signedIn' && Boolean(teamId),
      staleTime: 1000 * 60,
    },
    queryClient,
  );
}

/**
 * Convenience query for pending team cover offers.
 */
export function usePendingCoverOffersQuery(teamId: string | null | undefined) {
  return useTeamCoverOffersQuery(teamId, 'PENDING');
}

/**
 * Marks the caller's future shift as needing cover (POST /shifts/:shiftId/cover).
 */
export function useRequestCoverMutation(teamId: string | null | undefined) {
  return useMutation<Shift, unknown, string>(
    {
      mutationFn: async (shiftId) => {
        if (!teamId) {
          throw new Error('Active team is required to request cover');
        }
        return apiClient.post<Shift>(`/api/v1/teams/${teamId}/shifts/${shiftId}/cover`, {});
      },
      onSuccess: () => invalidateCoverRelatedQueries(teamId),
    },
    queryClient,
  );
}

/**
 * Cancels the caller's active cover request (DELETE /shifts/:shiftId/cover).
 */
export function useCancelCoverMutation(teamId: string | null | undefined) {
  return useMutation<Shift, unknown, string>(
    {
      mutationFn: async (shiftId) => {
        if (!teamId) {
          throw new Error('Active team is required to cancel cover');
        }
        return apiClient.delete<Shift>(`/api/v1/teams/${teamId}/shifts/${shiftId}/cover`);
      },
      onSuccess: () => invalidateCoverRelatedQueries(teamId),
    },
    queryClient,
  );
}

/**
 * Creates a pending cover offer on an open shift (POST /shifts/:shiftId/cover-offers).
 */
export function useCreateCoverOfferMutation(teamId: string | null | undefined) {
  return useMutation<CoverOffer, unknown, string>(
    {
      mutationFn: async (shiftId) => {
        if (!teamId) {
          throw new Error('Active team is required to offer cover');
        }
        return apiClient.post<CoverOffer>(
          `/api/v1/teams/${teamId}/shifts/${shiftId}/cover-offers`,
          {},
        );
      },
      onSuccess: () => invalidateCoverRelatedQueries(teamId),
    },
    queryClient,
  );
}

function useCoverOfferActionMutation(
  teamId: string | null | undefined,
  action: 'withdraw' | 'approve' | 'decline',
) {
  return useMutation<CoverOffer, unknown, string>(
    {
      mutationFn: async (offerId) => {
        if (!teamId) {
          throw new Error(`Active team is required to ${action} a cover offer`);
        }
        return apiClient.post<CoverOffer>(
          `/api/v1/teams/${teamId}/cover-offers/${offerId}/${action}`,
          {},
        );
      },
      onSuccess: () => invalidateCoverRelatedQueries(teamId),
    },
    queryClient,
  );
}

export function useWithdrawCoverOfferMutation(teamId: string | null | undefined) {
  return useCoverOfferActionMutation(teamId, 'withdraw');
}

export function useApproveCoverOfferMutation(teamId: string | null | undefined) {
  return useCoverOfferActionMutation(teamId, 'approve');
}

export function useDeclineCoverOfferMutation(teamId: string | null | undefined) {
  return useCoverOfferActionMutation(teamId, 'decline');
}
