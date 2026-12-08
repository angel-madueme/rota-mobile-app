import React from 'react';
import { Icon } from '../core/Icon.jsx';
import { useInteraction, StateLayer } from '../core/StateLayer.jsx';

const mix = (v, p) => 'color-mix(in srgb, ' + v + ' ' + p + '%, transparent)';

/** M3 chip. type: assist · filter · input · suggestion. 32dp high, 8dp corners (full pill for filter). */
export function Chip({ type = 'assist', label, selected = false, leadingIcon, avatar, onClick, onRemove, elevated = false, disabled = false }) {
  const { hover, focus, pressed, handlers } = useInteraction(disabled);
  const isFilter = type === 'filter';
  const isSel = (isFilter || type === 'input') && selected;
  const fg = disabled ? mix('var(--md-sys-color-on-surface)', 38) : isSel ? 'var(--md-sys-color-on-secondary-container)' : type === 'assist' ? 'var(--md-sys-color-on-surface)' : 'var(--md-sys-color-on-surface-variant)';
  const bg = isSel ? (disabled ? mix('var(--md-sys-color-on-surface)', 12) : 'var(--md-sys-color-secondary-container)') : elevated ? 'var(--md-sys-color-surface-container-low)' : 'transparent';
  const border = isSel || elevated ? 'none' : '1px solid ' + (disabled ? mix('var(--md-sys-color-on-surface)', 12) : isFilter ? 'var(--md-sys-color-outline-variant)' : 'var(--md-sys-color-outline)');
  const radius = isFilter ? 'var(--md-sys-shape-corner-full)' : avatar ? 16 : 8;
  const lead = leadingIcon;
  const iconC = disabled ? fg : type === 'assist' ? 'var(--md-sys-color-text-primary-accessible)' : fg;
  return (
    <span style={{ display: 'inline-flex', height: 48, alignItems: 'center', flex: 'none' }}>
      <button type="button" disabled={disabled} onClick={onClick} {...handlers}
        aria-pressed={type === 'filter' ? selected : undefined}
        style={{ position: 'relative', overflow: 'hidden', height: 32, display: 'inline-flex', alignItems: 'center', gap: 8,
          padding: '0 ' + (onRemove ? 8 : 16) + 'px 0 ' + (avatar ? 4 : lead ? 8 : 16) + 'px', borderRadius: radius, border, background: bg, color: fg,
          boxShadow: elevated ? 'var(--md-sys-elevation-level1)' : 'none', cursor: disabled ? 'default' : 'pointer',
          font: '600 14px/20px var(--md-ref-typeface-brand)', letterSpacing: '0.1px', whiteSpace: 'nowrap',
          outline: focus ? '3px solid var(--md-sys-color-secondary)' : 'none', outlineOffset: 2 }}>
        {!disabled && <StateLayer color={fg} hover={hover} focus={focus} pressed={pressed} />}
        {avatar && <span style={{ width: 24, height: 24, borderRadius: 12, overflow: 'hidden', flex: 'none', display: 'flex' }}>{avatar}</span>}
        {!avatar && lead && <Icon name={lead} size={18} color={iconC} />}
        <span style={{ position: 'relative' }}>{label}</span>
        {onRemove && (
          <span role="button" tabIndex={0} aria-label={'Remove ' + label} onClick={(e) => { e.stopPropagation(); onRemove(); }}
            style={{ display: 'flex', width: 18, height: 18, alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
            <Icon name="close" size={18} />
          </span>
        )}
      </button>
    </span>
  );
}
