export const MAX_COVER_OFFERS_LIST_LIMIT = 100;
export const COVER_CUTOFF_MS = 60 * 60 * 1000;

export const COVER_NOT_ASSIGNEE_FORBIDDEN_MESSAGE =
  'Only the assigned member can request or cancel cover for this shift';
export const COVER_SHIFT_STARTED_MESSAGE = 'Shift has already started';
export const COVER_CUTOFF_PASSED_MESSAGE =
  'Cover requests must be made at least 1 hour before the shift starts';
export const COVER_ALREADY_REQUESTED_MESSAGE = 'Cover has already been requested for this shift';
export const COVER_NOT_ACTIVE_MESSAGE = 'This cover request is no longer active';
export const SHIFT_HAS_PENDING_SWAP_MESSAGE =
  'This shift already has a pending swap request';
export const SHIFT_NOT_OPEN_MESSAGE = 'This shift is not open for cover';
export const OFFER_OWN_SHIFT_FORBIDDEN_MESSAGE = 'You cannot offer to cover your own shift';
export const COVER_OFFER_PENDING_MESSAGE = 'A cover offer is already pending on this shift';
export const COVER_OFFER_OVERLAP_MESSAGE = 'This person already has a shift at that time';
export const OFFER_ALREADY_RESOLVED_MESSAGE = 'This cover offer has already been resolved';
export const OFFER_WITHDRAW_FORBIDDEN_MESSAGE = 'Only the offerer can withdraw this cover offer';
export const NON_MEMBER_OFFERER_MESSAGE = 'Offerer must be a current member of this team';
