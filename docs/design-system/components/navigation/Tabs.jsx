import React from 'react';
import { Icon } from '../core/Icon.jsx';

/** M3 tabs. variant: primary (indicator 3dp, content-width, rounded top) · secondary (2dp, full-width). `scrollable` for 5+ tabs. */
export function Tabs({ tabs = [], value, onChange, variant = 'primary', scrollable = false }) {
  const refs = React.useRef({});
  const onKey = (e, i) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return;
    const n = tabs[(i + d + tabs.length) % tabs.length]; onChange && onChange(n.value); const el = refs.current[n.value]; el && el.focus();
  };
  return (
    <div role="tablist" style={{ display: 'flex', overflowX: scrollable ? 'auto' : 'visible', borderBottom: '1px solid var(--md-sys-color-outline-variant)', background: 'var(--md-sys-color-surface)', padding: scrollable ? '0 4px' : 0, flex: 'none', scrollbarWidth: 'none' }}>
      {tabs.map((t, i) => {
        const a = t.value === value;
        const tall = variant === 'primary' && t.icon && t.label;
        return (
          <button key={t.value} ref={(el) => (refs.current[t.value] = el)} role="tab" aria-selected={a} tabIndex={a ? 0 : -1} type="button" onClick={() => onChange && onChange(t.value)} onKeyDown={(e) => onKey(e, i)}
            style={{ flex: scrollable ? 'none' : '1 1 0', minWidth: 90, height: tall ? 64 : 48, padding: '0 16px', border: 'none', background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: a ? (variant === 'primary' ? 'var(--md-sys-color-text-primary-accessible)' : 'var(--md-sys-color-on-surface)') : 'var(--md-sys-color-on-surface-variant)' }}>
            <span style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: tall ? 'column' : 'row', alignItems: 'center', justifyContent: 'center', gap: tall ? 2 : 8, padding: variant === 'primary' ? '0 2px' : 0, width: variant === 'secondary' ? '100%' : undefined }}>
              {t.icon && <Icon name={t.icon} fill={a} />}
              {t.label && <span style={{ font: '600 14px/20px var(--md-ref-typeface-brand)', letterSpacing: '0.1px', whiteSpace: 'nowrap' }}>{t.label}{t.count != null ? ' (' + t.count + ')' : ''}</span>}
              {a && <span style={{ position: 'absolute', bottom: 0, left: variant === 'primary' ? 2 : -16, right: variant === 'primary' ? 2 : -16, height: variant === 'primary' ? 3 : 2,
                borderRadius: variant === 'primary' ? '3px 3px 0 0' : 0, background: 'var(--md-sys-color-text-primary-accessible)' }} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}
