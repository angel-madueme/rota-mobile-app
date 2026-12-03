/**
 * ROTA — Member Management Error Handling Helpers (Phase 17b)
 * Centralizes error mapping for role changes and member removal.
 */

import { ApiError } from './apiClient';
import { formatRetryAfter } from './formatRetryAfter';

export type MemberManageMode = 'save' | 'remove';

export type MemberManageErrorOutcome =
  | { action: 'quiet' }
  | { action: 'close_refresh_snackbar'; message: string }
  | { action: 'show'; message: string };

export function mapMemberManageError(
  err: unknown,
  mode: MemberManageMode,
): MemberManageErrorOutcome {
  if (err instanceof ApiError) {
    if (err.status === 401) {
      return { action: 'quiet' };
    }
    if (err.status === 404) {
      return {
        action: 'close_refresh_snackbar',
        message: 'That member is no longer on the team.',
      };
    }
    if (err.status === 403) {
      return {
        action: 'close_refresh_snackbar',
        message: "You can't change this member.",
      };
    }
    if (err.status === 429) {
      const retryMessage =
        typeof err.retryAfter === 'number' &&
        Number.isFinite(err.retryAfter) &&
        err.retryAfter > 0
          ? `Too many attempts. Try again in ${formatRetryAfter(err.retryAfter)}.`
          : 'Too many attempts. Try again in a moment.';
      return {
        action: 'show',
        message: retryMessage,
      };
    }
  }

  return {
    action: 'show',
    message:
      mode === 'save'
        ? 'Could not update the role. Try again.'
        : 'Could not remove the member. Try again.',
  };
}
