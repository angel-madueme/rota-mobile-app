import React from 'react';
import { Icon } from '../core/Icon.jsx';
import { useInteraction } from '../core/StateLayer.jsx';

function Dest({ item, active, onClick, rail }) {
  const { hover, focus, pressed, handlers } = useInteraction(false);
  const o = pressed || focus ? 0.10 : hover ? 0.08 : 0;
  return (
    <button type="button" onClick={onClick} aria-current={active ? 'page' : undefined} aria-label={item.badge ? item.label + ', ' + item.badge + ' new' : undefined} {...handlers}
      style={{ flex: rail ? 'none' : '1 1 0', minWidth: 0, height: rail ? 56 : 80, width: rail ? 80 : undefined, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: rail ? 'flex-start' : 'center', gap: 4,
        padding: rail ? 0 : '12px 0 16px', border: 'none', background: 'transparent', cursor: 'pointer', outline: 'none',
        color: active ? 'var(--md-sys-color-text-primary-accessible)' : 'var(--md-sys-color-on-surface-variant)' }}>
      <span style={{ position: 'relative', width: 56, height: 32, borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: active ? 'var(--md-sys-color-primary-container)' : 'transparent', color: active ? 'var(--md-sys-color-on-primary-container)' : 'inherit',
        outline: focus ? '3px solid var(--md-sys-color-secondary)' : 'none', transition: 'background var(--md-sys-motion-duration-short4) var(--md-sys-motion-easing-standard)' }}>
        <span style={{ position: 'absolute', inset: 0, borderRadius: 16, background: 'var(--md-sys-color-on-surface)', opacity: o }} />
        <Icon name={item.icon} fill={active} />
        {item.badge != null && (
          <span style={{ position: 'absolute', top: item.badge === true ? 4 : 1, left: item.badge === true ? 36 : 32, minWidth: item.badge === true ? 6 : 16, height: item.badge === true ? 6 : 16, padding: item.badge === true ? 0 : '0 4px',
            borderRadius: 8, background: 'var(--md-sys-color-error)', color: 'var(--md-sys-color-on-error)', font: '600 11px/16px var(--md-ref-typeface-brand)', boxSizing: 'border-box', textAlign: 'center' }}>
            {item.badge === true ? '' : item.badge}
          </span>
        )}
      </span>
      <span style={{ font: '600 12px/16px var(--md-ref-typeface-brand)', letterSpacing: '0.5px', whiteSpace: 'nowrap' }}>{item.label}</span>
    </button>
  );
}

/** M3 navigation bar (compact windows). 3–5 destinations, 80dp, active indicator 64×32 (Rota 56×32). */
export function NavigationBar({ items = [], value, onChange }) {
  return (
    <nav aria-label="Main" style={{ display: 'flex', background: 'var(--md-sys-color-surface-container)', flex: 'none' }}>
      {items.map((it) => <Dest key={it.value} item={it} active={it.value === value} onClick={() => onChange && onChange(it.value)} />)}
    </nav>
  );
}

/** M3 navigation rail (medium windows, 600–839dp). Optional FAB/menu slot on top. */
export function NavigationRail({ items = [], value, onChange, header }) {
  return (
    <nav aria-label="Main" style={{ width: 80, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: '12px 0', background: 'var(--md-sys-color-surface)', flex: 'none', alignSelf: 'stretch' }}>
      {header && <div style={{ marginBottom: 28 }}>{header}</div>}
      {items.map((it) => <Dest key={it.value} rail item={it} active={it.value === value} onClick={() => onChange && onChange(it.value)} />)}
    </nav>
  );
}
