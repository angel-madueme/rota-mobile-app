export const MAX_SWAPS_LIST_LIMIT = 100;

export const DUPLICATE_PENDING_SWAP_MESSAGE = 'This shift already has a pending swap request';
export const SHIFT_HAS_PENDING_COVER_MESSAGE =
  'This shift is marked for cover and cannot receive a swap request';
export const SELF_SWAP_TARGET_MESSAGE = 'Target member cannot be the requester';
export const NON_MEMBER_SWAP_TARGET_MESSAGE = 'Target must be a current member of this team';
export const PAST_SHIFT_SWAP_MESSAGE = 'Shift must start in the future';
export const NOT_SHIFT_ASSIGNEE_FORBIDDEN_MESSAGE =
  'Only the assigned member can request a swap for this shift';
export const SWAP_ALREADY_RESOLVED_MESSAGE = 'This swap request has already been resolved';
export const SWAP_CANCEL_FORBIDDEN_MESSAGE = 'Only the requester can cancel this swap request';
export const SWAP_TARGET_OVERLAP_MESSAGE = 'This person already has a shift at that time';
