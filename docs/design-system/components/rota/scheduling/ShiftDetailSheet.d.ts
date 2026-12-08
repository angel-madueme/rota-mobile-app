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

export interface ShiftDetailPendingSwap {
  id: string;
  targetUserId: string;
  isOptimistic?: boolean;
}

/**
 * Rota bottom sheet showing read-only shift details, optional pending swap summary,
 * "Request swap" action for the current assignee on future shifts, and Delete / Edit shift for Owner and Manager.
 */
export interface ShiftDetailSheetProps {
  shift: ShiftDetailItem | null;
  teamId: string;
  teamTimeZone: string;
  contextDayKey?: string;
  currentUserId?: string;
  assigneeEmail: string | null;
  canManage: boolean;
  pendingSwap?: ShiftDetailPendingSwap | null;
  swapTargetEmail?: string | null;
  onClose: () => void;
  onEdit: (shift: ShiftDetailItem) => void;
  onRequestSwap?: (shift: ShiftDetailItem) => void;
  onDeleted: (shiftId: string) => void;
  onNotFound: (message: string) => Promise<void>;
}

export declare function ShiftDetailSheet(props: ShiftDetailSheetProps): React.ReactElement | null;
