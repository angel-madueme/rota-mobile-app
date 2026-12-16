/**
 * ROTA - Shifts Query & Mutation Hooks (Phase 20, Decision 0046 & 0047)
 * Enforces:
 * - One query key factory scoped strictly by teamId and [from, to) UTC range.
 * - Client-side 31-day UTC range guard before hitting GET /api/v1/teams/:teamId/shifts.
 * - Immediate cache invalidation on create, edit, and delete (no optimistic updates).
 */

import { activityQueryKeys } from './activityKeys';
import { useMutation, useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { apiClient } from './apiClient';
import { queryClient } from './queryClient';
import { useAuthStore } from './authStore';
import { MAX_CALENDAR_RANGE_MS } from './shiftTime';
import { swapQueryKeys } from './swaps';

export type ShiftCoverOfferStatus = 'PENDING' | 'APPROVED' | 'DECLINED' | 'CANCELLED';

export interface PendingCoverOfferSummary {
  id: string;
  offererUserId: string;
  offererEmail: string;
  status: ShiftCoverOfferStatus;
}

export interface Shift {
  id: string;
  teamId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  assigneeUserId: string | null;
  needsCover?: boolean;
  pendingCoverOffer?: PendingCoverOfferSummary | null;
  note: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateShiftInput {
  title: string;
  startsAt: string;
  endsAt: string;
  assigneeUserId?: string | null;
  note?: string | null;
}

export interface UpdateShiftInput {
  title?: string;
  startsAt?: string;
  endsAt?: string;
  assigneeUserId?: string | null;
  note?: string | null;
}

export interface UpdateShiftVariables {
  shiftId: string;
  patch: UpdateShiftInput;
}

export interface DeleteShiftResponse {
  id: string;
  deleted: true;
}

export const shiftQueryKeys = {
  teamAll: (teamId: string) => ['teams', teamId, 'shifts'] as const,
  detail: (teamId: string, shiftId: string) => ['teams', teamId, 'shifts', 'detail', shiftId] as const,
  range: (teamId: string, fromUtcIso: string, toUtcIso: string) =>
    ['teams', teamId, 'shifts', fromUtcIso, toUtcIso] as const,
};

/**
 * Verifies the [from, to) query bounds in UTC before sending to GET /shifts.
 * Rejects reversed, invalid, or > 31-day UTC spans client-side.
 */
export function isValidCalendarQueryRange(fromUtcIso: string, toUtcIso: string): boolean {
  const fromDt = DateTime.fromISO(fromUtcIso, { zone: 'utc' });
  const toDt = DateTime.fromISO(toUtcIso, { zone: 'utc' });
  if (!fromDt.isValid || !toDt.isValid) {
    return false;
  }
  const spanMs = toDt.toMillis() - fromDt.toMillis();
  return spanMs > 0 && spanMs <= MAX_CALENDAR_RANGE_MS;
}

/**
 * Fetches all shifts overlapping [fromUtcIso, toUtcIso) for a team.
 * Supports optional client-side "My shifts" filtering without extra network calls.
 */
export function useTeamShiftsQuery(
  teamId: string | null | undefined,
  fromUtcIso: string,
  toUtcIso: string,
) {
  const status = useAuthStore((s) => s.status);
  const validRange = isValidCalendarQueryRange(fromUtcIso, toUtcIso);

  return useQuery<Shift[]>(
    {
      queryKey: shiftQueryKeys.range(teamId ?? '', fromUtcIso, toUtcIso),
      queryFn: () => {
        if (!teamId || !validRange) {
          throw new Error('Valid team and 31-day date range are required');
        }
        return apiClient.get<Shift[]>(`/api/v1/teams/${teamId}/shifts`, {
          params: {
            from: fromUtcIso,
            to: toUtcIso,
          },
        });
      },
      enabled: status === 'signedIn' && Boolean(teamId) && validRange,
      staleTime: 1000 * 60,
    },
    queryClient,
  );
}

/**
 * Fetches one shift by id via GET /api/v1/teams/:teamId/shifts/:shiftId.
 */
export function useShiftDetailQuery(
  teamId: string | null | undefined,
  shiftId: string | null | undefined,
) {
  const status = useAuthStore((s) => s.status);

  return useQuery<Shift>(
    {
      queryKey: shiftQueryKeys.detail(teamId ?? '', shiftId ?? ''),
      queryFn: () => {
        if (!teamId || !shiftId) {
          throw new Error('Team and shift id are required');
        }
        return apiClient.get<Shift>(`/api/v1/teams/${teamId}/shifts/${shiftId}`);
      },
      enabled: status === 'signedIn' && Boolean(teamId) && Boolean(shiftId),
      staleTime: 1000 * 60,
    },
    queryClient,
  );
}

/**
 * Creates a shift via POST /api/v1/teams/:teamId/shifts and invalidates the team's calendar cache.
 */
export function useCreateShiftMutation(teamId: string | null | undefined) {
  return useMutation<Shift, unknown, CreateShiftInput>(
    {
      mutationFn: async (input) => {
        if (!teamId) {
          throw new Error('Active team is required to create a shift');
        }
        return apiClient.post<Shift>(`/api/v1/teams/${teamId}/shifts`, input);
      },
      onSuccess: async () => {
        if (teamId) {
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: shiftQueryKeys.teamAll(teamId) }),
            queryClient.invalidateQueries({ queryKey: activityQueryKeys.teamAll(teamId) }),
          ]);
        }
      },
    },
    queryClient,
  );
}

async function invalidateShiftAndSwapCaches(teamId: string | null | undefined): Promise<void> {
  if (!teamId) {
    return;
  }
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: shiftQueryKeys.teamAll(teamId) }),
    queryClient.invalidateQueries({ queryKey: ['teams', teamId, 'coverOffers'] }),
    queryClient.invalidateQueries({ queryKey: swapQueryKeys.teamAll(teamId) }),
    queryClient.invalidateQueries({ queryKey: activityQueryKeys.teamAll(teamId) }),
  ]);
}

/**
 * Updates an existing shift via PATCH /api/v1/teams/:teamId/shifts/:shiftId
 * and invalidates the team's calendar and swap caches.
 */
export function useUpdateShiftMutation(teamId: string | null | undefined) {
  return useMutation<Shift, unknown, UpdateShiftVariables>(
    {
      mutationFn: async ({ shiftId, patch }) => {
        if (!teamId) {
          throw new Error('Active team is required to edit a shift');
        }
        return apiClient.patch<Shift>(
          `/api/v1/teams/${teamId}/shifts/${shiftId}`,
          patch,
        );
      },
      onSuccess: () => invalidateShiftAndSwapCaches(teamId),
    },
    queryClient,
  );
}

/**
 * Hard-deletes a shift via DELETE /api/v1/teams/:teamId/shifts/:shiftId
 * and invalidates the team's calendar and swap caches.
 */
export function useDeleteShiftMutation(teamId: string | null | undefined) {
  return useMutation<DeleteShiftResponse, unknown, string>(
    {
      mutationFn: async (shiftId) => {
        if (!teamId) {
          throw new Error('Active team is required to delete a shift');
        }
        return apiClient.delete<DeleteShiftResponse>(
          `/api/v1/teams/${teamId}/shifts/${shiftId}`,
        );
      },
      onSuccess: () => invalidateShiftAndSwapCaches(teamId),
    },
    queryClient,
  );
}
