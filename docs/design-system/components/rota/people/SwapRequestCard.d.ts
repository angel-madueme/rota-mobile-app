import * as React from 'react';

export type SwapCardStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface SwapCardShiftSummary {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
}

/**
 * Rota shift swap request card (`SwapCard` in the app) plus EmployeeRow and TeamInviteCard.
 */
export interface SwapRequestCardProps {
  id: string;
  status: SwapCardStatus;
  shift: SwapCardShiftSummary | null;
  requesterUserId: string;
  targetUserId: string;
  requesterEmail: string;
  targetEmail: string;
  createdAt: string;
  teamTimeZone: string;
  currentUserId: string | null;
  canManage: boolean;
  activeAction?: 'approve' | 'reject' | 'cancel' | null;
  onApprove?: (swapId: string) => void;
  onReject?: (swapId: string) => void;
  onCancel?: (swapId: string) => void;
}

export declare function SwapRequestCard(props: SwapRequestCardProps): React.ReactElement | null;
