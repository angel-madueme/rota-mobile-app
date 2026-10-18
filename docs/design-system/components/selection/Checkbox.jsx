import React from 'react';
import { Icon } from '../core/Icon.jsx';
import { useInteraction, StateLayer } from '../core/StateLayer.jsx';

const mix = (v, p) => 'color-mix(in srgb, ' + v + ' ' + p + '%, transparent)';
const ON = 'var(--md-sys-color-text-primary-accessible)';

function Target({ children, hover, focus, pressed, color, round = true }) {
  return (
    <span style={{ position: 'relative', width: 40, height: 40, margin: 4, borderRadius: round ? 20 : 4, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none',
      outline: focus ? '3px solid var(--md-sys-color-secondary)' : 'none' }}>
      <StateLayer color={color} hover={hover} focus={focus} pressed={pressed} />
      {children}
    </span>
  );
}

/** M3 checkbox with optional label. `checked` true | false | 'indeterminate'. Error state supported. */
export function Checkbox({ checked = false, onChange, label, supporting, disabled = false, error = false, id }) {
  const { hover, focus, pressed, handlers } = useInteraction(disabled);
  const on = checked === true || checked === 'indeterminate';
  const c = disabled ? mix('var(--md-sys-color-on-surface)', 38) : error ? 'var(--md-sys-color-error)' : on ? ON : 'var(--md-sys-color-on-surface-variant)';
  return (
    <label style={{ display: 'inline-flex', alignItems: supporting ? 'flex-start' : 'center', gap: 4, cursor: disabled ? 'default' : 'pointer', color: disabled ? mix('var(--md-sys-color-on-surface)', 38) : 'var(--md-sys-color-on-surface)' }} {...handlers}>
      <Target hover={hover} focus={focus} pressed={pressed} color={on ? ON : 'var(--md-sys-color-on-surface)'}>
        <input type="checkbox" id={id} checked={checked === true} disabled={disabled} aria-checked={checked === 'indeterminate' ? 'mixed' : checked} aria-invalid={error || undefined}
          onChange={() => onChange && onChange(checked === 'indeterminate' ? true : !checked)}
          style={{ position: 'absolute', inset: 0, opacity: 0, margin: 0, cursor: 'inherit' }} />
        <span aria-hidden="true" style={{ width: 18, height: 18, borderRadius: 2, boxSizing: 'border-box', border: on ? 'none' : '2px solid ' + c, background: on ? c : 'transparent',
          display: 'flex', alignItems: 'center', justifyContent: 'center', color: disabled ? 'var(--md-sys-color-surface)' : error ? 'var(--md-sys-color-on-error)' : 'var(--md-sys-color-surface)',
          transition: 'background var(--md-sys-motion-duration-short3)' }}>
          {checked === true && <Icon name="check" size={18} weight={700} />}
          {checked === 'indeterminate' && <Icon name="remove" size={18} weight={700} />}
        </span>
      </Target>
      {label && (
        <span style={{ display: 'flex', flexDirection: 'column', paddingTop: supporting ? 10 : 0 }}>
          <span style={{ font: '400 16px/24px var(--md-ref-typeface-brand)', letterSpacing: '0.5px' }}>{label}</span>
          {supporting && <span style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>{supporting}</span>}
        </span>
      )}
    </label>
  );
}

/** M3 radio button. Use inside RadioGroup (single choice from 2–6 visible options). */
export function Radio({ checked = false, onChange, label, supporting, disabled = false, name, value }) {
  const { hover, focus, pressed, handlers } = useInteraction(disabled);
  const c = disabled ? mix('var(--md-sys-color-on-surface)', 38) : checked ? ON : 'var(--md-sys-color-on-surface-variant)';
  return (
    <label style={{ display: 'inline-flex', alignItems: supporting ? 'flex-start' : 'center', gap: 4, cursor: disabled ? 'default' : 'pointer', color: disabled ? mix('var(--md-sys-color-on-surface)', 38) : 'var(--md-sys-color-on-surface)' }} {...handlers}>
      <Target hover={hover} focus={focus} pressed={pressed} color={checked ? ON : 'var(--md-sys-color-on-surface)'}>
        <input type="radio" name={name} value={value} checked={checked} disabled={disabled} onChange={() => onChange && onChange(value)}
          style={{ position: 'absolute', inset: 0, opacity: 0, margin: 0, cursor: 'inherit' }} />
        <span aria-hidden="true" style={{ width: 20, height: 20, borderRadius: 10, border: '2px solid ' + c, boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ width: checked ? 10 : 0, height: checked ? 10 : 0, borderRadius: 5, background: c, transition: 'all var(--md-sys-motion-duration-short4) var(--md-sys-motion-easing-emphasized)' }} />
        </span>
      </Target>
      {label && (
        <span style={{ display: 'flex', flexDirection: 'column', paddingTop: supporting ? 10 : 0 }}>
          <span style={{ font: '400 16px/24px var(--md-ref-typeface-brand)', letterSpacing: '0.5px' }}>{label}</span>
          {supporting && <span style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>{supporting}</span>}
        </span>
      )}
    </label>
  );
}

/** Vertical radio group with a visible group label. */
export function RadioGroup({ label, options = [], value, onChange, name = 'rg' }) {
  return (
    <div role="radiogroup" aria-label={label} style={{ display: 'flex', flexDirection: 'column' }}>
      {label && <div style={{ font: '600 14px/20px var(--md-ref-typeface-brand)', letterSpacing: '0.1px', color: 'var(--md-sys-color-on-surface-variant)', padding: '0 0 4px 4px' }}>{label}</div>}
      {options.map((o) => <Radio key={o.value} name={name} value={o.value} label={o.label} supporting={o.supporting} disabled={o.disabled} checked={value === o.value} onChange={onChange} />)}
    </div>
  );
}
