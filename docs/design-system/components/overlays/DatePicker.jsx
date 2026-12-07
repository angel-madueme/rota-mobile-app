import React from 'react';
import { Icon } from '../core/Icon.jsx';
import { IconButton } from '../actions/IconButton.jsx';
import { Button } from '../actions/Button.jsx';

const sameDay = (a, b) => a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/**
 * M3 date picker (docked/modal calendar grid). Single date or range (`range` + value [start,end]).
 * weekStart: 0 Sunday · 1 Monday (locale preference). `marked` = dates with shifts (dot indicator, Rota extension).
 */
export function DatePicker({ value, onChange, range = false, weekStart = 1, today = new Date(), marked = [], locale = 'en-GB', onCancel, onConfirm, headline }) {
  const init = Array.isArray(value) ? value[0] : value;
  const [view, setView] = React.useState(new Date((init || today).getFullYear(), (init || today).getMonth(), 1));
  const y = view.getFullYear(), m = view.getMonth();
  const days = new Date(y, m + 1, 0).getDate();
  const lead = (new Date(y, m, 1).getDay() - weekStart + 7) % 7;
  const cells = Array.from({ length: lead }, () => null).concat(Array.from({ length: days }, (_, i) => new Date(y, m, i + 1)));
  const wd = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 7 + ((i + weekStart) % 7)).toLocaleDateString(locale, { weekday: 'narrow' }));
  const [s, e] = range ? (value || []) : [value, null];
  const pick = (d) => {
    if (!onChange) return;
    if (!range) return onChange(d);
    if (!s || (s && e) || d < s) return onChange([d, null]);
    onChange([s, d]);
  };
  const fmtHeader = (d) => d ? d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^([A-Za-z]+)\s/, '$1, ') : '-';
  const fmtRange = (d) => d ? d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' }).replace(/^([A-Za-z]+)\s/, '$1, ') : '-';
  const fmtCellLabel = (d) => d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(/^([A-Za-z]+)\s/, '$1, ');
  return (
    <div style={{ width: 328, maxWidth: '100%', background: 'var(--md-sys-color-surface-container-high)', borderRadius: 28, overflow: 'hidden', color: 'var(--md-sys-color-on-surface)' }}>
      <div style={{ padding: '16px 24px 12px', borderBottom: '1px solid var(--md-sys-color-outline-variant)' }}>
        <div style={{ font: '600 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>{headline || (range ? 'Select dates' : 'Select date')}</div>
        <div style={{ font: '600 28px/36px var(--md-ref-typeface-brand)', marginTop: 20 }}>{range ? fmtRange(s) + ' - ' + fmtRange(e) : fmtHeader(s)}</div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', padding: '4px 12px 0 16px' }}>
        <button type="button" style={{ display: 'flex', alignItems: 'center', gap: 4, height: 40, padding: '0 8px', border: 'none', background: 'transparent', color: 'var(--md-sys-color-on-surface-variant)', font: '600 14px/20px var(--md-ref-typeface-brand)', borderRadius: 20, cursor: 'pointer' }}>
          {view.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}<Icon name="arrow_drop_down" size={18} />
        </button>
        <span style={{ flex: 1 }} />
        <IconButton icon="chevron_left" label="Previous month" onClick={() => setView(new Date(y, m - 1, 1))} />
        <IconButton icon="chevron_right" label="Next month" onClick={() => setView(new Date(y, m + 1, 1))} />
      </div>
      <div role="grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', padding: '0 12px 8px', rowGap: 4 }}>
        {wd.map((w, i) => <div key={'w' + i} style={{ height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', font: '400 14px/20px var(--md-ref-typeface-brand)' }}>{w}</div>)}
        {cells.map((d, i) => {
          if (!d) return <span key={i} />;
          const selS = sameDay(d, s), selE = sameDay(d, e), sel = selS || selE;
          const inR = range && s && e && d > s && d < e;
          const isT = sameDay(d, today);
          const mk = marked.some((x) => sameDay(x, d));
          return (
            <div key={i} style={{ position: 'relative', height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: inR || (range && e && selS) || (range && selE) ? 'var(--md-sys-color-secondary-container)' : 'transparent',
              borderRadius: range && selS && e ? '20px 0 0 20px' : range && selE ? '0 20px 20px 0' : 0 }}>
              <button type="button" role="gridcell" aria-selected={sel} aria-current={isT ? 'date' : undefined} onClick={() => pick(d)} aria-label={fmtCellLabel(d)}
                style={{ position: 'relative', width: 40, height: 40, borderRadius: 20, cursor: 'pointer', fontVariantNumeric: 'tabular-nums',
                  border: isT && !sel ? '1px solid var(--md-sys-color-text-primary-accessible)' : 'none',
                  background: sel ? 'var(--rota-button-filled-bg-accessible)' : 'transparent',
                  color: sel ? 'var(--md-sys-color-on-primary)' : isT ? 'var(--md-sys-color-text-primary-accessible)' : 'var(--md-sys-color-on-surface)',
                  font: (sel || isT ? '600' : '400') + ' 14px/20px var(--md-ref-typeface-brand)' }}>
                {d.getDate()}
                {mk && <span style={{ position: 'absolute', bottom: 5, left: '50%', marginLeft: -2, width: 4, height: 4, borderRadius: 2, background: sel ? 'var(--md-sys-color-on-primary)' : 'var(--md-sys-color-text-primary-accessible)' }} />}
              </button>
            </div>
          );
        })}
      </div>
      {(onCancel || onConfirm) && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '8px 12px 12px' }}>
          <Button variant="text" onClick={onCancel}>Cancel</Button>
          <Button variant="text" onClick={onConfirm}>OK</Button>
        </div>
      )}
    </div>
  );
}

/** M3 time picker — input mode (keyboard-first, best for shift times). 24h or 12h with AM/PM segmented toggle. */
export function TimePicker({ hours = 9, minutes = 0, onChange, use24h = true, headline = 'Enter time', onCancel, onConfirm }) {
  const [focus, setFocus] = React.useState(null);
  const pm = hours >= 12;
  const dispH = use24h ? hours : ((hours + 11) % 12) + 1;
  const box = (v, k, max) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <input value={String(v).padStart(2, '0')} inputMode="numeric" aria-label={k === 'h' ? 'Hour' : 'Minute'} onFocus={() => setFocus(k)} onBlur={() => setFocus(null)}
        onChange={(e) => { let n = parseInt(e.target.value.replace(/\D/g, '').slice(-2) || '0', 10); n = Math.min(max, n);
          if (!onChange) return; if (k === 'h') onChange(use24h ? n : (n % 12) + (pm ? 12 : 0), minutes); else onChange(hours, n); }}
        style={{ width: 96, height: 72, textAlign: 'center', borderRadius: 8, border: 'none', outline: 'none', fontVariantNumeric: 'tabular-nums',
          background: focus === k ? 'var(--md-sys-color-primary-container)' : 'var(--md-sys-color-surface-container-highest)',
          color: focus === k ? 'var(--md-sys-color-on-primary-container)' : 'var(--md-sys-color-on-surface)',
          boxShadow: focus === k ? 'inset 0 0 0 2px var(--md-sys-color-text-primary-accessible)' : 'none', font: '400 45px/52px var(--md-ref-typeface-brand)' }} />
      <span style={{ font: '400 12px/16px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>{k === 'h' ? 'Hour' : 'Minute'}</span>
    </div>
  );
  return (
    <div style={{ width: 'fit-content', padding: 24, background: 'var(--md-sys-color-surface-container-high)', borderRadius: 28, color: 'var(--md-sys-color-on-surface)' }}>
      <div style={{ font: '600 12px/16px var(--md-ref-typeface-brand)', letterSpacing: '0.5px', color: 'var(--md-sys-color-on-surface-variant)', marginBottom: 20 }}>{headline}</div>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        {box(dispH, 'h', use24h ? 23 : 12)}
        <span style={{ font: '400 45px/72px var(--md-ref-typeface-brand)', width: 20, textAlign: 'center' }}>:</span>
        {box(minutes, 'm', 59)}
        {!use24h && (
          <div role="radiogroup" aria-label="AM or PM" style={{ display: 'flex', flexDirection: 'column', width: 52, height: 72, marginLeft: 4, border: '1px solid var(--md-sys-color-outline)', borderRadius: 8, overflow: 'hidden' }}>
            {['AM', 'PM'].map((p, i) => { const a = (p === 'PM') === pm; return (
              <button key={p} type="button" role="radio" aria-checked={a} onClick={() => onChange && onChange(p === 'PM' ? (hours % 12) + 12 : hours % 12, minutes)}
                style={{ flex: 1, border: 'none', borderTop: i ? '1px solid var(--md-sys-color-outline)' : 'none', cursor: 'pointer',
                  background: a ? 'var(--md-sys-color-tertiary-container)' : 'transparent', color: a ? 'var(--md-sys-color-on-tertiary-container)' : 'var(--md-sys-color-on-surface-variant)', font: '600 14px/20px var(--md-ref-typeface-brand)' }}>{p}</button>
            ); })}
          </div>
        )}
      </div>
      {(onCancel || onConfirm) && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
          <Button variant="text" onClick={onCancel}>Cancel</Button>
          <Button variant="text" onClick={onConfirm}>OK</Button>
        </div>
      )}
    </div>
  );
}
