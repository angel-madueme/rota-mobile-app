import React from 'react';
import { Icon } from '../core/Icon.jsx';
import { useInteraction, StateLayer, focusRing } from '../core/StateLayer.jsx';

const mix = (v, p) => 'color-mix(in srgb, ' + v + ' ' + p + '%, transparent)';

/** M3 common button. Variants: filled · elevated · tonal · outlined · text. */
export function Button({
  variant = 'filled', size = 'medium', children, leadingIcon, trailingIcon,
  loading = false, disabled = false, destructive = false, fullWidth = false,
  onClick, type = 'button', ariaLabel, style,
}) {
  const off = disabled || loading;
  const { hover, focus, pressed, handlers } = useInteraction(off);
  const h = size === 'large' ? 48 : size === 'small' ? 32 : 40;
  const fs = size === 'large' ? 16 : 14;
  const accent = destructive ? 'var(--md-sys-color-text-error)' : 'var(--md-sys-color-text-primary-accessible)';
  let bg = 'transparent', fg = accent, border = 'none', shadow = 'none', layer = fg;
  if (variant === 'filled') {
    if (destructive) { bg = 'var(--rota-button-destructive-bg)'; fg = 'var(--rota-button-destructive-label)'; layer = fg; }
    else {
      bg = pressed ? 'var(--rota-button-filled-bg-pressed)' : (hover || focus) ? 'var(--rota-button-filled-bg-hover)' : 'var(--rota-button-filled-bg)';
      fg = 'var(--rota-button-filled-label)'; layer = 'transparent';
    }
  } else if (variant === 'tonal') {
    bg = destructive ? 'var(--md-sys-color-error-container)' : 'var(--md-sys-color-secondary-container)';
    fg = destructive ? 'var(--md-sys-color-on-error-container)' : 'var(--md-sys-color-on-secondary-container)'; layer = fg;
  } else if (variant === 'elevated') {
    bg = 'var(--md-sys-color-surface-container-low)'; shadow = hover ? 'var(--md-sys-elevation-level2)' : 'var(--md-sys-elevation-level1)';
  } else if (variant === 'outlined') {
    border = '1px solid ' + (destructive ? 'var(--md-sys-color-error)' : 'var(--md-sys-color-outline)');
  }
  if (off) {
    fg = mix('var(--md-sys-color-on-surface)', 38);
    bg = (variant === 'text' || variant === 'outlined') ? 'transparent' : mix('var(--md-sys-color-on-surface)', 12);
    border = variant === 'outlined' ? '1px solid ' + mix('var(--md-sys-color-on-surface)', 12) : 'none';
    shadow = 'none';
  }
  const padL = variant === 'text' ? (leadingIcon || loading ? 12 : 12) : (leadingIcon || loading ? 16 : 24);
  const padR = variant === 'text' ? (trailingIcon ? 12 : 12) : (trailingIcon ? 16 : 24);
  return (
    <button
      type={type} onClick={off ? undefined : onClick} disabled={disabled} aria-busy={loading || undefined}
      aria-label={ariaLabel} {...handlers}
      style={{
        position: 'relative', overflow: 'hidden', display: fullWidth ? 'flex' : 'inline-flex', width: fullWidth ? '100%' : undefined,
        alignItems: 'center', justifyContent: 'center', gap: 8, height: h, minWidth: 48, padding: '0 ' + padR + 'px 0 ' + padL + 'px',
        borderRadius: 'var(--md-sys-shape-corner-full)', border, background: bg, color: fg, boxShadow: shadow,
        font: 'var(--md-sys-typescale-label-large-weight) ' + fs + 'px/20px var(--md-ref-typeface-brand)', letterSpacing: '0.1px',
        cursor: off ? 'default' : 'pointer', whiteSpace: 'nowrap', flex: 'none', alignSelf: fullWidth ? 'stretch' : undefined, boxSizing: 'border-box',
        transition: 'background var(--md-sys-motion-duration-short3) var(--md-sys-motion-easing-standard), box-shadow var(--md-sys-motion-duration-short3)',
        ...focusRing(focus, 9999), ...style,
      }}
    >
      {!off && <StateLayer color={layer} hover={hover} focus={focus} pressed={pressed} />}
      {loading ? <Spinner size={18} /> : leadingIcon && <Icon name={leadingIcon} size={18} />}
      <span style={{ position: 'relative' }}>{children}</span>
      {trailingIcon && !loading && <Icon name={trailingIcon} size={18} />}
    </button>
  );
}

function Spinner({ size }) {
  return <span aria-hidden="true" style={{ width: size, height: size, borderRadius: '50%', border: '2px solid currentColor', borderRightColor: 'transparent', animation: 'rota-spin 1s linear infinite', flex: 'none' }} />;
}
