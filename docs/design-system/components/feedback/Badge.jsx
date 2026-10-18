import React from 'react';

/** M3 badge. No `count` → small 6dp dot. `count` → large 16dp, caps at `max`+ (default 999+). Wrap an icon in `children` to anchor it. */
export function Badge({ count, max = 999, children, label }) {
  const dot = count == null;
  const text = !dot ? (count > max ? max + '+' : String(count)) : '';
  const b = (
    <span aria-label={label || (dot ? 'New' : text + ' new')} style={{ minWidth: dot ? 6 : 16, height: dot ? 6 : 16, padding: dot ? 0 : '0 4px', borderRadius: 8, boxSizing: 'border-box',
      background: 'var(--md-sys-color-error)', color: 'var(--md-sys-color-on-error)', font: '600 11px/16px var(--md-ref-typeface-brand)', letterSpacing: '0.5px', textAlign: 'center',
      fontVariantNumeric: 'tabular-nums', display: 'inline-block', flex: 'none',
      position: children ? 'absolute' : 'static', top: children ? (dot ? 0 : -4) : undefined, left: children ? (dot ? 'calc(100% - 6px)' : 'calc(100% - 12px)') : undefined }}>{text}</span>
  );
  if (!children) return b;
  return <span style={{ position: 'relative', display: 'inline-flex' }}>{children}{b}</span>;
}
