import React from 'react';

/** Material Symbols Outlined glyph. Decorative by default (aria-hidden); pass `label` to expose it. */
export function Icon({ name, size = 24, fill = false, weight = 400, grade = 0, color, label, style }) {
  return (
    <span
      className="material-symbols-outlined"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{
        fontSize: size, width: size, height: size, lineHeight: 1, flex: 'none',
        color: color || 'inherit', overflow: 'hidden',
        fontVariationSettings: "'FILL' " + (fill ? 1 : 0) + ", 'wght' " + weight + ", 'GRAD' " + grade + ", 'opsz' " + Math.min(48, Math.max(20, size)),
        ...style,
      }}
    >{name}</span>
  );
}
