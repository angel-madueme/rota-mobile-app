import React from 'react';
import { Icon } from '../core/Icon.jsx';

/** M3 snackbar: brief, bottom, inverse surface. Optional single action + close. 4 to 10s; never for critical info. 12dp corners (medium shape). */
export function Snackbar({ message, action, onAction, onClose, twoLine = false, style }) {
  return (
    <div role="status" aria-live="polite" style={{ display: 'flex', alignItems: twoLine ? 'flex-start' : 'center', flexDirection: twoLine ? 'column' : 'row', gap: twoLine ? 0 : 4, minHeight: 48,
      padding: twoLine ? '14px 8px 4px 16px' : '0 8px 0 16px', borderRadius: 12, background: 'var(--md-sys-color-inverse-surface)', color: 'var(--md-sys-color-inverse-on-surface)',
      boxShadow: 'var(--md-sys-elevation-level3)', maxWidth: 560, boxSizing: 'border-box', ...style }}>
      <span style={{ flex: 1, font: '400 14px/20px var(--md-ref-typeface-brand)', letterSpacing: '0.25px', padding: twoLine ? 0 : '14px 0' }}>{message}</span>
      <span style={{ display: 'flex', alignItems: 'center', alignSelf: twoLine ? 'flex-end' : 'auto' }}>
        {action && <button type="button" onClick={onAction} style={{ height: 40, padding: '0 12px', border: 'none', borderRadius: 20, background: 'transparent', color: 'var(--md-sys-color-inverse-primary)', font: '600 14px/20px var(--md-ref-typeface-brand)', cursor: 'pointer' }}>{action}</button>}
        {onClose && <button type="button" aria-label="Dismiss" onClick={onClose} style={{ width: 40, height: 40, border: 'none', borderRadius: 20, background: 'transparent', color: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}><Icon name="close" size={24} /></button>}
      </span>
    </div>
  );
}
