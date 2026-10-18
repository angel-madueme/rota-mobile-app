import React from 'react';
import { Icon } from '../core/Icon.jsx';

/**
 * M3 menu. items: [{ label, icon, trailing, value, destructive, disabled, divider, selected }].
 * `multi` shows checkmarks and keeps the menu open. Anchor by wrapping in a relative container.
 */
export function Menu({ items = [], open = true, onSelect, onClose, multi = false, style }) {
  React.useEffect(() => {
    if (!open || !onClose) return;
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div role="menu" style={{ minWidth: 112, maxWidth: 280, padding: '8px 0', background: 'var(--md-sys-color-surface-container)', borderRadius: 4, boxShadow: 'var(--md-sys-elevation-level2)', zIndex: 30, ...style }}>
      {items.map((it, i) => it.divider ? <hr key={i} style={{ border: 'none', height: 1, background: 'var(--md-sys-color-outline-variant)', margin: '8px 0' }} /> : (
        <button key={i} type="button" role={multi ? 'menuitemcheckbox' : 'menuitem'} aria-checked={multi ? !!it.selected : undefined} disabled={it.disabled}
          onClick={() => { onSelect && onSelect(it.value != null ? it.value : it.label); if (!multi && onClose) onClose(); }}
          style={{ width: '100%', height: 48, display: 'flex', alignItems: 'center', gap: 12, padding: '0 12px', border: 'none', cursor: it.disabled ? 'default' : 'pointer', textAlign: 'left',
            background: it.selected && !multi ? 'var(--md-sys-color-secondary-container)' : 'transparent',
            color: it.disabled ? 'color-mix(in srgb, var(--md-sys-color-on-surface) 38%, transparent)' : it.destructive ? 'var(--md-sys-color-text-error)' : 'var(--md-sys-color-on-surface)',
            font: '400 14px/20px var(--md-ref-typeface-brand)', letterSpacing: '0.25px' }}>
          {multi ? <Icon name={it.selected ? 'check_box' : 'check_box_outline_blank'} fill={it.selected} color={it.selected ? 'var(--md-sys-color-text-primary-accessible)' : 'var(--md-sys-color-on-surface-variant)'} />
            : it.icon ? <Icon name={it.icon} color={it.destructive ? 'var(--md-sys-color-text-error)' : 'var(--md-sys-color-on-surface-variant)'} /> : null}
          <span style={{ flex: 1, whiteSpace: 'nowrap' }}>{it.label}</span>
          {it.trailing && <span style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>{it.trailing}</span>}
        </button>
      ))}
    </div>
  );
}

/** M3 tooltip. plain: short label for icon-only controls (inverse surface). rich: title + body + optional action. */
export function Tooltip({ text, title, action, onAction, rich = false, children, open, placement = 'top' }) {
  const [show, setShow] = React.useState(false);
  const vis = open !== undefined ? open : show;
  const pos = placement === 'top' ? { bottom: '100%', marginBottom: 4 } : { top: '100%', marginTop: 4 };
  return (
    <span style={{ position: 'relative', display: 'inline-flex' }} onPointerEnter={() => setShow(true)} onPointerLeave={() => setShow(false)} onFocus={() => setShow(true)} onBlur={() => setShow(false)}>
      {children}
      {vis && (rich ? (
        <span role="tooltip" style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)', ...pos, width: 240, padding: '12px 16px 8px', borderRadius: 12, zIndex: 50,
          background: 'var(--md-sys-color-surface-container)', boxShadow: 'var(--md-sys-elevation-level2)', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {title && <span style={{ font: '600 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>{title}</span>}
          <span style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>{text}</span>
          {action && <button type="button" onClick={onAction} style={{ alignSelf: 'flex-start', height: 36, marginLeft: -12, padding: '0 12px', border: 'none', background: 'transparent', borderRadius: 18, cursor: 'pointer', color: 'var(--md-sys-color-text-primary-accessible)', font: '600 14px/20px var(--md-ref-typeface-brand)' }}>{action}</button>}
        </span>
      ) : (
        <span role="tooltip" style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)', ...pos, padding: '4px 8px', borderRadius: 4, whiteSpace: 'nowrap', zIndex: 50,
          background: 'var(--md-sys-color-inverse-surface)', color: 'var(--md-sys-color-inverse-on-surface)', font: '400 12px/16px var(--md-ref-typeface-brand)', letterSpacing: '0.4px' }}>{text}</span>
      ))}
    </span>
  );
}
