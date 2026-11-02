/**
 * ROTA — Central TanStack QueryClient Setup
 * Provides cache management and clearing on session termination (Rule N-10, PRD FR-AUTH-02).
 */

import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      gcTime: 1000 * 60 * 60 * 24, // 24 hours
      retry: (failureCount, error) => {
        // Do not retry 4xx errors
        const status = (error as { status?: number })?.status;
        if (typeof status === 'number' && status >= 400 && status < 500) {
          return false;
        }
        return failureCount < 2;
      },
    },
  },
});

/**
 * Completely purges all queries, mutations, and cached data in the QueryClient.
 * Called immediately on logout, logout-all, TOKEN_REUSED, or 401 refresh rejection.
 */
export function clearQueryClient(): void {
  queryClient.clear();
}

