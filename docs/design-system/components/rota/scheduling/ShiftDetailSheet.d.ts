import * as React from 'react';

export interface ShiftDetailItem {
  id: string;
  teamId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  assigneeUserId: string | null;
  note: string | null;
  updatedAt: string;
}

/**
 * Rota bottom sheet showing read-only shift details, with Delete / Edit shift for Owner and Manager only.
 */
export interface ShiftDetailSheetProps {
  shift: ShiftDetailItem | null;
  teamId: string;
  teamTimeZone: string;
  contextDayKey?: string;
  currentUserId?: string;
  assigneeEmail: string | null;
  canManage: boolean;
  onClose: () => void;
  onEdit: (shift: ShiftDetailItem) => void;
  onDeleted: (shiftId: string) => void;
  onNotFound: (message: string) => Promise<void>;
}

export declare function ShiftDetailSheet(props: ShiftDetailSheetProps): React.ReactElement | null;
