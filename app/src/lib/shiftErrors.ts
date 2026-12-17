/**
 * ROTA - Shift Error Mapping Helpers (Phase 20)
 * Maps server ApiError statuses and PRD section 11 codes into plain-English UI messages.
 * Raw API error codes (VALIDATION_ERROR, SHIFT_OVERLAP, etc.) are never exposed to users.
 */

import { ApiError } from './apiClient';
import { formatRetryAfter } from './formatRetryAfter';
import { SHIFT_ENDED_COPY } from './shiftTime';

export type ShiftMutationAction = 'create' | 'edit' | 'delete';

export type ShiftErrorOutcome =
  | { kind: 'quiet' }
  | { kind: 'overlap'; message: string }
  | { kind: 'validation'; message: string }
  | { kind: 'forbidden'; message: string }
  | { kind: 'not_found'; message: string }
  | { kind: 'general'; message: string };

const OVERLAP_USER_MESSAGE =
  'This person already has a shift at that time. Choose another time or member.';

const FORBIDDEN_USER_MESSAGE = 'You do not have permission to manage shifts.';

const NOT_FOUND_USER_MESSAGE = 'That shift is no longer available.';

const GENERIC_VALIDATION_MESSAGE = 'Check the shift details and try again.';

function isSafeValidationMessage(message: string | undefined): message is string {
  if (!message) {
    return false;
  }
  const trimmed = message.trim();
  if (!trimmed) {
    return false;
  }
  return !/\b[A-Z][A-Z0-9_]{3,}\b/.test(trimmed);
}

/**
 * Translates shift mutation errors into structured, plain-language UI outcomes.
 */
export function mapShiftMutationError(
  err: unknown,
  action: ShiftMutationAction,
): ShiftErrorOutcome {
  if (err instanceof ApiError) {
    if (err.status === 401 || err.code === 'UNAUTHENTICATED' || err.code === 'TOKEN_REUSED') {
      return { kind: 'quiet' };
    }

    if (err.status === 409 || err.code === 'SHIFT_OVERLAP') {
      return {
        kind: 'overlap',
        message: OVERLAP_USER_MESSAGE,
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
        message: isSafeValidationMessage(err.message)
          ? err.message
          : GENERIC_VALIDATION_MESSAGE,
      };
    }

    if (err.status === 403 || err.code === 'FORBIDDEN') {
      return {
        kind: 'forbidden',
        message: FORBIDDEN_USER_MESSAGE,
      };
    }

    if (err.status === 404 || err.code === 'NOT_FOUND') {
      return {
        kind: 'not_found',
        message: NOT_FOUND_USER_MESSAGE,
      };
    }

    if (err.status === 429 || err.code === 'RATE_LIMITED') {
      const retryMessage =
        typeof err.retryAfter === 'number' &&
        Number.isFinite(err.retryAfter) &&
        err.retryAfter > 0
          ? `Too many requests. Try again in ${formatRetryAfter(err.retryAfter)}.`
          : 'Too many requests. Try again in a moment.';
      return {
        kind: 'general',
        message: retryMessage,
      };
    }
  }

  return {
    kind: 'general',
    message:
      action === 'delete'
        ? 'Could not delete this shift. Try again.'
        : 'Could not save this shift. Try again.',
  };
}

/**
 * Formats calendar load error copy without exposing raw error codes.
 */
export function mapShiftLoadError(err: unknown): string | null {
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
    if (err.status === 503) {
      return 'Schedule service is waking up. Try again in a moment.';
    }
  }

  return 'Could not load the schedule right now. Check your connection and try again.';
}
