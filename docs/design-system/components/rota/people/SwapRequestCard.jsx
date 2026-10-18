import React from 'react';
import { Icon } from '../../core/Icon.jsx';
import { Avatar } from '../../containment/Avatar.jsx';
import { Button } from '../../actions/Button.jsx';
import { StatusBadge } from '../scheduling/StatusBadge.jsx';

const fmtShift = (s, locale) => s.start.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + s.start.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) + '–' + s.end.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

/**
 * Rota shift swap request. direction: incoming (manager/colleague acts) · outgoing (requester tracks).
 * status: swap-pending · swap-approved · swap-rejected · swap-cancelled (by the requester).
 */
export function SwapRequestCard({ from, to, fromShift, toShift, reason, status = 'swap-pending', direction = 'incoming', onApprove, onDecline, onCancel, locale = 'en-GB', history = false }) {
  const pending = status === 'swap-pending';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: history ? 8 : 12, padding: 16, borderRadius: 16, background: 'var(--rota-card-surface)', border: '1px solid var(--md-sys-color-outline-variant)', color: 'var(--md-sys-color-on-surface)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ display: 'flex' }}><Avatar name={from} size={32} /><Avatar name={to} size={32} style={{ marginLeft: -8, boxShadow: '0 0 0 2px var(--rota-card-surface)', borderRadius: 16 }} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ font: '600 16px/24px var(--md-ref-typeface-brand)', letterSpacing: '0.15px' }}>{direction === 'incoming' ? from + ' wants to swap' : 'Swap with ' + to}</div>
        </div>
        <StatusBadge status={status} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 8, padding: 12, borderRadius: 8, background: 'var(--md-sys-color-surface-container-low)' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ font: '600 11px/16px var(--md-ref-typeface-brand)', letterSpacing: '0.5px', color: 'var(--md-sys-color-on-surface-variant)', textTransform: 'uppercase' }}>{from}</div>
          <div style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', fontVariantNumeric: 'tabular-nums' }}>{fmtShift(fromShift, locale)}</div>
          <div style={{ font: '400 12px/16px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>{fromShift.role}</div>
        </div>
        <Icon name="swap_horiz" color="var(--md-sys-color-on-surface-variant)" label="swaps with" />
        <div style={{ minWidth: 0 }}>
          <div style={{ font: '600 11px/16px var(--md-ref-typeface-brand)', letterSpacing: '0.5px', color: 'var(--md-sys-color-on-surface-variant)', textTransform: 'uppercase' }}>{to}</div>
          {toShift ? <>
            <div style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', fontVariantNumeric: 'tabular-nums' }}>{fmtShift(toShift, locale)}</div>
            <div style={{ font: '400 12px/16px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>{toShift.role}</div>
          </> : <div style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>Takes the shift</div>}
        </div>
      </div>
      {reason && !history && <div style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>“{reason}”</div>}
      {pending && !history && direction === 'incoming' && (onApprove || onDecline) && (
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <Button variant="outlined" onClick={onDecline}>Decline request</Button>
          <Button variant="filled" leadingIcon="check" onClick={onApprove}>Approve swap</Button>
        </div>
      )}
      {pending && !history && direction === 'outgoing' && onCancel && <div style={{ display: 'flex', justifyContent: 'flex-end' }}><Button variant="text" onClick={onCancel}>Cancel request</Button></div>}
    </div>
  );
}

/**
 * Rota team member row: avatar (+availability), name, role badge, location, hours this week.
 * invite: 'pending' shows the invitation state with resend.
 */
export function EmployeeRow({ name, jobTitle, role = 'staff', location, hours, availability, invite, onClick, onResend, divider = true, selected = false }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 16, minHeight: 72, padding: '8px 16px', border: 'none', textAlign: 'left', font: 'inherit',
      borderBottom: divider ? '1px solid var(--md-sys-color-outline-variant)' : 'none', background: selected ? 'var(--md-sys-color-secondary-container)' : 'transparent', color: 'var(--md-sys-color-on-surface)', cursor: onClick ? 'pointer' : 'default' }}>
      <Avatar name={name} availability={invite ? undefined : availability} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ font: '400 16px/24px var(--md-ref-typeface-brand)', letterSpacing: '0.5px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
          {(role === 'owner' || role === 'manager') && <StatusBadge status={role} />}
        </div>
        <div style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {invite ? 'Invitation sent · ' + invite : [jobTitle, location].filter(Boolean).join(' · ')}
        </div>
      </div>
      {invite ? (onResend ? <Button variant="text" size="small" onClick={(e) => { e.stopPropagation(); onResend(); }}>Resend</Button> : <StatusBadge status="invited" />)
        : hours != null && <span style={{ textAlign: 'right' }}>
          <span style={{ display: 'block', font: '600 14px/20px var(--md-ref-typeface-brand)', fontVariantNumeric: 'tabular-nums' }}>{hours}h</span>
          <span style={{ display: 'block', font: '400 11px/16px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>this week</span>
        </span>}
    </Tag>
  );
}

/** Rota team invitation card — prompts to invite with seat cost context. */
export function TeamInviteCard({ seatPrice = '$3.00', onInvite, seatsFree = 0 }) {
  return (
    <div style={{ display: 'flex', gap: 16, padding: 16, borderRadius: 16, background: 'var(--md-sys-color-primary-container)', color: 'var(--md-sys-color-on-primary-container)', alignItems: 'flex-start' }}>
      <span style={{ width: 40, height: 40, borderRadius: 20, background: 'var(--md-sys-color-surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}><Icon name="group_add" color="var(--md-sys-color-text-primary-accessible)" /></span>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ font: '600 16px/24px var(--md-ref-typeface-brand)' }}>Invite your team</div>
        <div style={{ font: '400 14px/20px var(--md-ref-typeface-brand)' }}>{seatsFree > 0 ? seatsFree + ' unused seat' + (seatsFree > 1 ? 's' : '') + ' on your plan.' : 'All included seats are in use. Each extra seat is ' + seatPrice + ' a month.'}</div>
        <div style={{ marginTop: 8 }}><Button variant="filled" leadingIcon="send" onClick={onInvite}>Send invites</Button></div>
      </div>
    </div>
  );
}
