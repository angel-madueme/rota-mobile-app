import React from 'react';
import { Icon } from '../core/Icon.jsx';
import { Button } from '../actions/Button.jsx';
import { IconButton } from '../actions/IconButton.jsx';

function useEsc(open, onClose) {
  React.useEffect(() => {
    if (!open || !onClose) return;
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k);
  }, [open, onClose]);
}

/**
 * M3 dialog. Basic (28dp corners, 24dp padding, actions end-aligned: dismissive then confirming).
 * `fullScreen` for complex forms on compact windows. `destructive` styles the confirm action.
 * Renders absolutely inside the nearest positioned ancestor (the app frame); `inline` renders the panel only.
 */
export function Dialog({ open = true, onClose, icon, title, children, confirmLabel, onConfirm, dismissLabel = 'Cancel', onDismiss, destructive = false, fullScreen = false, inline = false, confirmDisabled = false }) {
  useEsc(open, onClose);
  if (!open) return null;
  const dismiss = onDismiss || onClose;
  if (fullScreen) {
    return (
      <div role="dialog" aria-modal="true" aria-label={title} style={{ position: inline ? 'relative' : 'absolute', inset: 0, zIndex: 40, background: 'var(--md-sys-color-surface)', display: 'flex', flexDirection: 'column', height: inline ? '100%' : undefined }}>
        <div style={{ height: 56, display: 'flex', alignItems: 'center', gap: 4, padding: '0 8px 0 4px' }}>
          <IconButton icon="close" label="Close" onClick={onClose} />
          <div style={{ flex: 1, font: '600 22px/28px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface)' }}>{title}</div>
          {confirmLabel && <Button variant="text" onClick={onConfirm} disabled={confirmDisabled}>{confirmLabel}</Button>}
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '8px 16px 24px', color: 'var(--md-sys-color-on-surface)' }}>{children}</div>
      </div>
    );
  }
  const panel = (
    <div role="alertdialog" aria-modal="true" aria-labelledby="dlg-t" style={{ position: 'relative', width: 'min(312px, calc(100% - 48px))', minWidth: 280, maxWidth: 560, padding: 24, boxSizing: 'border-box',
      borderRadius: 28, background: 'var(--md-sys-color-surface-container-high)', boxShadow: 'var(--md-sys-elevation-level3)', display: 'flex', flexDirection: 'column', gap: 16,
      textAlign: icon ? 'center' : 'left', alignItems: icon ? 'center' : 'stretch' }}>
      {icon && <Icon name={icon} size={24} color={destructive ? 'var(--md-sys-color-text-error)' : 'var(--md-sys-color-secondary)'} />}
      {title && <div id="dlg-t" style={{ font: '600 24px/32px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface)' }}>{title}</div>}
      <div style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', letterSpacing: '0.25px', color: 'var(--md-sys-color-on-surface-variant)', textAlign: 'left', alignSelf: 'stretch' }}>{children}</div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 8, alignSelf: 'stretch', flexWrap: 'wrap' }}>
        {dismissLabel && <Button variant="text" onClick={dismiss}>{dismissLabel}</Button>}
        {confirmLabel && <Button variant={destructive ? 'filled' : 'text'} destructive={destructive} onClick={onConfirm} disabled={confirmDisabled}>{confirmLabel}</Button>}
      </div>
    </div>
  );
  if (inline) return panel;
  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 40, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={onClose} aria-hidden="true" style={{ position: 'absolute', inset: 0, background: 'var(--md-sys-color-scrim)', opacity: 0.32 }} />
      {panel}
    </div>
  );
}

/**
 * M3 bottom sheet. modal (scrim, drag handle, 28dp top corners) or standard (no scrim, co-exists with content).
 * Back / scrim tap / swipe-down dismiss. Max width 640dp on larger windows.
 */
export function BottomSheet({ open = true, onClose, title, children, modal = true, handle = true, inline = false, actions }) {
  useEsc(open, onClose);
  if (!open) return null;
  const panel = (
    <div role="dialog" aria-modal={modal || undefined} aria-label={title} style={{ position: inline ? 'relative' : 'absolute', left: 0, right: 0, bottom: 0, margin: '0 auto', maxWidth: 640, maxHeight: '90%', display: 'flex', flexDirection: 'column',
      background: 'var(--md-sys-color-surface-container-low)', borderRadius: '28px 28px 0 0', boxShadow: modal ? 'var(--md-sys-elevation-level1)' : 'var(--md-sys-elevation-level1)', zIndex: 1 }}>
      {handle && <div style={{ display: 'flex', justifyContent: 'center', padding: '16px 0 8px' }}><span aria-hidden="true" style={{ width: 32, height: 4, borderRadius: 2, background: 'var(--md-sys-color-on-surface-variant)', opacity: 0.4 }} /></div>}
      {title && <div style={{ padding: (handle ? 8 : 24) + 'px 24px 8px', font: '600 22px/28px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface)' }}>{title}</div>}
      <div style={{ overflowY: 'auto', padding: '8px 0 16px', color: 'var(--md-sys-color-on-surface)' }}>{children}</div>
      {actions && <div style={{ display: 'flex', gap: 12, padding: '16px 24px 24px', borderTop: '1px solid var(--md-sys-color-outline-variant)' }}>{actions}</div>}
      {!actions && <div style={{ height: 24 }} aria-hidden="true" />}
    </div>
  );
  if (!modal || inline) return panel;
  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 40 }}>
      <div onClick={onClose} aria-hidden="true" style={{ position: 'absolute', inset: 0, background: 'var(--md-sys-color-scrim)', opacity: 0.32 }} />
      {panel}
    </div>
  );
}
