import React from 'react';
import { IconButton } from '../actions/IconButton.jsx';

/**
 * M3 top app bar. variant: small (64dp single-line, 80dp two-line with subtitle) · center (64) · medium (112) · large (152).
 * `scrolled` switches container to surface-container (on-scroll elevation, tonal).
 * `selectionCount` turns it into a contextual action bar.
 */
export function TopAppBar({ title, subtitle, variant = 'small', navIcon = 'arrow_back', onNav, navLabel = 'Back', actions = [], scrolled = false, selectionCount, onClearSelection }) {
  const ctx = typeof selectionCount === 'number';
  const bg = ctx ? 'var(--md-sys-color-secondary-container)' : scrolled ? 'var(--md-sys-color-surface-container)' : 'var(--md-sys-color-surface)';
  const fg = ctx ? 'var(--md-sys-color-on-secondary-container)' : 'var(--md-sys-color-on-surface)';
  const tall = variant === 'medium' || variant === 'large';
  const barHeight = !tall && Boolean(subtitle) && !ctx ? 80 : 64;
  const titleEl = (big) => (
    <div style={{ minWidth: 0, flex: 1, textAlign: variant === 'center' && !big ? 'center' : 'left' }}>
      <div style={{ font: big ? (variant === 'large' ? '600 28px/36px' : '600 24px/32px') + ' var(--md-ref-typeface-brand)' : '600 22px/28px var(--md-ref-typeface-brand)',
        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{ctx ? selectionCount + ' selected' : title}</div>
      {subtitle && !ctx && <div style={{ font: '400 12px/16px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>{subtitle}</div>}
    </div>
  );
  const nav = ctx ? <IconButton icon="close" label="Clear selection" onClick={onClearSelection} /> : navIcon ? <IconButton icon={navIcon} label={navLabel} onClick={onNav} /> : <span style={{ width: 12 }} />;
  const acts = <div style={{ display: 'flex', alignItems: 'center' }}>{actions.map((a, i) => <IconButton key={i} icon={a.icon} label={a.label} onClick={a.onClick} />)}</div>;
  return (
    <header style={{ background: bg, color: fg, transition: 'background var(--md-sys-motion-duration-medium1) var(--md-sys-motion-easing-standard)', flex: 'none' }}>
      <div style={{ height: barHeight, display: 'flex', alignItems: 'center', gap: 0, padding: '0 4px' }}>
        {nav}
        {!tall || ctx ? titleEl(false) : <div style={{ flex: 1 }} />}
        {variant === 'center' && actions.length === 0 ? <span style={{ width: 48 }} /> : acts}
      </div>
      {tall && !ctx && <div style={{ padding: variant === 'large' ? '36px 16px 28px' : '0 16px 24px', display: 'flex' }}>{titleEl(true)}</div>}
    </header>
  );
}
