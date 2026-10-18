import React from 'react';
import { Icon } from '../core/Icon.jsx';
import { useInteraction, StateLayer, focusRing } from '../core/StateLayer.jsx';

const mix = (v, p) => 'color-mix(in srgb, ' + v + ' ' + p + '%, transparent)';

/** M3 icon button: standard · filled · tonal · outlined. Pass `selected` (boolean) to make it a toggle. 40dp visual, 48dp touch target. */
export function IconButton({ icon, selectedIcon, variant = 'standard', selected, disabled = false, label, onClick, size = 40, style }) {
  const { hover, focus, pressed, handlers } = useInteraction(disabled);
  const toggle = typeof selected === 'boolean';
  let bg = 'transparent', fg = 'var(--md-sys-color-on-surface-variant)', border = 'none';
  if (variant === 'standard') fg = toggle && selected ? 'var(--md-sys-color-text-primary-accessible)' : 'var(--md-sys-color-on-surface-variant)';
  if (variant === 'filled') {
    if (toggle && !selected) { bg = 'var(--md-sys-color-surface-container-highest)'; fg = 'var(--md-sys-color-text-primary-accessible)'; }
    else { bg = 'var(--rota-button-filled-bg)'; fg = 'var(--rota-button-filled-label)'; }
  }
  if (variant === 'tonal') {
    if (toggle && !selected) { bg = 'var(--md-sys-color-surface-container-highest)'; fg = 'var(--md-sys-color-on-surface-variant)'; }
    else { bg = 'var(--md-sys-color-secondary-container)'; fg = 'var(--md-sys-color-on-secondary-container)'; }
  }
  if (variant === 'outlined') {
    if (toggle && selected) { bg = 'var(--md-sys-color-inverse-surface)'; fg = 'var(--md-sys-color-inverse-on-surface)'; }
    else border = '1px solid var(--md-sys-color-outline)';
  }
  if (disabled) {
    fg = mix('var(--md-sys-color-on-surface)', 38);
    if (variant === 'filled' || variant === 'tonal') bg = mix('var(--md-sys-color-on-surface)', 12);
    if (variant === 'outlined') border = '1px solid ' + mix('var(--md-sys-color-on-surface)', 12);
  }
  return (
    <span style={{ display: 'inline-flex', width: Math.max(48, size), height: Math.max(48, size), alignItems: 'center', justifyContent: 'center', flex: 'none', ...style }}>
      <button
        type="button" aria-label={label} aria-pressed={toggle ? selected : undefined} disabled={disabled}
        onClick={disabled ? undefined : onClick} {...handlers}
        style={{ position: 'relative', overflow: 'hidden', width: size, height: size, borderRadius: 9999, border, background: bg, color: fg,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0, cursor: disabled ? 'default' : 'pointer', ...focusRing(focus, 9999) }}
      >
        {!disabled && <StateLayer color={fg} hover={hover} focus={focus} pressed={pressed} />}
        <Icon name={toggle && selected && selectedIcon ? selectedIcon : icon} fill={toggle && selected} size={24} />
      </button>
    </span>
  );
}
