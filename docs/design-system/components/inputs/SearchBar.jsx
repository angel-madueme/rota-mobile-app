import React from 'react';
import { Icon } from '../core/Icon.jsx';

/** M3 search bar: 56dp, full-rounded, surface-container-high. Leading search/back, optional trailing slot. */
export function SearchBar({ placeholder = 'Search', value, onChange, onBack, trailing, autoFocus }) {
  const [inner, setInner] = React.useState('');
  const v = value !== undefined ? value : inner;
  return (
    <div role="search" style={{ height: 56, display: 'flex', alignItems: 'center', gap: 4, padding: '0 4px', borderRadius: 28,
      background: 'var(--md-sys-color-surface-container-high)', color: 'var(--md-sys-color-on-surface)', width: '100%' }}>
      <button type="button" onClick={onBack} aria-label={onBack ? 'Back' : 'Search'} tabIndex={onBack ? 0 : -1}
        style={{ width: 48, height: 48, border: 'none', background: 'transparent', borderRadius: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--md-sys-color-on-surface)', cursor: onBack ? 'pointer' : 'default' }}>
        <Icon name={onBack ? 'arrow_back' : 'search'} />
      </button>
      <input value={v} placeholder={placeholder} autoFocus={autoFocus} aria-label={placeholder}
        onChange={(e) => { if (value === undefined) setInner(e.target.value); onChange && onChange(e.target.value); }}
        style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', color: 'inherit', font: '400 16px/24px var(--md-ref-typeface-brand)', letterSpacing: '0.5px' }} />
      {v ? (
        <button type="button" aria-label="Clear search" onClick={() => { if (value === undefined) setInner(''); onChange && onChange(''); }}
          style={{ width: 48, height: 48, border: 'none', background: 'transparent', borderRadius: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--md-sys-color-on-surface-variant)', cursor: 'pointer' }}>
          <Icon name="close" />
        </button>
      ) : trailing}
    </div>
  );
}
