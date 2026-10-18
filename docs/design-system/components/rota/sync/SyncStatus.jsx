import React from 'react';
import { Icon } from '../../core/Icon.jsx';
import { CircularProgress } from '../../feedback/LinearProgress.jsx';

const STATES = {
  offline: { icon: 'cloud_off', bg: 'var(--rota-offline-bg)', fg: 'var(--rota-offline-fg)', title: "You're offline", body: 'Showing your schedule from {t}. Changes will sync when you reconnect.' },
  reconnecting: { icon: 'wifi_find', bg: 'var(--rota-offline-bg)', fg: 'var(--rota-offline-fg)', title: 'Reconnecting…', body: 'Showing your schedule from {t}.' },
  syncing: { icon: 'sync', bg: 'var(--rota-syncing-bg)', fg: 'var(--rota-syncing-fg)', title: 'Syncing changes', body: '{n} of {total} updates sent' },
  synced: { icon: 'cloud_done', bg: 'var(--md-sys-color-success-container)', fg: 'var(--md-sys-color-on-success-container)', title: 'Schedule up to date', body: 'Last updated {t}' },
  failed: { icon: 'sync_problem', bg: 'var(--md-sys-color-error-container)', fg: 'var(--md-sys-color-on-error-container)', title: "Couldn't sync 2 changes", body: 'Your edits are saved on this phone. Check your connection and retry.' },
};

/**
 * Rota offline & sync status strip (sits under the top app bar).
 * state: offline · reconnecting · syncing · synced · failed. `progress` 0–1 for syncing.
 */
export function SyncStatus({ state = 'offline', lastUpdated = '08:42 today', progress, done = 3, total = 5, title, body, onRetry }) {
  const s = STATES[state];
  const fill = (str) => str.replace('{t}', lastUpdated).replace('{n}', done).replace('{total}', total);
  return (
    <div role="status" aria-live="polite" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 8px 10px 16px', minHeight: 48, background: s.bg, color: s.fg }}>
      {state === 'syncing' || state === 'reconnecting' ? <CircularProgress size={20} stroke={2.5} value={state === 'syncing' ? progress : undefined} color="currentColor" label={s.title} /> : <Icon name={s.icon} size={20} />}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ font: '600 14px/20px var(--md-ref-typeface-brand)', letterSpacing: '0.1px' }}>{title || s.title}</div>
        <div style={{ font: '400 12px/16px var(--md-ref-typeface-brand)', letterSpacing: '0.4px', opacity: 0.9, fontVariantNumeric: 'tabular-nums' }}>{fill(body || s.body)}</div>
      </div>
      {(state === 'failed' || state === 'offline') && onRetry && (
        <button type="button" onClick={onRetry} style={{ height: 40, padding: '0 12px', border: 'none', borderRadius: 20, background: 'transparent', color: 'inherit', font: '600 14px/20px var(--md-ref-typeface-brand)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
          <Icon name="refresh" size={18} />{state === 'failed' ? 'Retry sync' : 'Retry'}
        </button>
      )}
    </div>
  );
}

/** Compact "last updated / cached" chip for headers and lists. */
export function LastUpdated({ time = '08:42', cached = false }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, font: '400 12px/16px var(--md-ref-typeface-brand)', letterSpacing: '0.4px', color: 'var(--md-sys-color-on-surface-variant)', fontVariantNumeric: 'tabular-nums' }}>
      <Icon name={cached ? 'offline_pin' : 'update'} size={16} />{cached ? 'Saved offline · ' + time : 'Updated ' + time}
    </span>
  );
}
