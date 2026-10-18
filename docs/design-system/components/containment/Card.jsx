import React from 'react';
import { useInteraction, StateLayer } from '../core/StateLayer.jsx';

/**
 * M3 card: elevated · filled · outlined. Rota: 16dp padding, 12dp corners.
 * Pass onClick to make it interactive; `selected` for selectable cards.
 */
export function Card({ variant = 'outlined', children, onClick, selected = false, disabled = false, padding = 16, direction = 'column', gap = 12, dragged = false, ariaLabel, style }) {
  const interactive = !!onClick && !disabled;
  const { hover, focus, pressed, handlers } = useInteraction(!interactive);
  const base = {
    elevated: { background: 'var(--md-sys-color-surface-container-low)', boxShadow: 'var(--md-sys-elevation-level' + (dragged ? 4 : hover ? 2 : 1) + ')', border: 'none' },
    filled: { background: 'var(--md-sys-color-surface-container-highest)', boxShadow: dragged ? 'var(--md-sys-elevation-level4)' : hover ? 'var(--md-sys-elevation-level1)' : 'none', border: 'none' },
    outlined: { background: 'var(--rota-card-surface)', boxShadow: dragged ? 'var(--md-sys-elevation-level4)' : 'none', border: '1px solid var(--md-sys-color-outline-variant)' },
  }[variant];
  const sel = selected ? { border: '2px solid var(--md-sys-color-text-primary-accessible)', background: 'var(--md-sys-color-primary-container)' } : {};
  const Tag = interactive ? 'button' : 'div';
  return (
    <Tag type={interactive ? 'button' : undefined} onClick={interactive ? onClick : undefined} aria-pressed={interactive && selected ? true : undefined} aria-label={ariaLabel}
      {...handlers}
      style={{ position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: direction, gap, padding: selected ? padding - 1 : padding, textAlign: 'left', width: '100%',
        borderRadius: 16, color: 'var(--md-sys-color-on-surface)', font: 'inherit', cursor: interactive ? 'pointer' : 'default', opacity: disabled ? 0.38 : 1,
        transition: 'box-shadow var(--md-sys-motion-duration-short3) var(--md-sys-motion-easing-standard)',
        outline: focus ? '3px solid var(--md-sys-color-secondary)' : 'none', outlineOffset: 2, ...base, ...sel, ...style }}>
      {interactive && <StateLayer color="var(--md-sys-color-on-surface)" hover={hover} focus={focus} pressed={pressed} dragged={dragged} />}
      {children}
    </Tag>
  );
}
