import React from 'react';
import { Icon } from '../core/Icon.jsx';

/** Rota extension: skeleton placeholder with shimmer (static when reduced motion). Use for ≥300ms loads of known layout. */
export function Skeleton({ width = '100%', height = 16, radius = 4, circle = false, style }) {
  return (
    <span aria-hidden="true" style={{ display: 'block', width: circle ? height : width, height, borderRadius: circle ? height : radius, flex: 'none',
      background: 'linear-gradient(90deg, var(--md-sys-color-surface-container-high) 0px, var(--md-sys-color-surface-container-highest) 80px, var(--md-sys-color-surface-container-high) 160px)',
      backgroundSize: '400px 100%', animation: 'rota-shimmer 1.4s linear infinite', ...style }} />
  );
}

/** Empty / no-results / error-recovery / offline state. Icon in a tonal circle, title, one line of help, ≤2 actions. */
export function EmptyState({ icon = 'event_busy', title, children, actions, tone = 'neutral', compact = false }) {
  const c = { neutral: ['var(--md-sys-color-surface-container-high)', 'var(--md-sys-color-on-surface-variant)'], error: ['var(--md-sys-color-error-container)', 'var(--md-sys-color-on-error-container)'], primary: ['var(--md-sys-color-primary-container)', 'var(--md-sys-color-on-primary-container)'] }[tone];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: compact ? 8 : 12, padding: compact ? '24px 16px' : '48px 24px' }}>
      <span style={{ width: compact ? 56 : 72, height: compact ? 56 : 72, borderRadius: 999, background: c[0], color: c[1], display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 4 }}><Icon name={icon} size={compact ? 28 : 36} /></span>
      <div style={{ font: '600 ' + (compact ? 16 : 22) + 'px/' + (compact ? 24 : 28) + 'px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface)', textWrap: 'balance' }}>{title}</div>
      {children && <div style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', letterSpacing: '0.25px', color: 'var(--md-sys-color-on-surface-variant)', maxWidth: 300, textWrap: 'pretty' }}>{children}</div>}
      {actions && <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', justifyContent: 'center' }}>{actions}</div>}
    </div>
  );
}
