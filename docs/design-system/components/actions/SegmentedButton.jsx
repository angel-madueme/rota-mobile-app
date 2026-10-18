import React from 'react';
import { Icon } from '../core/Icon.jsx';
import { useInteraction, StateLayer } from '../core/StateLayer.jsx';

/** M3 segmented button. `multi` = multi-select (value is an array). 2–5 segments. */
export function SegmentedButton({ options, value, onChange, multi = false, density = 0, ariaLabel }) {
  const sel = (v) => multi ? (value || []).includes(v) : value === v;
  const pick = (v) => {
    if (!onChange) return;
    if (multi) { const cur = value || []; onChange(cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]); }
    else onChange(v);
  };
  return (
    <div role={multi ? 'group' : 'radiogroup'} aria-label={ariaLabel} style={{ display: 'flex', height: 40 - density * 4, width: '100%' }}>
      {options.map((o, i) => (
        <Segment key={o.value} o={o} first={i === 0} last={i === options.length - 1} selected={sel(o.value)} multi={multi} onClick={() => pick(o.value)} />
      ))}
    </div>
  );
}

function Segment({ o, first, last, selected, multi, onClick }) {
  const { hover, focus, pressed, handlers } = useInteraction(o.disabled);
  const fg = o.disabled ? 'color-mix(in srgb, var(--md-sys-color-on-surface) 38%, transparent)' : selected ? 'var(--md-sys-color-on-secondary-container)' : 'var(--md-sys-color-on-surface)';
  return (
    <button
      type="button" role={multi ? undefined : 'radio'} aria-checked={multi ? undefined : selected} aria-pressed={multi ? selected : undefined}
      disabled={o.disabled} onClick={onClick} {...handlers}
      style={{ position: 'relative', overflow: 'hidden', flex: '1 1 0', minWidth: 48, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
        padding: '0 12px', marginLeft: first ? 0 : -1, border: '1px solid var(--md-sys-color-outline)',
        borderRadius: (first ? '20px 0 0 20px' : last ? '0 20px 20px 0' : '0'),
        background: selected ? 'var(--md-sys-color-secondary-container)' : 'transparent', color: fg,
        font: '600 14px/20px var(--md-ref-typeface-brand)', letterSpacing: '0.1px', cursor: o.disabled ? 'default' : 'pointer',
        outline: focus ? '3px solid var(--md-sys-color-secondary)' : 'none', outlineOffset: -3, zIndex: focus ? 1 : 0 }}
    >
      {!o.disabled && <StateLayer color={fg} hover={hover} focus={focus} pressed={pressed} />}
      {selected ? <Icon name="check" size={18} /> : o.icon ? <Icon name={o.icon} size={18} /> : null}
      <span style={{ position: 'relative', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{o.label}</span>
    </button>
  );
}
