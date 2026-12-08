import * as React from 'react';
import type { ShiftDetailItem } from './ShiftDetailSheet';

export interface RequestSwapMember {
  userId: string;
  user: {
    id: string;
    email: string;
  };
}

/**
 * Rota modal bottom sheet for choosing a teammate to swap a shift with and sending a swap request.
 */
export interface RequestSwapSheetProps {
  open: boolean;
  shift: ShiftDetailItem | null;
  teamTimeZone: string;
  currentUserId?: string;
  members: readonly RequestSwapMember[];
  submitting?: boolean;
  onClose: () => void;
  onConfirm: (targetUserId: string) => void;
}

export declare function RequestSwapSheet(props: RequestSwapSheetProps): React.ReactElement | null;
