import * as React from 'react';

/**
 * Rota shift card plus ShiftBlock (calendar event) and StatCard.
 */
export interface ShiftCardProps {
  start: Date;
  end: Date;
  role: string;
  location?: string;
  assignee?: string;
  /** Shifts have no status. Omit for an assigned shift (no badge). */
  status?: 'unassigned'|'mine'|'swap-pending';
  pendingSwapState?: 'optimistic'|'pending'|null;
  note?: string;
  recurring?: boolean;
  onClick?: () => void;
  compact?: boolean;
  locale?: string;
  trailing?: React.ReactNode;
}

export declare function ShiftCard(props: ShiftCardProps): React.ReactElement | null;
