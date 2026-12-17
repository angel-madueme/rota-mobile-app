/**
 * ROTA - Shift Cover Error Mapping Helpers (Decision 0059)
 * Translates server ApiError codes into plain-English UI messages without exposing raw error codes.
 */

import { ApiError } from './apiClient';
import { formatRetryAfter } from './formatRetryAfter';
import { SHIFT_ENDED_COPY } from './shiftTime';

export type CoverMutationAction =
  | 'request'
  | 'cancel'
  | 'offer'
  | 'withdraw'
  | 'approve'
  | 'decline';

export type CoverErrorOutcome =
  | { kind: 'quiet' }
  | { kind: 'already_resolved'; message: string }
  | { kind: 'overlap'; message: string }
  | { kind: 'conflict'; message: string }
  | { kind: 'validation'; message: string }
  | { kind: 'forbidden'; message: string }
  | { kind: 'restricted'; message: string }
  | { kind: 'not_found'; message: string }
  | { kind: 'general'; message: string };

function getFallbackMessage(action: CoverMutationAction): string {
  switch (action) {
    case 'request':
      return 'Could not ask for cover. Try again.';
    case 'cancel':
      return 'Could not cancel cover request. Try again.';
    case 'offer':
      return 'Could not send cover offer. Try again.';
    case 'withdraw':
      return 'Could not withdraw cover offer. Try again.';
    case 'approve':
      return 'Could not approve cover offer. Try again.';
    case 'decline':
      return 'Could not decline cover offer. Try again.';
  }
}

/**
 * Maps shift cover mutation errors to structured, plain-language outcomes.
 */
export function mapCoverMutationError(
  err: unknown,
  action: CoverMutationAction,
): CoverErrorOutcome {
  if (err instanceof ApiError) {
    if (err.status === 401 || err.code === 'UNAUTHENTICATED' || err.code === 'TOKEN_REUSED') {
      return { kind: 'quiet' };
    }

    if (err.code === 'SHIFT_OVERLAP') {
      return {
        kind: 'overlap',
        message: 'You already have a shift at that time.',
      };
    }

    if (err.code === 'COVER_OFFER_PENDING') {
      return {
        kind: 'conflict',
        message: 'Someone else already offered to cover this shift.',
      };
    }

    if (err.code === 'SHIFT_NOT_OPEN') {
      return {
        kind: 'conflict',
        message: 'This shift is no longer open for cover.',
      };
    }

    if (err.code === 'SHIFT_HAS_PENDING_SWAP') {
      return {
        kind: 'conflict',
        message: 'This shift has a swap request waiting. Decide that first.',
      };
    }

    if (err.code === 'SHIFT_HAS_PENDING_COVER') {
      return {
        kind: 'conflict',
        message: 'This shift is waiting for cover. Cancel the cover request first.',
      };
    }

    if (err.code === 'COVER_ALREADY_REQUESTED') {
      return {
        kind: 'conflict',
        message: 'Cover was already requested for this shift.',
      };
    }

    if (err.code === 'ALREADY_RESOLVED') {
      return {
        kind: 'already_resolved',
        message: 'This offer was already decided.',
      };
    }

    if (err.status === 400 || err.code === 'VALIDATION_ERROR') {
      return {
        kind: 'validation',
        message:
          err.message?.trim() === SHIFT_ENDED_COPY
            ? SHIFT_ENDED_COPY
            : 'It is too late to change cover for this shift.',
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
        message: 'You do not have permission to do that.',
      };
    }

    if (err.status === 404 || err.code === 'NOT_FOUND') {
      return {
        kind: 'not_found',
        message: 'This shift or offer is no longer available.',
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
 * Formats cover offer list load errors without exposing raw codes.
 */
export function mapCoverLoadError(err: unknown): string | null {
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

  return 'Could not load cover offers right now. Check your connection and try again.';
}
