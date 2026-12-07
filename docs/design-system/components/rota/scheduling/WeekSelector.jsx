import React from 'react';
import { Icon } from '../../core/Icon.jsx';
import { IconButton } from '../../actions/IconButton.jsx';

const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/**
 * Rota weekly schedule header: week range + prev/next + day selector strip.
 * counts: { 'YYYY-MM-DD': n } shift count per day (dots).
 */
export function WeekSelector({ weekStart, selected, onSelect, onPrev, onNext, today = new Date(), counts = {}, locale = 'en-GB', status }) {
  const days = Array.from({ length: 7 }, (_, i) => new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i));
  const end = days[6];
  const key = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const range = weekStart.toLocaleDateString(locale, { day: 'numeric', month: 'short' }) + ' - ' + end.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  return (
    <div style={{ background: 'var(--md-sys-color-surface)', paddingBottom: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', padding: '0 4px 0 16px', height: 48 }}>
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ font: '600 16px/24px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface)', fontVariantNumeric: 'tabular-nums' }}>{range}</span>
          {status}
        </div>
        <IconButton icon="chevron_left" label="Previous week" onClick={onPrev} />
        <IconButton icon="chevron_right" label="Next week" onClick={onNext} />
      </div>
      <div role="tablist" aria-label="Days" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4, padding: '0 12px' }}>
        {days.map((d) => {
          const sel = selected && same(d, selected), isT = same(d, today);
          const n = counts[key(d)] || 0;
          return (
            <button key={key(d)} role="tab" aria-selected={!!sel} type="button" onClick={() => onSelect && onSelect(d)}
              aria-label={d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^([A-Za-z]+)\s/, '$1, ') + (n ? ', ' + n + ' shifts' : ', no shifts') + (isT ? ', today' : '')}
              style={{ height: 68, minWidth: 0, border: 'none', borderRadius: 16, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2,
                background: sel ? 'var(--rota-button-filled-bg-accessible)' : isT ? 'var(--md-sys-color-primary-container)' : 'transparent',
                color: sel ? 'var(--md-sys-color-on-primary)' : isT ? 'var(--md-sys-color-on-primary-container)' : 'var(--md-sys-color-on-surface)' }}>
              <span style={{ font: '600 11px/16px var(--md-ref-typeface-brand)', letterSpacing: '0.5px', textTransform: 'uppercase', opacity: sel ? 1 : 0.8 }}>{d.toLocaleDateString(locale, { weekday: 'short' })}</span>
              <span style={{ font: '600 18px/24px var(--md-ref-typeface-brand)', fontVariantNumeric: 'tabular-nums' }}>{d.getDate()}</span>
              <span style={{ display: 'flex', gap: 2, height: 6, alignItems: 'center' }}>
                {Array.from({ length: Math.min(3, n) }, (_, i) => <span key={i} style={{ width: 4, height: 4, borderRadius: 2, background: sel ? 'var(--md-sys-color-on-primary)' : 'var(--md-sys-color-text-primary-accessible)' }} />)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Formats a shift time range with tabular numerals + duration. Locale-aware, 24h by default. */
export function TimeRange({ start, end, locale = 'en-GB', hour12 = false, showDuration = true, size = 'medium' }) {
  const f = (d) => d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12 });
  const mins = Math.round((end - start) / 60000);
  const dur = Math.floor(mins / 60) + 'h' + (mins % 60 ? ' ' + (mins % 60) + 'm' : '');
  const fs = size === 'large' ? '600 22px/28px' : size === 'small' ? '600 14px/20px' : '600 16px/24px';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 8, fontVariantNumeric: 'tabular-nums' }}>
      <span style={{ font: fs + ' var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface)' }}>{f(start)} - {f(end)}</span>
      {showDuration && <span style={{ font: '400 12px/16px var(--md-ref-typeface-brand)', letterSpacing: '0.4px', color: 'var(--md-sys-color-on-surface-variant)' }}>{dur}</span>}
    </span>
  );
}
