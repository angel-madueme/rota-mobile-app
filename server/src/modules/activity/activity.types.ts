export const ACTIVITY_EVENT_TYPES = {
  SHIFT_CREATED: 'SHIFT_CREATED',
  SHIFT_UPDATED: 'SHIFT_UPDATED',
  SHIFT_DELETED: 'SHIFT_DELETED',
  SWAP_REQUESTED: 'SWAP_REQUESTED',
  SWAP_ACCEPTED: 'SWAP_ACCEPTED',
  SWAP_DECLINED: 'SWAP_DECLINED',
  SWAP_APPROVED: 'SWAP_APPROVED',
  SWAP_REJECTED: 'SWAP_REJECTED',
  SWAP_CANCELLED: 'SWAP_CANCELLED',
  COVER_REQUESTED: 'COVER_REQUESTED',
  COVER_OFFERED: 'COVER_OFFERED',
  COVER_APPROVED: 'COVER_APPROVED',
  COVER_DECLINED: 'COVER_DECLINED',
  COVER_CANCELLED: 'COVER_CANCELLED',
} as const;

export type ShiftActivityEventType =
  | typeof ACTIVITY_EVENT_TYPES.SHIFT_CREATED
  | typeof ACTIVITY_EVENT_TYPES.SHIFT_UPDATED
  | typeof ACTIVITY_EVENT_TYPES.SHIFT_DELETED;

export type SwapActivityEventType =
  | typeof ACTIVITY_EVENT_TYPES.SWAP_ACCEPTED
  | typeof ACTIVITY_EVENT_TYPES.SWAP_DECLINED
  | typeof ACTIVITY_EVENT_TYPES.SWAP_REQUESTED
  | typeof ACTIVITY_EVENT_TYPES.SWAP_APPROVED
  | typeof ACTIVITY_EVENT_TYPES.SWAP_REJECTED
  | typeof ACTIVITY_EVENT_TYPES.SWAP_CANCELLED;

export type CoverActivityEventType =
  | typeof ACTIVITY_EVENT_TYPES.COVER_REQUESTED
  | typeof ACTIVITY_EVENT_TYPES.COVER_OFFERED
  | typeof ACTIVITY_EVENT_TYPES.COVER_APPROVED
  | typeof ACTIVITY_EVENT_TYPES.COVER_DECLINED
  | typeof ACTIVITY_EVENT_TYPES.COVER_CANCELLED;

export type SwapCancelCause = 'REQUESTER' | 'SHIFT_CHANGED' | 'SHIFT_DELETED' | 'MEMBER_REMOVED';

export type CoverCancelCause =
  | 'REQUESTER'
  | 'OFFERER'
  | 'SHIFT_CHANGED'
  | 'SHIFT_DELETED'
  | 'MEMBER_REMOVED';

export interface ShiftCreatedPayload {
  actorEmail: string;
  assigneeEmail: string | null;
  title: string;
  startsAt: string;
  endsAt: string;
  assigneeUserId: string | null;
  note?: string | null;
}

export interface FieldChange<T> {
  old: T;
  new: T;
}

export interface ShiftUpdatedChanges {
  title?: FieldChange<string>;
  startsAt?: FieldChange<string>;
  endsAt?: FieldChange<string>;
  assigneeUserId?: FieldChange<string | null>;
  assigneeEmail?: FieldChange<string | null>;
  note?: FieldChange<string | null>;
}

export interface ShiftUpdatedPayload {
  actorEmail: string;
  assigneeEmail: string | null;
  changes: ShiftUpdatedChanges;
}

export interface ShiftDeletedPayload {
  actorEmail: string;
  assigneeEmail: string | null;
  title: string;
  startsAt: string;
  endsAt: string;
  assigneeUserId: string | null;
}

export interface SwapActivityPayload {
  swapId: string;
  shiftId: string;
  shiftTitle: string;
  shiftStartsAt: string;
  shiftEndsAt: string;
  requesterEmail: string;
  targetEmail: string;
  actorEmail: string;
}

export interface SwapCancelledPayload extends SwapActivityPayload {
  cause: SwapCancelCause;
}

export interface CoverActivityPayload {
  offerId?: string;
  shiftId: string;
  shiftTitle: string;
  shiftStartsAt: string;
  shiftEndsAt: string;
  ownerEmail: string | null;
  offererEmail: string | null;
  actorEmail: string;
}

export interface CoverCancelledPayload extends CoverActivityPayload {
  cause: CoverCancelCause;
}

export type ShiftActivityPayload =
  | ShiftCreatedPayload
  | ShiftUpdatedPayload
  | ShiftDeletedPayload;

export type ActivityEventPayload =
  | ShiftActivityPayload
  | SwapActivityPayload
  | SwapCancelledPayload
  | CoverActivityPayload
  | CoverCancelledPayload;
