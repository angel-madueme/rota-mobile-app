/**
 * ROTA - Swap Error Mapping Helpers (Phase 22)
 * Maps server ApiError statuses and PRD section 11 codes into plain-English UI messages.
 * Raw API error codes (VALIDATION_ERROR, ALREADY_RESOLVED, etc.) are never exposed to users.
 */

import { ApiError } from './apiClient';
import { formatRetryAfter } from './formatRetryAfter';
import { SHIFT_ENDED_COPY } from './shiftTime';

export type SwapMutationAction = 'create' | 'approve' | 'reject' | 'cancel' | 'accept' | 'decline';

export type SwapErrorOutcome =
  | { kind: 'quiet' }
  | { kind: 'already_resolved'; message: string }
  | { kind: 'overlap'; message: string }
  | { kind: 'conflict'; message: string }
  | { kind: 'validation'; message: string }
  | { kind: 'forbidden'; message: string }
  | { kind: 'restricted'; message: string }
  | { kind: 'not_found'; message: string }
  | { kind: 'general'; message: string };

function isSafeMessage(message: string | undefined): message is string {
  if (!message) {
    return false;
  }
  const trimmed = message.trim();
  if (!trimmed) {
    return false;
  }
  return !/\b[A-Z][A-Z0-9_]{3,}\b/.test(trimmed);
}

function getForbiddenMessage(action: SwapMutationAction): string {
  if (action === 'accept' || action === 'decline') return 'Only the offered team member can respond to this swap.';
  if (action === 'create') {
    return 'You can only request a swap for your own shift.';
  }
  if (action === 'cancel') {
    return 'Only the person who requested this swap can cancel it.';
  }
  return 'You do not have permission to resolve swap requests.';
}

function getFallbackMessage(action: SwapMutationAction): string {
  if (action === 'accept') return 'Could not accept swap. Try again.';
  if (action === 'decline') return 'Could not decline swap. Try again.';
  if (action === 'create') {
    return 'Could not send swap request. Try again.';
  }
  if (action === 'approve') {
    return 'Could not approve swap. Try again.';
  }
  if (action === 'reject') {
    return 'Could not decline swap. Try again.';
  }
  return 'Could not cancel swap. Try again.';
}

/**
 * Translates swap mutation errors into structured, plain-language UI outcomes.
 */
export function mapSwapMutationError(
  err: unknown,
  action: SwapMutationAction,
): SwapErrorOutcome {
  if (err instanceof ApiError) {
    if (err.status === 401 || err.code === 'UNAUTHENTICATED' || err.code === 'TOKEN_REUSED') {
      return { kind: 'quiet' };
    }

    if (err.code === 'SWAP_NOT_ACCEPTED') {
      return { kind: 'conflict', message: 'The offered team member has not accepted this swap yet.' };
    }
    if (err.code === 'ALREADY_RESOLVED') {
      return {
        kind: 'already_resolved',
        message: action === 'decline'
          ? 'This swap was already decided. If you accepted it, ask the requester to cancel.'
          : 'This swap request has already been resolved.',
      };
    }

    if (err.code === 'SHIFT_OVERLAP') {
      return {
        kind: 'overlap',
        message: 'This person already has a shift at that time.',
      };
    }

    if (err.code === 'SHIFT_HAS_PENDING_COVER') {
      return {
        kind: 'conflict',
        message: 'This shift is waiting for cover. Cancel the cover request first.',
      };
    }

    if (err.code === 'REQUEST_IN_PROGRESS' || err.status === 409) {
      return {
        kind: 'conflict',
        message: isSafeMessage(err.message)
          ? err.message
          : 'A swap request is already in progress for this shift.',
      };
    }

    if (err.status === 402 || err.code === 'TEAM_RESTRICTED') {
      return {
        kind: 'restricted',
        message: 'This team subscription is restricted. Only billing actions are available.',
      };
    }

    if (err.status === 403 || err.code === 'FORBIDDEN') {
      return {
        kind: 'forbidden',
        message: getForbiddenMessage(action),
      };
    }

    if (err.status === 404 || err.code === 'NOT_FOUND') {
      return {
        kind: 'not_found',
        message:
          action === 'create'
            ? 'That shift is no longer available.'
            : 'That swap request is no longer available.',
      };
    }

    if (err.status === 400 || err.code === 'VALIDATION_ERROR') {
      if (err.message?.trim() === SHIFT_ENDED_COPY) {
        return {
          kind: 'validation',
          message: SHIFT_ENDED_COPY,
        };
      }
      return {
        kind: 'validation',
        message: isSafeMessage(err.message)
          ? err.message
          : 'Check the swap request details and try again.',
      };
    }

    if (err.status === 429 || err.code === 'RATE_LIMITED') {
      const waitText =
        typeof err.retryAfter === 'number' &&
        Number.isFinite(err.retryAfter) &&
        err.retryAfter > 0
          ? formatRetryAfter(err.retryAfter)
          : 'a moment';
      return {
        kind: 'general',
        message: `Too many requests. Try again in ${waitText}.`,
      };
    }
  }

  return {
    kind: 'general',
    message: getFallbackMessage(action),
  };
}

/**
 * Formats swap list load error copy without exposing raw error codes.
 */
export function mapSwapLoadError(err: unknown): string | null {
  if (err instanceof ApiError) {
    if (err.status === 401 || err.code === 'UNAUTHENTICATED' || err.code === 'TOKEN_REUSED') {
      return null;
    }
    if (err.status === 429 || err.code === 'RATE_LIMITED') {
      const waitText =
        typeof err.retryAfter === 'number' &&
        Number.isFinite(err.retryAfter) &&
        err.retryAfter > 0
          ? formatRetryAfter(err.retryAfter)
          : 'a moment';
      return `Too many requests. Wait ${waitText} and try again.`;
    }
  }

  return 'Could not load swap requests right now. Check your connection and try again.';
}
