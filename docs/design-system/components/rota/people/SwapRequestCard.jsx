import React from 'react';
import { Avatar } from '../../containment/Avatar.jsx';
import { Button } from '../../actions/Button.jsx';
import { StatusBadge } from '../scheduling/StatusBadge.jsx';

const STATUS_BADGE_MAP = {
  PENDING: 'swap-pending',
  APPROVED: 'swap-approved',
  REJECTED: 'swap-rejected',
  CANCELLED: 'swap-cancelled',
};

function fmtTime(d) {
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function fmtShortDate(d, locale) {
  return d
    .toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    .replace(/^([A-Za-z]+)\s/, '$1, ');
}

function fmtSwapShift(shift, locale) {
  const s = new Date(shift.startsAt);
  const e = new Date(shift.endsAt);
  const sameDay = s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth() && s.getDate() === e.getDate();
  return fmtShortDate(s, locale) + ' · ' + fmtTime(s) + ' - ' + fmtTime(e) + (sameDay ? '' : ' (ends next day)');
}

function fmtRequested(createdAt, locale) {
  const d = new Date(createdAt);
  if (Number.isNaN(d.getTime())) return 'Requested recently';
  return 'Requested ' + fmtShortDate(d, locale) + ' · ' + fmtTime(d);
}

/**
 * Rota single-shift swap request card (`SwapCard` in app).
 * Shows status badge (+ optional "Offered to you"), shift or "Shift no longer exists",
 * From/To 24dp Avatars with emails ("Former team member" fallback), requested time, and direct actions.
 */
export function SwapRequestCard({
  id,
  status = 'PENDING',
  shift = null,
  requesterUserId,
  targetUserId,
  requesterEmail = 'Former team member',
  targetEmail = 'Former team member',
  createdAt,
  currentUserId = null,
  canManage = false,
  activeAction = null,
  onApprove,
  onReject,
  onCancel,
  locale = 'en-GB',
}) {
  const pending = status === 'PENDING';
  const offeredToMe = Boolean(currentUserId && currentUserId === targetUserId);
  const showManagerActions = canManage && pending;
  const showRequesterCancel = Boolean(currentUserId && currentUserId === requesterUserId && pending);
  const showActions = showManagerActions || showRequesterCancel;
  const busy = activeAction != null;
  const badgeStatus = STATUS_BADGE_MAP[status] || 'swap-pending';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 16, borderRadius: 16, background: 'var(--rota-card-surface)', border: '1px solid var(--md-sys-color-outline-variant)', color: 'var(--md-sys-color-on-surface)' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <StatusBadge status={badgeStatus} size="small" />
        {offeredToMe && <StatusBadge status="mine" label="Offered to you" size="small" />}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {shift ? (
          <>
            <div style={{ font: '600 16px/24px var(--md-ref-typeface-brand)', letterSpacing: '0.15px', color: 'var(--md-sys-color-on-surface)' }}>{shift.title}</div>
            <div style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', fontVariantNumeric: 'tabular-nums', color: 'var(--md-sys-color-on-surface-variant)' }}>{fmtSwapShift(shift, locale)}</div>
          </>
        ) : (
          <div style={{ font: '600 16px/24px var(--md-ref-typeface-brand)', letterSpacing: '0.15px', color: 'var(--md-sys-color-on-surface-variant)' }}>Shift no longer exists</div>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderRadius: 12, background: 'var(--md-sys-color-surface-container-low)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span style={{ font: '600 12px/16px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>From:</span>
          <Avatar name={requesterEmail} size={24} />
          <span style={{ flex: 1, minWidth: 0, font: '400 14px/20px var(--md-ref-typeface-brand)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{requesterEmail}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span style={{ font: '600 12px/16px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>To:</span>
          <Avatar name={targetEmail} size={24} />
          <span style={{ flex: 1, minWidth: 0, font: '400 14px/20px var(--md-ref-typeface-brand)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{targetEmail}</span>
        </div>
      </div>

      <div style={{ font: '400 12px/16px var(--md-ref-typeface-brand)', fontVariantNumeric: 'tabular-nums', color: 'var(--md-sys-color-on-surface-variant)' }}>
        {fmtRequested(createdAt, locale)}
      </div>

      {showActions && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 4 }}>
          {showManagerActions && (
            <>
              <div style={{ flex: 1 }}><Button variant="outlined" destructive size="medium" fullWidth loading={activeAction === 'reject'} disabled={busy} onClick={() => onReject && onReject(id)}>Reject</Button></div>
              <div style={{ flex: 1 }}><Button variant="filled" size="medium" fullWidth loading={activeAction === 'approve'} disabled={busy} onClick={() => onApprove && onApprove(id)}>Approve</Button></div>
            </>
          )}
          {showRequesterCancel && (
            <div style={{ flex: 1 }}><Button variant="outlined" destructive size="medium" fullWidth loading={activeAction === 'cancel'} disabled={busy} onClick={() => onCancel && onCancel(id)}>Cancel</Button></div>
          )}
        </div>
      )}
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
