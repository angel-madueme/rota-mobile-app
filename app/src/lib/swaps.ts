/**
 * ROTA - Swaps Query & Mutation Hooks (Phase 22, Decision 0048)
 * Enforces:
 * - Team-scoped query key factory for GET /api/v1/teams/:teamId/swaps.
 * - Optimistic creation with rollback for requesting a swap (FR-SWAP-03).
 * - Non-optimistic server confirmation on approve, reject, and cancel (FR-SWAP-02).
 * - Calendar cache invalidation when a swap is approved.
 */

import { activityQueryKeys } from './activityKeys';
import { useMutation, useQuery, type QueryKey } from '@tanstack/react-query';
import { apiClient } from './apiClient';
import { useAuthStore } from './authStore';
import { queryClient } from './queryClient';
import { shiftQueryKeys, type Shift } from './shifts';

export type SwapStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface SwapShiftSummary {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  assigneeUserId: string | null;
}

export interface SwapRequest {
  id: string;
  shiftId: string;
  status: SwapStatus;
  requesterUserId: string;
  targetUserId: string;
  targetAcceptedAt: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolvedByUserId: string | null;
  shift: SwapShiftSummary | null;
  /** Client-only marker while a swap request is optimistically in flight (FR-SWAP-03). */
  isOptimistic?: boolean;
}

export interface CreateSwapVariables {
  shift: Shift;
  targetUserId: string;
}

interface CreateSwapContext {
  teamId: string;
  optimisticId: string;
  previousQueries: readonly [QueryKey, SwapRequest[] | undefined][];
}

export const swapQueryKeys = {
  teamAll: (teamId: string) => ['teams', teamId, 'swaps'] as const,
  list: (teamId: string, status?: SwapStatus) =>
    status
      ? (['teams', teamId, 'swaps', status] as const)
      : (['teams', teamId, 'swaps', 'ALL'] as const),
};

/**
 * Finds the pending swap request associated with `shiftId`, if any.
 */
export function findPendingSwapForShift(
  pendingSwaps: readonly SwapRequest[] | undefined,
  shiftId: string,
): SwapRequest | undefined {
  if (!pendingSwaps) {
    return undefined;
  }
  return pendingSwaps.find((swap) => swap.shiftId === shiftId && swap.status === 'PENDING');
}

/**
 * Fetches team swap requests via GET /api/v1/teams/:teamId/swaps, optionally filtered by status.
 */
export function useTeamSwapsQuery(
  teamId: string | null | undefined,
  statusFilter?: SwapStatus,
) {
  const authStatus = useAuthStore((s) => s.status);

  return useQuery<SwapRequest[]>(
    {
      queryKey: swapQueryKeys.list(teamId ?? '', statusFilter),
      queryFn: () => {
        if (!teamId) {
          throw new Error('Active team is required to load swaps');
        }
        return apiClient.get<SwapRequest[]>(`/api/v1/teams/${teamId}/swaps`, {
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
 * Fetches pending swap requests for a team so Schedule cards and details show badges inline.
 */
export function usePendingSwapsQuery(teamId: string | null | undefined) {
  return useTeamSwapsQuery(teamId, 'PENDING');
}

/**
 * Requests a shift swap with optimistic "Swap requested" state and rollback on error (FR-SWAP-03).
 */
export function useCreateSwapMutation(
  teamId: string | null | undefined,
  currentUserId?: string | null,
) {
  return useMutation<SwapRequest, unknown, CreateSwapVariables, CreateSwapContext | undefined>(
    {
      mutationFn: async ({ shift, targetUserId }) => {
        if (!teamId) {
          throw new Error('Active team is required to request a swap');
        }
        return apiClient.post<SwapRequest>(`/api/v1/teams/${teamId}/swaps`, {
          shiftId: shift.id,
          targetUserId,
        });
      },
      onMutate: async ({ shift, targetUserId }) => {
        if (!teamId) {
          return undefined;
        }

        await queryClient.cancelQueries({
          queryKey: swapQueryKeys.teamAll(teamId),
        });

        const previousQueries = queryClient.getQueriesData<SwapRequest[]>({
          queryKey: swapQueryKeys.teamAll(teamId),
        });

        const requesterUserId = currentUserId || useAuthStore.getState().user?.id || '';
        const optimisticId = `optimistic-swap-${shift.id}`;
        const optimisticSwap: SwapRequest = {
          id: optimisticId,
          shiftId: shift.id,
          status: 'PENDING',
          requesterUserId,
          targetUserId,
          targetAcceptedAt: null,
          createdAt: new Date().toISOString(),
          resolvedAt: null,
          resolvedByUserId: null,
          shift: {
            id: shift.id,
            title: shift.title,
            startsAt: shift.startsAt,
            endsAt: shift.endsAt,
            assigneeUserId: shift.assigneeUserId,
          },
          isOptimistic: true,
        };

        queryClient.setQueryData<SwapRequest[]>(
          swapQueryKeys.list(teamId, 'PENDING'),
          (existing) => {
            if (!existing) {
              return [optimisticSwap];
            }
            if (existing.some((item) => item.shiftId === shift.id && item.status === 'PENDING')) {
              return existing;
            }
            return [optimisticSwap, ...existing];
          },
        );

        return {
          teamId,
          optimisticId,
          previousQueries,
        };
      },
      onSuccess: async (createdSwap, _vars, context) => {
        if (teamId) {
          await queryClient.invalidateQueries({ queryKey: activityQueryKeys.teamAll(teamId) });
        }
        if (!context) {
          return;
        }
        const replaceOptimistic = (existing: SwapRequest[] | undefined): SwapRequest[] | undefined => {
          if (!existing) {
            return existing;
          }
          const hadOptimistic = existing.some((item) => item.id === context.optimisticId);
          if (hadOptimistic) {
            return existing.map((item) =>
              item.id === context.optimisticId ? createdSwap : item,
            );
          }
          if (existing.some((item) => item.id === createdSwap.id)) {
            return existing;
          }
          return [createdSwap, ...existing];
        };

        queryClient.setQueryData<SwapRequest[]>(
          swapQueryKeys.list(context.teamId, 'PENDING'),
          replaceOptimistic,
        );
      },
      onError: (_err, _vars, context) => {
        if (!context) {
          return;
        }
        const restoredKeys = new Set<string>();
        for (const [key, snapshot] of context.previousQueries) {
          restoredKeys.add(JSON.stringify(key));
          queryClient.setQueryData(key, snapshot);
        }

        const pendingKey = swapQueryKeys.list(context.teamId, 'PENDING');
        if (!restoredKeys.has(JSON.stringify(pendingKey))) {
          queryClient.setQueryData<SwapRequest[]>(pendingKey, (existing) =>
            existing ? existing.filter((item) => item.id !== context.optimisticId) : existing,
          );
        }
      },
      onSettled: async (_data, _err, _vars, context) => {
        const targetTeamId = context?.teamId ?? teamId;
        if (targetTeamId) {
          await queryClient.invalidateQueries({
            queryKey: swapQueryKeys.teamAll(targetTeamId),
          });
        }
      },
    },
    queryClient,
  );
}

/**
 * Approves a pending swap (Owner/Manager) and invalidates both swaps and calendar caches.
 */
export function useApproveSwapMutation(teamId: string | null | undefined) {
  return useMutation<SwapRequest, unknown, string>(
    {
      mutationFn: async (swapId) => {
        if (!teamId) {
          throw new Error('Active team is required to approve a swap');
        }
        return apiClient.post<SwapRequest>(`/api/v1/teams/${teamId}/swaps/${swapId}/approve`);
      },
      onSuccess: async () => {
        if (teamId) {
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: swapQueryKeys.teamAll(teamId) }),
            queryClient.invalidateQueries({ queryKey: shiftQueryKeys.teamAll(teamId) }),
            queryClient.invalidateQueries({ queryKey: activityQueryKeys.teamAll(teamId) }),
          ]);
        }
      },
    },
    queryClient,
  );
}

/**
 * Declines a pending swap (Owner/Manager) and invalidates team swap queries.
 */
export function useRejectSwapMutation(teamId: string | null | undefined) {
  return useMutation<SwapRequest, unknown, string>(
    {
      mutationFn: async (swapId) => {
        if (!teamId) {
          throw new Error('Active team is required to decline a swap');
        }
        return apiClient.post<SwapRequest>(`/api/v1/teams/${teamId}/swaps/${swapId}/reject`);
      },
      onSuccess: async () => {
        if (teamId) {
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: swapQueryKeys.teamAll(teamId) }),
            queryClient.invalidateQueries({ queryKey: activityQueryKeys.teamAll(teamId) }),
          ]);
        }
      },
    },
    queryClient,
  );
}

/**
 * Cancels a pending swap (requester only) and invalidates team swap queries.
 */
export function useCancelSwapMutation(teamId: string | null | undefined) {
  return useMutation<SwapRequest, unknown, string>(
    {
      mutationFn: async (swapId) => {
        if (!teamId) {
          throw new Error('Active team is required to cancel a swap');
        }
        return apiClient.post<SwapRequest>(`/api/v1/teams/${teamId}/swaps/${swapId}/cancel`);
      },
      onSuccess: async () => {
        if (teamId) {
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: swapQueryKeys.teamAll(teamId) }),
            queryClient.invalidateQueries({ queryKey: activityQueryKeys.teamAll(teamId) }),
          ]);
        }
      },
    },
    queryClient,
  );
}

function useRespondToSwapMutation(teamId: string | null | undefined, action: 'accept' | 'decline') {
  return useMutation<SwapRequest, unknown, string>({
    mutationFn: async (swapId) => {
      if (!teamId) throw new Error('Active team is required to respond to a swap');
      return apiClient.post<SwapRequest>('/api/v1/teams/' + teamId + '/swaps/' + swapId + '/' + action);
    },
    onSuccess: async () => {
      if (teamId) await Promise.all([
        queryClient.invalidateQueries({ queryKey: swapQueryKeys.teamAll(teamId) }),
        queryClient.invalidateQueries({ queryKey: activityQueryKeys.teamAll(teamId) }),
      ]);
    },
  }, queryClient);
}
export function useAcceptSwapMutation(teamId: string | null | undefined) {
  return useRespondToSwapMutation(teamId, 'accept');
}
export function useDeclineSwapMutation(teamId: string | null | undefined) {
  return useRespondToSwapMutation(teamId, 'decline');
}
