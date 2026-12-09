import { useCallback, useEffect, useRef } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ApiError, apiClient } from './apiClient';
import { useAuthStore } from './authStore';
import { queryClient } from './queryClient';
import { activityQueryKeys } from './activityKeys';
import type { ActivityEvent } from './activityText';

export interface ActivityPage {
  items: ActivityEvent[];
  nextCursor: string | null;
}

class InvalidActivityCursor extends Error {}

export function activityErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 429) {
    return 'Too many requests. Please wait a moment and try again.';
  }
  return 'Could not load activity right now. Check your connection and try again.';
}

export function useTeamActivityQuery(teamId: string) {
  const authStatus = useAuthStore((s) => s.status);
  const busy = useRef(false);
  const recoveredError = useRef<unknown>(null);
  const query = useInfiniteQuery({
    queryKey: activityQueryKeys.teamAll(teamId),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }): Promise<ActivityPage> => {
      try {
        return await apiClient.get<ActivityPage>(`/api/v1/teams/${teamId}/activity`, {
          params: { limit: 20, cursor: pageParam }, signal,
        });
      } catch (error) {
        if (pageParam && error instanceof ApiError &&
          error.status === 400 && error.code === 'VALIDATION_ERROR') {
          throw new InvalidActivityCursor();
        }
        throw error;
      }
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: authStatus === 'signedIn' && Boolean(teamId),
    staleTime: 1000 * 60,
    retry: (count, error) => !(error instanceof InvalidActivityCursor) &&
      !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
  }, queryClient);

  const refresh = useCallback(async () => {
    busy.current = true;
    try {
      await queryClient.cancelQueries({ queryKey: activityQueryKeys.teamAll(teamId), exact: true });
      // Resetting discards all page positions and fetches only page one.
      await queryClient.resetQueries({ queryKey: activityQueryKeys.teamAll(teamId), exact: true });
    } finally {
      busy.current = false;
    }
  }, [teamId]);

  useEffect(() => {
    if (query.error instanceof InvalidActivityCursor && recoveredError.current !== query.error) {
      recoveredError.current = query.error;
      void refresh();
    }
  }, [query.error, refresh]);

  const loadNext = async () => {
    // The ref closes the gap before React renders isFetchingNextPage.
    if (busy.current || !query.hasNextPage || query.isFetching) return;
    busy.current = true;
    try {
      await query.fetchNextPage({ cancelRefetch: false });
    } finally {
      busy.current = false;
    }
  };
  const items = [...new Map(
    query.data?.pages.flatMap((page) => page.items).map((item) => [item.id, item]) ?? [],
  ).values()];

  return {
    ...query, items, refresh, loadNext,
    error: query.error instanceof InvalidActivityCursor ? null : query.error,
  };
}
