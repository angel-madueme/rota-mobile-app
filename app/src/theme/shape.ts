/**
 * ROTA — Shape Tokens
 * Ported from docs/design-system/tokens/shape.css.
 * M3 corner radius scale.
 */

export const shape = {
  none: 0,
  extraSmall: 4,
  small: 8,
  medium: 12,
  large: 16,
  largeIncreased: 20,
  extraLarge: 28,
  extraLargeIncreased: 32,
  extraExtraLarge: 48,
  full: 9999,
} as const;

export type Shape = typeof shape;
