import React from 'react';
import { Icon } from '../core/Icon.jsx';
import { useInteraction } from '../core/StateLayer.jsx';

const mix = (v, p) => 'color-mix(in srgb, ' + v + ' ' + p + '%, transparent)';

/** M3 switch: 52×32 track, handle 16→24dp (28 pressed). For instant on/off settings only. */
export function Switch({ checked = false, onChange, label, supporting, disabled = false, icons = true }) {
  const { hover, focus, pressed, handlers } = useInteraction(disabled);
  const on = 'var(--md-sys-color-text-primary-accessible)';
  const track = disabled ? (checked ? mix('var(--md-sys-color-on-surface)', 12) : mix('var(--md-sys-color-surface-container-highest)', 12)) : checked ? on : 'var(--md-sys-color-surface-container-highest)';
  const border = checked ? 'transparent' : disabled ? mix('var(--md-sys-color-on-surface)', 12) : 'var(--md-sys-color-outline)';
  const hs = pressed ? 28 : checked || icons ? 24 : 16;
  const handle = disabled ? (checked ? 'var(--md-sys-color-surface)' : mix('var(--md-sys-color-on-surface)', 38)) : checked ? 'var(--md-sys-color-on-primary)' : 'var(--md-sys-color-outline)';
  const handleOn = checked && !disabled ? 'var(--md-sys-color-surface)' : handle;
  const sw = (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange && onChange(!checked)} {...handlers}
      aria-label={label && typeof label === 'string' ? undefined : 'Toggle'}
      style={{ position: 'relative', width: 52, height: 32, borderRadius: 16, padding: 0, border: '2px solid ' + border, background: track, flex: 'none', boxSizing: 'border-box',
        cursor: disabled ? 'default' : 'pointer', outline: focus ? '3px solid var(--md-sys-color-secondary)' : 'none', outlineOffset: 2,
        transition: 'background var(--md-sys-motion-duration-short4) var(--md-sys-motion-easing-standard)' }}>
      <span style={{ position: 'absolute', top: '50%', left: checked ? 34 : 14, width: 40, height: 40, marginTop: -20, marginLeft: -20, borderRadius: 20,
        background: hover || pressed || focus ? (checked ? on : 'var(--md-sys-color-on-surface)') : 'transparent', opacity: pressed || focus ? 0.12 : 0.08, transition: 'left var(--md-sys-motion-duration-medium1) var(--md-sys-motion-easing-emphasized)' }} />
      <span style={{ position: 'absolute', top: '50%', left: checked ? 34 : (icons ? 14 : 14), width: hs, height: hs, marginTop: -hs / 2, marginLeft: -hs / 2, borderRadius: hs / 2,
        background: handleOn, color: checked ? on : 'var(--md-sys-color-surface-container-highest)', display: 'flex', alignItems: 'center', justifyContent: 'center',
        transition: 'all var(--md-sys-motion-duration-medium1) var(--md-sys-motion-easing-emphasized)' }}>
        {icons && <Icon name={checked ? 'check' : 'close'} size={16} weight={600} color={checked ? (disabled ? mix('var(--md-sys-color-on-surface)', 38) : on) : 'var(--md-sys-color-surface-container-highest)'} />}
      </span>
    </button>
  );
  if (!label) return sw;
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 16, minHeight: 48, cursor: disabled ? 'default' : 'pointer', color: disabled ? mix('var(--md-sys-color-on-surface)', 38) : 'var(--md-sys-color-on-surface)' }}>
      <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        <span style={{ font: '400 16px/24px var(--md-ref-typeface-brand)', letterSpacing: '0.5px' }}>{label}</span>
        {supporting && <span style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>{supporting}</span>}
      </span>
      {sw}
    </label>
  );
}
