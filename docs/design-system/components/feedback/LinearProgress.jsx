import React from 'react';

/** M3 linear progress. Omit `value` for indeterminate. 4dp track, 4dp gap + stop indicator (current M3). */
export function LinearProgress({ value, label = 'Loading', style }) {
  const det = typeof value === 'number';
  const p = det ? Math.max(0, Math.min(1, value)) : 0;
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={det ? 0 : undefined} aria-valuemax={det ? 100 : undefined} aria-valuenow={det ? Math.round(p * 100) : undefined}
      style={{ position: 'relative', height: 4, width: '100%', overflow: 'hidden', ...style }}>
      {det ? (
        <>
          <span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: p * 100 + '%', borderRadius: 2, background: 'var(--md-sys-color-text-primary-accessible)', transition: 'width var(--md-sys-motion-duration-medium2) var(--md-sys-motion-easing-standard)' }} />
          <span style={{ position: 'absolute', left: 'calc(' + p * 100 + '% + 4px)', right: 0, top: 0, bottom: 0, borderRadius: 2, background: 'var(--md-sys-color-secondary-container)' }} />
          <span style={{ position: 'absolute', right: 0, top: 0, width: 4, height: 4, borderRadius: 2, background: 'var(--md-sys-color-text-primary-accessible)' }} />
        </>
      ) : (
        <>
          <span style={{ position: 'absolute', inset: 0, borderRadius: 2, background: 'var(--md-sys-color-secondary-container)' }} />
          <span style={{ position: 'absolute', top: 0, bottom: 0, borderRadius: 2, background: 'var(--md-sys-color-text-primary-accessible)', animation: 'rota-indeterminate 1.6s var(--md-sys-motion-easing-standard) infinite' }} />
        </>
      )}
    </div>
  );
}

/** M3 circular progress. 48dp default (40dp active area + 4dp track). Omit `value` for indeterminate. */
export function CircularProgress({ value, size = 40, stroke = 4, label = 'Loading', color = 'var(--md-sys-color-text-primary-accessible)' }) {
  const det = typeof value === 'number';
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const p = det ? Math.max(0, Math.min(1, value)) : 0.3;
  return (
    <span role="progressbar" aria-label={label} aria-valuenow={det ? Math.round(p * 100) : undefined} aria-valuemin={det ? 0 : undefined} aria-valuemax={det ? 100 : undefined}
      style={{ display: 'inline-flex', width: size, height: size, flex: 'none', animation: det ? 'none' : 'rota-spin 1.2s linear infinite' }}>
      <svg width={size} height={size} viewBox={'0 0 ' + size + ' ' + size} style={{ transform: 'rotate(-90deg)' }}>
        {det && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--md-sys-color-secondary-container)" strokeWidth={stroke} />}
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - p)} />
      </svg>
    </span>
  );
}
