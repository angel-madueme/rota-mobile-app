import React from 'react';
import { Icon } from '../core/Icon.jsx';

const mix = (v, p) => 'color-mix(in srgb, ' + v + ' ' + p + '%, transparent)';

/**
 * M3 text field (outlined | filled). Rota spec: 56dp single-line height, 16dp horizontal padding,
 * 24dp leading icon, 8dp icon-to-text gap, Body Large input text.
 */
export function TextField({
  variant = 'outlined', label, value, defaultValue = '', onChange, placeholder, type = 'text', inputMode,
  leadingIcon, trailingIcon, onTrailingClick, trailingLabel, prefix, suffix,
  supportingText, error, maxLength, showCounter = false, required = false, optional = false,
  disabled = false, readOnly = false, multiline = false, rows = 3, containerColor = 'var(--md-sys-color-surface)',
  id, autoFocus, onFocus, onBlur, style, inputStyle,
}) {
  const [inner, setInner] = React.useState(defaultValue);
  const [focused, setFocused] = React.useState(false);
  const [reveal, setReveal] = React.useState(false);
  const autoId = React.useId ? React.useId() : 'tf';
  const fid = id || 'tf-' + autoId;
  const val = value !== undefined ? value : inner;
  const set = (e) => { if (value === undefined) setInner(e.target.value); onChange && onChange(e.target.value, e); };
  const hasErr = !!error;
  const errText = typeof error === 'string' ? error : null;
  const floated = focused || (val !== '' && val != null) || !!prefix;
  const isPw = type === 'password';
  const tIcon = isPw ? (reveal ? 'visibility_off' : 'visibility') : (hasErr && !trailingIcon ? 'error' : trailingIcon);
  const tClick = isPw ? () => setReveal((r) => !r) : onTrailingClick;
  const tLabel = isPw ? (reveal ? 'Hide password' : 'Show password') : trailingLabel;

  const accent = hasErr ? 'var(--md-sys-color-text-error)' : 'var(--md-sys-color-text-primary-accessible)';
  const borderColor = disabled ? mix('var(--md-sys-color-on-surface)', 12)
    : hasErr ? 'var(--md-sys-color-error)'
    : readOnly ? 'var(--md-sys-color-outline-variant)'
    : focused ? 'var(--md-sys-color-text-primary-accessible)' : 'var(--md-sys-color-outline-variant)';
  const bw = focused && !readOnly ? 2 : 1;
  const labelColor = disabled ? mix('var(--md-sys-color-on-surface)', 38) : (focused && !readOnly) || hasErr ? accent : 'var(--md-sys-color-on-surface-variant)';
  const textColor = disabled ? mix('var(--md-sys-color-on-surface)', 38) : 'var(--md-sys-color-on-surface)';
  const filled = variant === 'filled';
  const bg = filled ? (disabled ? mix('var(--md-sys-color-on-surface)', 4) : readOnly ? 'var(--md-sys-color-surface-container)' : 'var(--md-sys-color-surface-container-highest)') : (readOnly ? 'var(--md-sys-color-surface-container-low)' : 'transparent');
  const padL = leadingIcon ? 12 : 16;
  const textLeft = leadingIcon ? padL + 24 + 8 : 16;
  const labelText = label ? label + (required ? ' *' : '') : null;
  const Field = multiline ? 'textarea' : 'input';
  const counter = maxLength && showCounter ? String(val || '').length + ' / ' + maxLength : null;
  const help = errText || supportingText || (optional ? 'Optional' : null);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, width: '100%', ...style }}>
      <div style={{
        position: 'relative', minHeight: 56, display: 'flex', alignItems: multiline ? 'flex-start' : 'center',
        background: bg, borderRadius: filled ? '12px 12px 0 0' : 12,
        boxShadow: filled ? 'inset 0 -' + bw + 'px 0 ' + borderColor : 'inset 0 0 0 ' + bw + 'px ' + borderColor,
        transition: 'box-shadow var(--md-sys-motion-duration-short3) var(--md-sys-motion-easing-standard)',
      }}>
        {leadingIcon && <span style={{ paddingLeft: padL, display: 'flex', color: disabled ? textColor : 'var(--md-sys-color-on-surface-variant)', alignSelf: multiline ? 'flex-start' : 'center', marginTop: multiline ? 16 : 0 }}><Icon name={leadingIcon} size={24} /></span>}
        {labelText && (
          <label htmlFor={fid} style={{
            position: 'absolute', left: floated && !filled ? 12 : textLeft, pointerEvents: 'none',
            top: floated ? (filled ? 8 : -8) : (multiline ? 16 : 16), padding: floated && !filled ? '0 4px' : 0,
            background: floated && !filled ? containerColor : 'transparent', color: labelColor,
            font: floated ? '500 12px/16px var(--md-ref-typeface-brand)' : '400 16px/24px var(--md-ref-typeface-brand)', letterSpacing: floated ? '0.4px' : '0.5px',
            transition: 'all var(--md-sys-motion-duration-short4) var(--md-sys-motion-easing-standard)', whiteSpace: 'nowrap',
          }}>{labelText}</label>
        )}
        <div style={{ flex: 1, display: 'flex', alignItems: multiline ? 'flex-start' : 'center', gap: 2, paddingLeft: leadingIcon ? 8 : 16, paddingRight: tIcon ? 4 : 16,
          paddingTop: multiline ? (filled && labelText ? 24 : 16) : (filled && labelText ? 16 : 0), paddingBottom: multiline ? 16 : 0, minWidth: 0 }}>
          {prefix && floated && <span style={{ color: 'var(--md-sys-color-on-surface-variant)', font: '400 16px/24px var(--md-ref-typeface-brand)' }}>{prefix}</span>}
          <Field
            id={fid} value={val} onChange={set} type={multiline ? undefined : (isPw && reveal ? 'text' : type)} inputMode={inputMode}
            placeholder={floated || !labelText ? placeholder : undefined} disabled={disabled} readOnly={readOnly} maxLength={maxLength}
            rows={multiline ? rows : undefined} autoFocus={autoFocus} aria-invalid={hasErr || undefined} aria-required={required || undefined}
            aria-describedby={help ? fid + '-help' : undefined}
            onFocus={(e) => { setFocused(true); onFocus && onFocus(e); }} onBlur={(e) => { setFocused(false); onBlur && onBlur(e); }}
            style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', color: textColor, padding: 0, resize: multiline ? 'vertical' : undefined,
              font: '400 16px/24px var(--md-ref-typeface-brand)', letterSpacing: '0.5px', height: multiline ? undefined : 24, caretColor: accent,
              fontVariantNumeric: (type === 'number' || type === 'tel' || inputMode === 'decimal' || inputMode === 'numeric') ? 'tabular-nums' : undefined, ...inputStyle }}
          />
          {suffix && floated && <span style={{ color: 'var(--md-sys-color-on-surface-variant)', font: '400 16px/24px var(--md-ref-typeface-brand)' }}>{suffix}</span>}
        </div>
        {tIcon && (
          tClick ? (
            <button type="button" onClick={tClick} aria-label={tLabel} disabled={disabled}
              style={{ width: 48, height: 48, marginRight: 4, border: 'none', background: 'transparent', borderRadius: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: hasErr ? 'var(--md-sys-color-text-error)' : 'var(--md-sys-color-on-surface-variant)' }}>
              <Icon name={tIcon} size={24} />
            </button>
          ) : <span style={{ paddingRight: 12, display: 'flex', color: hasErr ? 'var(--md-sys-color-text-error)' : 'var(--md-sys-color-on-surface-variant)' }}><Icon name={tIcon} size={24} fill={hasErr && tIcon === 'error'} /></span>
        )}
      </div>
      {(help || counter) && (
        <div style={{ display: 'flex', gap: 16, padding: '0 16px', font: '400 12px/16px var(--md-ref-typeface-brand)', letterSpacing: '0.4px',
          color: hasErr ? 'var(--md-sys-color-text-error)' : disabled ? textColor : 'var(--md-sys-color-on-surface-variant)' }}>
          <span id={fid + '-help'} role={errText ? 'alert' : undefined} style={{ flex: 1 }}>{help}</span>
          {counter && <span style={{ fontVariantNumeric: 'tabular-nums' }}>{counter}</span>}
        </div>
      )}
    </div>
  );
}
