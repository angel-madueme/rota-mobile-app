import React from 'react';
import { Icon } from '../../core/Icon.jsx';

/** Single source of truth for product statuses: label + icon + colour family. */
export const STATUS = {
  unassigned: { label: 'Unassigned', icon: 'person_off', t: 'shift-unassigned' },
  mine: { label: 'Your shift', icon: 'person', t: 'shift-mine' },
  'swap-pending': { label: 'Awaiting approval', icon: 'hourglass_top', t: 'swap-pending' },
  'swap-approved': { label: 'Approved', icon: 'check_circle', t: 'swap-approved' },
  'swap-rejected': { label: 'Declined', icon: 'cancel', t: 'swap-rejected' },
  'swap-cancelled': { label: 'Cancelled', icon: 'undo', t: 'swap-cancelled' },
  offline: { label: 'Offline', icon: 'cloud_off', t: 'offline' },
  syncing: { label: 'Syncing', icon: 'sync', t: 'syncing' },
  'pending-payment': { label: 'Pending payment', icon: 'hourglass_top', t: 'subscription-pending-payment' },
  active: { label: 'Active', icon: 'check_circle', t: 'subscription-active' },
  'past-due': { label: 'Payment due', icon: 'warning', t: 'subscription-past-due' },
  restricted: { label: 'Restricted', icon: 'block', t: 'subscription-restricted' },
  owner: { label: 'Owner', icon: 'verified_user', t: 'role-owner' },
  manager: { label: 'Manager', icon: 'shield_person', t: 'role-manager' },
  staff: { label: 'Staff', icon: 'badge', t: 'role-staff' },
  invited: { label: 'Invite sent', icon: 'mail', t: 'swap-pending' },
};

/** Rota status badge (pill). Always icon + text — never colour alone. size: small (24dp) · medium (28dp). */
export function StatusBadge({ status, label, icon, size = 'small', iconOnly = false }) {
  const s = STATUS[status] || STATUS.unassigned;
  const h = size === 'medium' ? 28 : 24;
  return (
    <span role="status" aria-label={iconOnly ? (label || s.label) : undefined} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: h, padding: iconOnly ? 0 : '0 10px 0 6px', width: iconOnly ? h : undefined, justifyContent: 'center',
      borderRadius: h / 2, background: 'var(--rota-' + s.t + '-bg)', color: 'var(--rota-' + s.t + '-fg)', flex: 'none', whiteSpace: 'nowrap',
      font: '600 12px/16px var(--md-ref-typeface-brand)', letterSpacing: '0.4px' }}>
      <Icon name={icon || s.icon} size={16} fill={status !== 'syncing'} />
      {!iconOnly && (label || s.label)}
    </span>
  );
}
