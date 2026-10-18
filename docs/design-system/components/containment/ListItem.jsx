import React from 'react';
import { Icon } from '../core/Icon.jsx';
import { useInteraction, StateLayer } from '../core/StateLayer.jsx';

/**
 * M3 list item. 1-line 56dp · 2-line 72dp · 3-line 88dp.
 * leading: icon name | ReactNode (Avatar, image) ; trailing: ReactNode | string (meta text) ; trailingIcon: icon name.
 */
export function ListItem({ headline, supporting, overline, leadingIcon, leading, trailing, trailingIcon, onClick, selected = false, disabled = false, lines, divider = false, style }) {
  const interactive = !!onClick && !disabled;
  const { hover, focus, pressed, handlers } = useInteraction(!interactive);
  const n = lines || (supporting && (overline || String(supporting).length > 44) ? 3 : supporting ? 2 : 1);
  const h = n === 3 ? 88 : n === 2 ? 72 : 56;
  const Tag = interactive ? 'button' : 'div';
  return (
    <Tag type={interactive ? 'button' : undefined} onClick={interactive ? onClick : undefined} aria-current={selected || undefined} {...handlers}
      style={{ position: 'relative', overflow: 'hidden', display: 'flex', alignItems: n === 3 ? 'flex-start' : 'center', gap: 16, minHeight: h, width: '100%',
        padding: (n === 3 ? 12 : 8) + 'px 16px', border: 'none', borderBottom: divider ? '1px solid var(--md-sys-color-outline-variant)' : 'none', textAlign: 'left',
        background: selected ? 'var(--md-sys-color-secondary-container)' : 'transparent', color: 'var(--md-sys-color-on-surface)', font: 'inherit',
        cursor: interactive ? 'pointer' : 'default', opacity: disabled ? 0.38 : 1, outline: focus ? '3px solid var(--md-sys-color-secondary)' : 'none', outlineOffset: -3, ...style }}>
      {interactive && <StateLayer color="var(--md-sys-color-on-surface)" hover={hover} focus={focus} pressed={pressed} />}
      {leadingIcon && <Icon name={leadingIcon} color="var(--md-sys-color-on-surface-variant)" />}
      {leading}
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', position: 'relative' }}>
        {overline && <span style={{ font: '600 12px/16px var(--md-ref-typeface-brand)', letterSpacing: '0.5px', color: 'var(--md-sys-color-on-surface-variant)' }}>{overline}</span>}
        <span style={{ font: '400 16px/24px var(--md-ref-typeface-brand)', letterSpacing: '0.5px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{headline}</span>
        {supporting && <span style={{ font: '400 14px/20px var(--md-ref-typeface-brand)', letterSpacing: '0.25px', color: 'var(--md-sys-color-on-surface-variant)',
          display: '-webkit-box', WebkitLineClamp: n === 3 ? 2 : 1, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{supporting}</span>}
      </span>
      {typeof trailing === 'string'
        ? <span style={{ font: '600 11px/16px var(--md-ref-typeface-brand)', letterSpacing: '0.5px', color: 'var(--md-sys-color-on-surface-variant)', fontVariantNumeric: 'tabular-nums', position: 'relative' }}>{trailing}</span>
        : trailing}
      {trailingIcon && <Icon name={trailingIcon} color="var(--md-sys-color-on-surface-variant)" />}
    </Tag>
  );
}

/** M3 divider. inset: 'none' | 'start' (16dp) | 'middle'. */
export function Divider({ inset = 'none', vertical = false }) {
  if (vertical) return <span role="separator" aria-orientation="vertical" style={{ width: 1, alignSelf: 'stretch', background: 'var(--md-sys-color-outline-variant)' }} />;
  return <hr style={{ border: 'none', height: 1, margin: 0, marginLeft: inset === 'none' ? 0 : 16, marginRight: inset === 'middle' ? 16 : 0, background: 'var(--md-sys-color-outline-variant)' }} />;
}
