import * as React from 'react';

/**
 * Rota status pill — the single source of status label, icon and colour.
 */
export interface StatusBadgeProps {
  status: 'unassigned'|'mine'|'swap-pending'|'swap-approved'|'swap-rejected'|'swap-cancelled'|'offline'|'syncing'|'pending-payment'|'active'|'past-due'|'restricted'|'owner'|'manager'|'staff'|'invited';
  label?: string;
  icon?: string;
  size?: 'small'|'medium';
  iconOnly?: boolean;
}

export declare function StatusBadge(props: StatusBadgeProps): React.ReactElement | null;
