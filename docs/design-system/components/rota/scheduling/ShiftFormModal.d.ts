import * as React from 'react';

export interface ShiftFormTarget {
  id: string;
  teamId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  assigneeUserId: string | null;
  note: string | null;
  updatedAt: string;
}

export interface ShiftFormMember {
  userId: string;
  user: {
    id: string;
    email: string;
  };
}

/**
 * Rota create/edit shift modal form (New shift / Edit shift).
 */
export interface ShiftFormModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialShift?: ShiftFormTarget | null;
  defaultDateKey: string;
  teamId: string;
  teamTimeZone: string;
  todayDateKey: string;
  members: readonly ShiftFormMember[];
  hasPendingSwap?: boolean;
  onClose: () => void;
  onSaved: (mode: 'create' | 'edit', saved: ShiftFormTarget) => void;
  onDeleted: (shiftId: string) => void;
  onNotFound: (message: string) => Promise<void>;
}

export declare function ShiftFormModal(props: ShiftFormModalProps): React.ReactElement | null;
export declare function ShiftFormHost(props: { children: React.ReactNode }): React.ReactElement;
