/**
 * ROTA — Spacing & Layout Tokens
 * Ported from docs/design-system/tokens/spacing.css.
 * 4dp base grid (1dp = 1 unit in React Native).
 */

export const spacing = {
  space0: 0,
  space2: 2,
  space4: 4,
  space8: 8,
  space12: 12,
  space16: 16,
  space20: 20,
  space24: 24,
  space28: 28,
  space32: 32,
  space40: 40,
  space48: 48,
  space56: 56,
  space64: 64,
  space72: 72,
  space80: 80,
  space96: 96,

  screenPadding: 16,
  cardPadding: 16,
  iconGap: 8,
  stackTight: 4,
  stackSm: 8,
  stackMd: 12,
  stackLg: 16,
  stackXl: 24,
  sectionGap: 24,
  formFieldGap: 16,
  touchTarget: 48,

  iconSizeSm: 18,
  iconSize: 24,
  iconSizeLg: 32,
  iconSizeXl: 40,

  windowMediumMin: 600,
  windowExpandedMin: 840,
  windowLargeMin: 1200,
  marginCompact: 16,
  marginMedium: 24,
  paneGap: 24,
  statusBarHeight: 24,
  gestureBarHeight: 24,
} as const;

export type Spacing = typeof spacing;
