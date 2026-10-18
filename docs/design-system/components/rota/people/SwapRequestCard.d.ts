import * as React from 'react';

/**
 * Rota shift-swap request card plus EmployeeRow and TeamInviteCard.
 * @startingPoint section="Team" subtitle="Swaps, staff rows, invites" viewport="700x620"
 */
export interface SwapRequestCardProps {
  from: string;
  to: string;
  fromShift: { start: Date; end: Date; role: string };
  toShift?: { start: Date; end: Date; role: string };
  reason?: string;
  status?: 'swap-pending'|'swap-approved'|'swap-rejected'|'swap-cancelled';
  direction?: 'incoming'|'outgoing';
  onApprove?: () => void;
  onDecline?: () => void;
  onCancel?: () => void;
  locale?: string;
  history?: boolean;
}

export declare function SwapRequestCard(props: SwapRequestCardProps): React.ReactElement | null;
