import React from 'react';
import { Icon } from '../core/Icon.jsx';
import { useInteraction, StateLayer, focusRing } from '../core/StateLayer.jsx';

const SIZES = { small: { d: 40, r: 12, i: 24 }, regular: { d: 56, r: 16, i: 24 }, large: { d: 96, r: 28, i: 36 } };
const COLORS = {
  primary: ['var(--md-sys-color-primary-container)', 'var(--md-sys-color-on-primary-container)'],
  secondary: ['var(--md-sys-color-secondary-container)', 'var(--md-sys-color-on-secondary-container)'],
  tertiary: ['var(--md-sys-color-tertiary-container)', 'var(--md-sys-color-on-tertiary-container)'],
  surface: ['var(--md-sys-color-surface-container-high)', 'var(--md-sys-color-text-primary-accessible)'],
};

/** M3 floating action button: small · regular · large, or extended with a label. */
export function FAB({ icon = 'add', label, size = 'regular', color = 'primary', lowered = false, ariaLabel, onClick, style }) {
  const { hover, focus, pressed, handlers } = useInteraction(false);
  const s = SIZES[size] || SIZES.regular;
  const [bg, fg] = COLORS[color] || COLORS.primary;
  const ext = !!label;
  const lvl = lowered ? (hover ? 2 : 1) : (hover ? 4 : 3);
  return (
    <button
      type="button" aria-label={ext ? undefined : (ariaLabel || icon)} onClick={onClick} {...handlers}
      style={{ position: 'relative', overflow: 'hidden', height: ext ? 56 : s.d, minWidth: ext ? 80 : s.d, width: ext ? undefined : s.d,
        padding: ext ? '0 20px 0 16px' : 0, borderRadius: ext ? 16 : s.r, border: 'none', background: bg, color: fg,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 12, cursor: 'pointer',
        boxShadow: 'var(--md-sys-elevation-level' + lvl + ')',
        font: '600 16px/24px var(--md-ref-typeface-brand)', letterSpacing: '0.15px',
        transition: 'box-shadow var(--md-sys-motion-duration-short3) var(--md-sys-motion-easing-standard)',
        ...focusRing(focus, ext ? 16 : s.r), ...style }}
    >
      <StateLayer color={fg} hover={hover} focus={focus} pressed={pressed} />
      <Icon name={icon} size={ext ? 24 : s.i} />
      {ext && <span style={{ position: 'relative' }}>{label}</span>}
    </button>
  );
}
