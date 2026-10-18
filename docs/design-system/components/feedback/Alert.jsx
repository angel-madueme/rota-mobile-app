import React from 'react';
import { Icon } from '../core/Icon.jsx';
import { Button } from '../actions/Button.jsx';

export const TONE = {
  success: { icon: 'check_circle', bg: 'var(--md-sys-color-success-container)', fg: 'var(--md-sys-color-on-success-container)', accent: 'var(--md-sys-color-text-success)' },
  warning: { icon: 'warning', bg: 'var(--md-sys-color-warning-container)', fg: 'var(--md-sys-color-on-warning-container)', accent: 'var(--md-sys-color-text-warning)' },
  error: { icon: 'error', bg: 'var(--md-sys-color-error-container)', fg: 'var(--md-sys-color-on-error-container)', accent: 'var(--md-sys-color-text-error)' },
  info: { icon: 'info', bg: 'var(--md-sys-color-info-container)', fg: 'var(--md-sys-color-on-info-container)', accent: 'var(--md-sys-color-text-info)' },
  neutral: { icon: 'info', bg: 'var(--md-sys-color-surface-container-high)', fg: 'var(--md-sys-color-on-surface)', accent: 'var(--md-sys-color-on-surface-variant)' },
};

/** Rota inline alert (in-content message). tone: success · warning · error · info. Icon + text, never colour alone. */
export function Alert({ tone = 'info', title, children, action, onAction, onClose, icon }) {
  const t = TONE[tone];
  return (
    <div role={tone === 'error' || tone === 'warning' ? 'alert' : 'status'} style={{ display: 'flex', gap: 12, padding: '12px 16px', borderRadius: 12, background: t.bg, color: t.fg, alignItems: 'flex-start' }}>
      <Icon name={icon || t.icon} fill size={24} color={t.fg} />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2, paddingTop: 2 }}>
        {title && <div style={{ font: '600 14px/20px var(--md-ref-typeface-brand)', letterSpacing: '0.1px' }}>{title}</div>}
        {children && <div style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', letterSpacing: '0.25px' }}>{children}</div>}
        {action && <button type="button" onClick={onAction} style={{ alignSelf: 'flex-start', marginTop: 4, marginLeft: -8, height: 36, padding: '0 8px', border: 'none', borderRadius: 18, background: 'transparent', color: t.fg, font: '600 14px/20px var(--md-ref-typeface-brand)', textDecoration: 'underline', textUnderlineOffset: 3, cursor: 'pointer' }}>{action}</button>}
      </div>
      {onClose && <button type="button" aria-label="Dismiss" onClick={onClose} style={{ width: 32, height: 32, margin: '-4px -8px 0 0', border: 'none', borderRadius: 16, background: 'transparent', color: t.fg, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}><Icon name="close" size={20} /></button>}
    </div>
  );
}

/** M3 banner: prominent, persistent message at the top of a screen with 1–2 text actions. Stays until dismissed or resolved. */
export function Banner({ icon, tone, children, actions = [] }) {
  const t = tone ? TONE[tone] : null;
  return (
    <div role="status" style={{ background: t ? t.bg : 'var(--md-sys-color-surface-container-low)', color: t ? t.fg : 'var(--md-sys-color-on-surface)', borderBottom: '1px solid var(--md-sys-color-outline-variant)', padding: '16px 16px 8px' }}>
      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        {(icon || t) && <span style={{ width: 40, height: 40, borderRadius: 20, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', background: t ? 'var(--md-sys-color-surface)' : 'var(--md-sys-color-primary-container)', color: t ? t.accent : 'var(--md-sys-color-on-primary-container)' }}><Icon name={icon || t.icon} fill /></span>}
        <div style={{ flex: 1, font: '400 14px/20px var(--md-ref-typeface-brand)', letterSpacing: '0.25px', paddingTop: 10 }}>{children}</div>
      </div>
      {actions.length > 0 && <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>{actions.map((a, i) => <Button key={i} variant="text" onClick={a.onClick}>{a.label}</Button>)}</div>}
    </div>
  );
}
