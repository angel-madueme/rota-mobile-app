/**
 * ROTA — Invite Error Handling Helpers (Phase 15)
 * Centralizes API-CONTRACT.md §9 error mapping across InviteSheet and Cancel invite flows.
 */

import { ApiError } from './apiClient';
import { formatRetryAfter } from './formatRetryAfter';

export type InviteErrorOutcome =
  | { action: 'quiet' }
  | { action: 'close_and_refetch_me' }
  | { action: 'silent_refetch_invites' }
  | { action: 'show'; message: string };

export interface MapInviteErrorOptions {
  hasPendingInvites?: boolean;
  treatNotFoundAsSuccess?: boolean;
}

export function mapInviteError(
  err: unknown,
  options: MapInviteErrorOptions = {},
): InviteErrorOutcome {
  if (err instanceof ApiError) {
    if (err.status === 401) {
      return { action: 'quiet' };
    }
    if (err.status === 403) {
      return { action: 'close_and_refetch_me' };
    }
    if (err.status === 404) {
      if (options.treatNotFoundAsSuccess) {
        return { action: 'silent_refetch_invites' };
      }
      return { action: 'close_and_refetch_me' };
    }
    if (err.status === 400) {
      return {
        action: 'show',
        message: err.message || 'Could not send the invite. Try again.',
      };
    }
    if (err.status === 409) {
      return {
        action: 'show',
        message: options.hasPendingInvites
          ? 'Your team is full. Cancel an invite or remove a member to make room.'
          : 'Your team is full. Remove a member to make room.',
      };
    }
    if (err.status === 429) {
      return {
        action: 'show',
        message: `Too many invites. Try again in ${formatRetryAfter(err.retryAfter ?? 60)}.`,
      };
    }
    return {
      action: 'show',
      message: 'Could not send the invite. Try again.',
    };
  }

  const isTimeout =
    err instanceof Error &&
    (err.name === 'AbortError' || err.message.toLowerCase().includes('time'));
  return {
    action: 'show',
    message: isTimeout
      ? 'Request timed out. Please check your connection and try again.'
      : 'Unable to connect to server. Please check your internet connection.',
  };
}
