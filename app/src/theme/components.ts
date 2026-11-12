/**
 * ROTA — Component Sizing Tokens
 * Ported from docs/design-system/tokens/components.css.
 * Semantic reference dimensions for all Rota controls.
 */

import { shape } from './shape';

const baseComponentTokens = {
  buttonHeight: 40,
  buttonHeightCta: 48,
  buttonPaddingX: 24,
  buttonPaddingXIcon: 16,
  buttonIconSize: 18,
  buttonIconGap: 8,
  buttonRadius: shape.full,

  iconButtonSize: 40,
  iconStrokeWidth: 2,

  fabSizeSmall: 40,
  fabSize: 56,
  fabSizeLarge: 96,

  segmentedHeight: 40,

  textfieldHeight: 56,
  textfieldPaddingX: 16,
  textfieldIconGap: 8,
  textfieldRadius: shape.medium, // 12dp

  cardRadius: shape.large, // 16dp

  chipHeight: 32,
  chipPaddingX: 16,
  chipGap: 8,
  chipRadius: shape.small, // 8dp

  listItemHeight1: 56,
  listItemHeight2: 72,
  listItemHeight3: 88,

  topAppBarHeight: 64,
  topAppBarHeightMedium: 112,
  topAppBarHeightLarge: 152,

  navBarHeight: 80,
  navIndicatorWidth: 64,
  navIndicatorHeight: 32,
  navRailWidth: 80,
  navDrawerWidth: 360,

  tabHeight: 48,

  dialogRadius: shape.extraLarge, // 28dp
  dialogPadding: 24,

  sheetRadius: shape.extraLarge, // 28dp

  menuRadius: shape.extraSmall, // 4dp
  menuItemHeight: 48,

  snackbarRadius: shape.extraSmall, // 4dp

  badgeSizeSmall: 6,
  badgeSizeLarge: 16,

  progressTrack: 4,

  switchTrackWidth: 52,
  switchTrackHeight: 32,

  avatarSize: 40,
} as const;

export const componentTokens = {
  ...baseComponentTokens,
  buttonHeightForm: baseComponentTokens.textfieldHeight,
} as const;

export type ComponentTokens = typeof componentTokens;
