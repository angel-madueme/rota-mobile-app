import React from 'react';
import { Icon } from '../core/Icon.jsx';

/**
 * M3 navigation drawer. modal (scrim + 28dp end corners, compact/medium) · standard (permanent, expanded windows ≥840dp).
 * sections: [{ title?, items: [{ value, label, icon, badge }] }]
 */
export function NavigationDrawer({ sections = [], value, onChange, modal = true, open = true, onClose, header }) {
  if (!open) return null;
  const panel = (
    <nav aria-label="Main" style={{ width: 'min(360px, 86%)', maxWidth: 360, height: '100%', overflowY: 'auto', padding: 12, boxSizing: 'border-box',
      background: modal ? 'var(--md-sys-color-surface-container-low)' : 'var(--md-sys-color-surface)', borderRadius: modal ? '0 16px 16px 0' : 0,
      boxShadow: modal ? 'var(--md-sys-elevation-level1)' : 'none', flex: 'none', position: 'relative', zIndex: 1 }}>
      {header && <div style={{ padding: '16px 16px 12px' }}>{header}</div>}
      {sections.map((s, si) => (
        <div key={si} style={{ borderTop: si ? '1px solid var(--md-sys-color-outline-variant)' : 'none', paddingTop: si ? 8 : 0, marginTop: si ? 8 : 0 }}>
          {s.title && <div style={{ height: 56, display: 'flex', alignItems: 'center', padding: '0 16px', font: '600 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>{s.title}</div>}
          {s.items.map((it) => {
            const a = it.value === value;
            return (
              <button key={it.value} type="button" aria-current={a ? 'page' : undefined} onClick={() => onChange && onChange(it.value)}
                style={{ width: '100%', height: 56, display: 'flex', alignItems: 'center', gap: 12, padding: '0 24px 0 16px', border: 'none', borderRadius: 28, cursor: 'pointer',
                  background: a ? 'var(--md-sys-color-primary-container)' : 'transparent', color: a ? 'var(--md-sys-color-on-primary-container)' : 'var(--md-sys-color-on-surface-variant)',
                  font: '600 14px/20px var(--md-ref-typeface-brand)', letterSpacing: '0.1px', textAlign: 'left' }}>
                <Icon name={it.icon} fill={a} />
                <span style={{ flex: 1 }}>{it.label}</span>
                {it.badge != null && <span style={{ fontVariantNumeric: 'tabular-nums' }}>{it.badge}</span>}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
  if (!modal) return panel;
  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 30, display: 'flex' }}>
      <div onClick={onClose} aria-hidden="true" style={{ position: 'absolute', inset: 0, background: 'var(--md-sys-color-scrim)', opacity: 0.32 }} />
      {panel}
    </div>
  );
}
