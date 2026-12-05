export const ACTIVITY_EVENT_TYPES = {
  SHIFT_CREATED: 'SHIFT_CREATED',
  SHIFT_UPDATED: 'SHIFT_UPDATED',
  SHIFT_DELETED: 'SHIFT_DELETED',
} as const;

export type ShiftActivityEventType =
  (typeof ACTIVITY_EVENT_TYPES)[keyof typeof ACTIVITY_EVENT_TYPES];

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

export type ShiftActivityPayload =
  | ShiftCreatedPayload
  | ShiftUpdatedPayload
  | ShiftDeletedPayload;
