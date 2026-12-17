/**
 * ROTA - Phase 22: Swap Error Mapping Unit Tests
 */

import { ApiError } from '../src/lib/apiClient';
import { mapCoverMutationError } from '../src/lib/coverErrors';
import { mapShiftMutationError } from '../src/lib/shiftErrors';
import { SHIFT_ENDED_COPY } from '../src/lib/shiftTime';
import { mapSwapLoadError, mapSwapMutationError } from '../src/lib/swapErrors';

describe('swapErrors', () => {
  it('returns quiet outcome on 401 UNAUTHENTICATED and TOKEN_REUSED', () => {
    expect(
      mapSwapMutationError(
        new ApiError({ code: 'UNAUTHENTICATED', message: 'Expired', status: 401 }),
        'create',
      ),
    ).toEqual({ kind: 'quiet' });
    expect(
      mapSwapMutationError(
        new ApiError({ code: 'TOKEN_REUSED', message: 'Reused', status: 401 }),
        'approve',
      ),
    ).toEqual({ kind: 'quiet' });
    expect(
      mapSwapLoadError(
        new ApiError({ code: 'UNAUTHENTICATED', message: 'Expired', status: 401 }),
      ),
    ).toBeNull();
  });

  it('maps ALREADY_RESOLVED, SHIFT_OVERLAP, and REQUEST_IN_PROGRESS without leaking codes', () => {
    const resolved = mapSwapMutationError(
      new ApiError({ code: 'ALREADY_RESOLVED', message: 'ALREADY_RESOLVED', status: 409 }),
      'approve',
    );
    expect(resolved.kind).toBe('already_resolved');
    if (resolved.kind === 'already_resolved') {
      expect(resolved.message).not.toContain('ALREADY_RESOLVED');
    }

    const overlap = mapSwapMutationError(
      new ApiError({ code: 'SHIFT_OVERLAP', message: 'Overlap', status: 409 }),
      'approve',
    );
    expect(overlap.kind).toBe('overlap');
    if (overlap.kind === 'overlap') {
      expect(overlap.message).not.toContain('SHIFT_OVERLAP');
    }

    const conflict = mapSwapMutationError(
      new ApiError({ code: 'REQUEST_IN_PROGRESS', message: 'REQUEST_IN_PROGRESS', status: 409 }),
      'create',
    );
    expect(conflict.kind).toBe('conflict');
    if (conflict.kind === 'conflict') {
      expect(conflict.message).not.toContain('REQUEST_IN_PROGRESS');
    }
  });

  it('maps 402 TEAM_RESTRICTED, 403 FORBIDDEN, 404 NOT_FOUND, and 400 VALIDATION_ERROR', () => {
    expect(
      mapSwapMutationError(
        new ApiError({ code: 'TEAM_RESTRICTED', message: 'Restricted', status: 402 }),
        'create',
      ).kind,
    ).toBe('restricted');

    const forbiddenCancel = mapSwapMutationError(
      new ApiError({ code: 'FORBIDDEN', message: 'Denied', status: 403 }),
      'cancel',
    );
    expect(forbiddenCancel).toEqual({
      kind: 'forbidden',
      message: 'Only the person who requested this swap can cancel it.',
    });

    const notFoundCreate = mapSwapMutationError(
      new ApiError({ code: 'NOT_FOUND', message: 'Missing', status: 404 }),
      'create',
    );
    expect(notFoundCreate).toEqual({
      kind: 'not_found',
      message: 'That shift is no longer available.',
    });

    const unsafeValidation = mapSwapMutationError(
      new ApiError({ code: 'VALIDATION_ERROR', message: 'BAD_VALIDATION_CODE', status: 400 }),
      'create',
    );
    expect(unsafeValidation).toEqual({
      kind: 'validation',
      message: 'Check the swap request details and try again.',
    });

    const cleanValidation = mapSwapMutationError(
      new ApiError({ code: 'VALIDATION_ERROR', message: 'Past shifts cannot be swapped.', status: 400 }),
      'create',
    );
    expect(cleanValidation).toEqual({
      kind: 'validation',
      message: 'Past shifts cannot be swapped.',
    });
  });

  it('formats rate limit retry times and falls back to generic messages on unlisted statuses like 503', () => {
    const rateLimited = mapSwapMutationError(
      new ApiError({
        code: 'RATE_LIMITED',
        message: 'Slow down',
        status: 429,
        retryAfter: 90,
      }),
      'reject',
    );
    expect(rateLimited.kind).toBe('general');
    if (rateLimited.kind === 'general') {
      expect(rateLimited.message).toContain('Try again in');
    }

    expect(
      mapSwapMutationError(
        new ApiError({ code: 'INTERNAL', message: 'Service unavailable', status: 503 }),
        'approve',
      ),
    ).toEqual({
      kind: 'general',
      message: 'Could not approve swap. Try again.',
    });

    expect(
      mapSwapLoadError(
        new ApiError({ code: 'INTERNAL', message: 'Service unavailable', status: 503 }),
      ),
    ).toBe('Could not load swap requests right now. Check your connection and try again.');
  });

  it('maps missing acceptance and blocked target decline without raw codes', () => {
    expect(mapSwapMutationError(new ApiError({ code:'SWAP_NOT_ACCEPTED',message:'SWAP_NOT_ACCEPTED',status:409 }), 'approve'))
      .toEqual({ kind:'conflict',message:'The offered team member has not accepted this swap yet.' });
    const result = mapSwapMutationError(new ApiError({ code:'ALREADY_RESOLVED',message:'ALREADY_RESOLVED',status:409 }), 'decline');
    expect(result).toMatchObject({ kind:'already_resolved',message:'This swap was already decided. If you accepted it, ask the requester to cancel.' });
  });

  it('maps 400 VALIDATION_ERROR "This shift has ended." consistently across shift, swap, and cover error mappers', () => {
    const err = new ApiError({
      code: 'VALIDATION_ERROR',
      message: SHIFT_ENDED_COPY,
      status: 400,
    });
    expect(mapShiftMutationError(err, 'edit')).toEqual({
      kind: 'validation',
      message: 'This shift has ended.',
    });
    expect(mapShiftMutationError(err, 'delete')).toEqual({
      kind: 'validation',
      message: 'This shift has ended.',
    });
    expect(mapSwapMutationError(err, 'accept')).toEqual({
      kind: 'validation',
      message: 'This shift has ended.',
    });
    expect(mapSwapMutationError(err, 'approve')).toEqual({
      kind: 'validation',
      message: 'This shift has ended.',
    });
    expect(mapCoverMutationError(err, 'approve')).toEqual({
      kind: 'validation',
      message: 'This shift has ended.',
    });
    // Non-ended cover 400 still uses plain copy without starting a sentence with "I" (uses "It is...")
    expect(
      mapCoverMutationError(
        new ApiError({ code: 'VALIDATION_ERROR', message: 'Shift has already started', status: 400 }),
        'approve',
      ),
    ).toEqual({
      kind: 'validation',
      message: 'It is too late to change cover for this shift.',
    });
  });
});
