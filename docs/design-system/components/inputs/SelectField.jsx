import React from 'react';
import { Icon } from '../core/Icon.jsx';
import { TextField } from './TextField.jsx';

/** M3 exposed dropdown menu. `searchable` turns it into an autocomplete (filters as you type). */
export function SelectField({ label, options = [], value, onChange, variant = 'outlined', leadingIcon, supportingText, error, disabled, searchable = false, placeholder, containerColor }) {
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState('');
  const ref = React.useRef(null);
  const norm = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
  const cur = norm.find((o) => o.value === value);
  const list = searchable && q ? norm.filter((o) => o.label.toLowerCase().includes(q.toLowerCase())) : norm;
  React.useEffect(() => {
    if (!open) return;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div ref={ref} style={{ position: 'relative', width: '100%' }}
      onClick={() => !disabled && !searchable && setOpen((o) => !o)}>
      <TextField
        variant={variant} label={label} leadingIcon={leadingIcon} supportingText={supportingText} error={error} disabled={disabled}
        readOnly={!searchable} value={searchable && open ? q : (cur ? cur.label : '')} placeholder={placeholder} containerColor={containerColor}
        onChange={(v) => { setQ(v); setOpen(true); }} onFocus={() => searchable && setOpen(true)}
        trailingIcon={open ? 'arrow_drop_up' : 'arrow_drop_down'} onTrailingClick={(e) => { setOpen((o) => !o); }} trailingLabel={open ? 'Close options' : 'Show options'}
        inputStyle={{ cursor: searchable ? 'text' : 'pointer' }}
        style={{ pointerEvents: disabled ? 'none' : undefined }}
      />
      {open && (
        <div role="listbox" style={{ position: 'absolute', left: 0, right: 0, top: 60, zIndex: 20, maxHeight: 280, overflowY: 'auto', padding: '8px 0',
          background: 'var(--md-sys-color-surface-container)', borderRadius: 4, boxShadow: 'var(--md-sys-elevation-level2)' }}>
          {list.length === 0 && <div style={{ padding: '12px 16px', font: '400 14px/20px var(--md-ref-typeface-brand)', color: 'var(--md-sys-color-on-surface-variant)' }}>No matches for “{q}”</div>}
          {list.map((o) => (
            <div key={o.value} role="option" aria-selected={o.value === value} tabIndex={0}
              onClick={(e) => { e.stopPropagation(); onChange && onChange(o.value); setQ(''); setOpen(false); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { onChange && onChange(o.value); setOpen(false); } }}
              style={{ height: 48, display: 'flex', alignItems: 'center', gap: 12, padding: '0 12px', cursor: 'pointer',
                background: o.value === value ? 'var(--md-sys-color-secondary-container)' : 'transparent',
                color: o.value === value ? 'var(--md-sys-color-on-secondary-container)' : 'var(--md-sys-color-on-surface)',
                font: '400 16px/24px var(--md-ref-typeface-brand)', letterSpacing: '0.5px' }}>
              {o.icon && <Icon name={o.icon} size={24} />}
              <span style={{ flex: 1 }}>{o.label}</span>
              {o.value === value && <Icon name="check" size={20} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
