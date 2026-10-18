import React from 'react';

const TONES = [
  ['var(--md-sys-color-primary-container)', 'var(--md-sys-color-on-primary-container)'],
  ['var(--md-sys-color-secondary-container)', 'var(--md-sys-color-on-secondary-container)'],
  ['var(--md-sys-color-success-container)', 'var(--md-sys-color-on-success-container)'],
  ['var(--md-sys-color-warning-container)', 'var(--md-sys-color-on-warning-container)'],
  ['var(--md-sys-color-info-container)', 'var(--md-sys-color-on-info-container)'],
  ['var(--md-sys-color-tertiary-container)', 'var(--md-sys-color-on-tertiary-container)'],
];
const AV = { available: 'var(--md-sys-color-success)', busy: 'var(--md-sys-color-warning)', off: 'var(--md-sys-color-outline)', unavailable: 'var(--md-sys-color-error)' };

/** Employee avatar: photo or initials (tone derived from name). Optional availability dot. Sizes 24 · 32 · 40 · 56. */
export function Avatar({ name = '', src, size = 40, availability, style }) {
  const initials = name.split(' ').filter(Boolean).slice(0, 2).map((s) => s[0].toUpperCase()).join('');
  const t = TONES[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % TONES.length];
  const dot = Math.max(8, Math.round(size * 0.28));
  return (
    <span role="img" aria-label={name + (availability ? ', ' + availability : '')} style={{ position: 'relative', width: size, height: size, flex: 'none', display: 'inline-flex', ...style }}>
      <span style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', background: t[0], color: t[1], display: 'flex', alignItems: 'center', justifyContent: 'center',
        font: '600 ' + Math.round(size * 0.4) + 'px/1 var(--md-ref-typeface-brand)' }}>
        {src ? <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : initials}
      </span>
      {availability && <span style={{ position: 'absolute', right: -1, bottom: -1, width: dot, height: dot, borderRadius: dot, background: AV[availability], border: '2px solid var(--md-sys-color-surface)', boxSizing: 'content-box' }} />}
    </span>
  );
}
