import React from 'react';

/** Rota extension: one-time-code input. Auto-advances, supports paste, numeric keypad. */
export function OtpInput({ length = 6, value = '', onChange, error = false, disabled = false, label = 'Verification code' }) {
  const refs = React.useRef([]);
  const chars = Array.from({ length }, (_, i) => value[i] || '');
  const [fi, setFi] = React.useState(-1);
  const setAt = (i, ch) => {
    const arr = chars.slice(); arr[i] = ch; const next = arr.join('').slice(0, length);
    onChange && onChange(next);
  };
  return (
    <div role="group" aria-label={label} style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
      {chars.map((c, i) => (
        <input key={i} ref={(el) => (refs.current[i] = el)} value={c} inputMode="numeric" autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={'Digit ' + (i + 1) + ' of ' + length} disabled={disabled} maxLength={1}
          onFocus={() => setFi(i)} onBlur={() => setFi(-1)}
          onChange={(e) => { const d = e.target.value.replace(/\D/g, '').slice(-1); setAt(i, d); if (d && refs.current[i + 1]) refs.current[i + 1].focus(); }}
          onKeyDown={(e) => { if (e.key === 'Backspace' && !c && refs.current[i - 1]) refs.current[i - 1].focus(); }}
          onPaste={(e) => { e.preventDefault(); const d = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, length); onChange && onChange(d); const t = refs.current[Math.min(d.length, length - 1)]; t && t.focus(); }}
          style={{ width: 48, height: 56, textAlign: 'center', borderRadius: 8, border: 'none', outline: 'none', padding: 0,
            boxShadow: 'inset 0 0 0 ' + (fi === i ? 2 : 1) + 'px ' + (error ? 'var(--md-sys-color-error)' : fi === i ? 'var(--md-sys-color-text-primary-accessible)' : 'var(--md-sys-color-outline-variant)'),
            background: 'var(--md-sys-color-surface)', color: 'var(--md-sys-color-on-surface)',
            font: '600 24px/32px var(--md-ref-typeface-brand)', fontVariantNumeric: 'tabular-nums' }} />
      ))}
    </div>
  );
}
