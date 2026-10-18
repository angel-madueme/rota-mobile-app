import React from 'react';

/** M3 slider. Pass `value` as a number (single) or [min,max] (range). `step` + `ticks` for discrete. */
export function Slider({ value, onChange, min = 0, max = 100, step = 1, ticks = false, disabled = false, label = 'Slider', format = (v) => v, showValue = true }) {
  const ref = React.useRef(null);
  const [drag, setDrag] = React.useState(-1);
  const range = Array.isArray(value);
  const vals = range ? value : [value];
  const pct = (v) => ((v - min) / (max - min)) * 100;
  const c = disabled ? 'color-mix(in srgb, var(--md-sys-color-on-surface) 38%, transparent)' : 'var(--md-sys-color-text-primary-accessible)';
  const inactive = disabled ? 'color-mix(in srgb, var(--md-sys-color-on-surface) 12%, transparent)' : 'var(--md-sys-color-secondary-container)';
  const fromX = (x) => { const r = ref.current.getBoundingClientRect(); let v = min + Math.min(1, Math.max(0, (x - r.left) / r.width)) * (max - min); v = Math.round(v / step) * step; return Math.min(max, Math.max(min, +v.toFixed(4))); };
  const emit = (i, v) => { if (!onChange) return; if (!range) return onChange(v); const n = vals.slice(); n[i] = v; if (n[0] > n[1]) return; onChange(n); };
  const down = (e) => { if (disabled) return; const v = fromX(e.clientX); const i = range ? (Math.abs(v - vals[0]) <= Math.abs(v - vals[1]) ? 0 : 1) : 0; setDrag(i); emit(i, v); e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e) => { if (drag < 0) return; emit(drag, fromX(e.clientX)); };
  const lo = range ? pct(vals[0]) : 0, hi = pct(vals[range ? 1 : 0]);
  const tickN = ticks ? Math.round((max - min) / step) : 0;
  return (
    <div ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={() => setDrag(-1)}
      style={{ position: 'relative', height: 48, touchAction: 'none', cursor: disabled ? 'default' : 'pointer', margin: '0 10px' }}>
      <div style={{ position: 'absolute', top: 22, left: 0, right: 0, height: 4, borderRadius: 2, background: inactive }} />
      <div style={{ position: 'absolute', top: 22, left: lo + '%', width: hi - lo + '%', height: 4, borderRadius: 2, background: c }} />
      {Array.from({ length: tickN + 1 }, (_, i) => { const p = (i / tickN) * 100; const inR = p >= lo && p <= hi; return <span key={i} style={{ position: 'absolute', top: 23, left: p + '%', width: 2, height: 2, marginLeft: -1, borderRadius: 1, background: inR ? 'var(--md-sys-color-on-primary)' : 'var(--md-sys-color-on-surface-variant)' }} />; })}
      {vals.map((v, i) => (
        <div key={i} role="slider" tabIndex={disabled ? -1 : 0} aria-label={range ? label + (i ? ' maximum' : ' minimum') : label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={v} aria-valuetext={String(format(v))}
          onKeyDown={(e) => { const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? step : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -step : 0; if (d) { e.preventDefault(); emit(i, Math.min(max, Math.max(min, v + d))); } }}
          style={{ position: 'absolute', top: 14, left: pct(v) + '%', width: 20, height: 20, marginLeft: -10, borderRadius: 10, background: c, boxShadow: 'var(--md-sys-elevation-level1)', outline: 'none' }}>
          {showValue && drag === i && (
            <span style={{ position: 'absolute', bottom: 28, left: '50%', transform: 'translateX(-50%)', minWidth: 28, height: 28, padding: '0 8px', borderRadius: 14,
              background: 'var(--md-sys-color-inverse-surface)', color: 'var(--md-sys-color-inverse-on-surface)', font: '600 12px/28px var(--md-ref-typeface-brand)', textAlign: 'center', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{format(v)}</span>
          )}
        </div>
      ))}
    </div>
  );
}
