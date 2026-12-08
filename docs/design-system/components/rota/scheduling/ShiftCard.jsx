import React from 'react';
import { Icon } from '../../core/Icon.jsx';
import { Avatar } from '../../containment/Avatar.jsx';
import { StatusBadge, STATUS } from './StatusBadge.jsx';
import { TimeRange } from './WeekSelector.jsx';
import { useInteraction, StateLayer } from '../../core/StateLayer.jsx';

/**
 * Rota shift card. Shifts have no status: omit `status` for an assigned shift, or pass unassigned / mine.
 * Optional `pendingSwapState` ('optimistic' | 'pending') renders a stacked swap badge in the top-right badgeStack.
 * 4dp leading rail + badge (rail is supplementary; badge carries the meaning). Dashed outline = unassigned only.
 */
export function ShiftCard({ start, end, role, location, assignee, status, pendingSwapState = null, note, recurring = false, onClick, compact = false, locale = 'en-GB', trailing }) {
  const { hover, focus, pressed, handlers } = useInteraction(!onClick);
  const t = status ? STATUS[status].t : 'shift-assigned';
  const unassigned = status === 'unassigned';
  const Tag = onClick ? 'button' : 'div';
  const showTopBadges = !compact && (status === 'mine' || status === 'unassigned' || pendingSwapState);
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} {...handlers}
      style={{ position: 'relative', overflow: 'hidden', width: '100%', display: 'flex', gap: 12, padding: compact ? '12px 12px 12px 16px' : 16, textAlign: 'left', font: 'inherit',
        background: 'var(--rota-card-surface)', borderRadius: 16, cursor: onClick ? 'pointer' : 'default',
        border: unassigned ? '1px dashed var(--md-sys-color-outline)' : '1px solid var(--md-sys-color-outline-variant)', color: 'var(--md-sys-color-on-surface)',
        outline: focus ? '3px solid var(--md-sys-color-secondary)' : 'none', outlineOffset: 2 }}>
      {onClick && <StateLayer color="var(--md-sys-color-on-surface)" hover={hover} focus={focus} pressed={pressed} />}
      <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 4, background: 'var(--rota-' + t + '-accent)' }} />
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: compact ? 2 : 8 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', flex: 1, minWidth: 0 }}>
            <TimeRange start={start} end={end} locale={locale} size={compact ? 'small' : 'medium'} />
            {recurring && <Icon name="repeat" size={16} color="var(--md-sys-color-on-surface-variant)" label="Repeats weekly" />}
          </div>
          {showTopBadges && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
              {(status === 'mine' || status === 'unassigned') && <StatusBadge status={status} />}
              {pendingSwapState === 'optimistic' && <StatusBadge status="swap-pending" label="Swap requested" />}
              {pendingSwapState === 'pending' && <StatusBadge status="swap-pending" />}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)', minWidth: 0 }}>
          <span style={{ font: '600 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface)' }}>{role}</span>
          {location && <><span aria-hidden="true">·</span><span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}><Icon name="location_on" size={16} />{location}</span></>}
        </div>
        {!compact && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {assignee ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, font: '400 14px/20px var(--md-ref-typeface-brand)' }}><Avatar name={assignee} size={24} />{assignee}</span>
              : <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}><Icon name="person_add" size={20} />Unassigned</span>}
            {status === 'swap-pending' && !pendingSwapState && <><span style={{ flex: 1 }} /><StatusBadge status="swap-pending" /></>}
          </div>
        )}
        {note && !compact && <div style={{ display: 'flex', gap: 6, font: '400 12px/16px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}><Icon name="sticky_note_2" size={16} />{note}</div>}
      </div>
      {compact && status && <StatusBadge status={status} iconOnly />}
      {trailing}
    </Tag>
  );
}

/** Calendar shift event block — positioned in a day/week timeline. Height scales with duration (hourHeight dp per hour). */
export function ShiftBlock({ start, end, label, sub, status, dayStartHour = 6, hourHeight = 48, onClick, dragged = false, style }) {
  const t = status ? STATUS[status].t : 'shift-assigned';
  const top = (start.getHours() + start.getMinutes() / 60 - dayStartHour) * hourHeight;
  const h = ((end - start) / 3600000) * hourHeight;
  return (
    <button type="button" onClick={onClick} aria-label={label + ', ' + start.toTimeString().slice(0, 5) + ' to ' + end.toTimeString().slice(0, 5) + (status ? ', ' + STATUS[status].label : '')}
      style={{ position: 'absolute', top, height: h - 2, left: 2, right: 2, padding: '4px 6px', overflow: 'hidden', textAlign: 'left', cursor: 'pointer',
        borderRadius: 8, border: status === 'unassigned' ? '1px dashed var(--md-sys-color-outline)' : 'none', borderLeft: '3px solid var(--rota-' + t + '-accent)',
        background: 'var(--rota-' + t + '-bg)', color: 'var(--rota-' + t + '-fg)', boxShadow: dragged ? 'var(--md-sys-elevation-level4)' : 'none',
        transform: dragged ? 'scale(1.02)' : 'none', zIndex: dragged ? 2 : 1, ...style }}>
      <div style={{ font: '600 12px/16px var(--md-ref-typeface-brand)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</div>
      {h > 40 && <div style={{ font: '400 11px/14px var(--md-ref-typeface-brand)', fontVariantNumeric: 'tabular-nums', opacity: 0.9 }}>{sub || start.toTimeString().slice(0, 5) + '–' + end.toTimeString().slice(0, 5)}</div>}
    </button>
  );
}

/** Rota statistic card (dashboard metric). Headline Medium number, label, optional delta/trend. */
export function StatCard({ label, value, unit, delta, trend, icon, onClick }) {
  const tc = trend === 'up' ? 'var(--md-sys-color-text-success)' : trend === 'down' ? 'var(--md-sys-color-text-error)' : 'var(--md-sys-color-on-surface-variant)';
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick} type={onClick ? 'button' : undefined} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: 16, borderRadius: 16, background: 'var(--rota-card-surface)', border: '1px solid var(--md-sys-color-outline-variant)', textAlign: 'left', font: 'inherit', color: 'var(--md-sys-color-on-surface)', cursor: onClick ? 'pointer' : 'default', minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--md-sys-color-on-surface-variant)', font: '600 12px/16px var(--md-ref-typeface-brand)', letterSpacing: '0.5px' }}>
        {icon && <Icon name={icon} size={18} />}{label}
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
        <span style={{ font: '600 28px/36px var(--md-ref-typeface-brand)', fontVariantNumeric: 'tabular-nums' }}>{value}</span>
        {unit && <span style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>{unit}</span>}
      </div>
      {delta && <div style={{ display: 'flex', alignItems: 'center', gap: 4, font: '400 12px/16px var(--md-ref-typeface-brand)', color: tc }}>{trend && <Icon name={trend === 'up' ? 'trending_up' : trend === 'down' ? 'trending_down' : 'trending_flat'} size={16} />}{delta}</div>}
    </Tag>
  );
}
