/**
 * ROTA — Elevation Tokens
 * Ported from docs/design-system/tokens/elevation.css and design-system.md §3.5.
 * Android elevation levels (0, 1, 3, 6, 8, 12dp) with slate-tinted shadow.
 */

export const elevation = {
  level0: 0,
  level1: 1,
  level2: 3,
  level3: 6,
  level4: 8,
  level5: 12,
} as const;

export const shadowColor = {
  light: '#0F172A',
  dark: '#000000',
} as const;

export type Elevation = typeof elevation;
