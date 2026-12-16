/**
 * ROTA — Color Tokens
 * Ported from docs/design-system/tokens/colors.css and product.css.
 * Exact values matching the locked brand decisions and approved exceptions (AX-01, AX-02).
 */

/**
 * Locked brand reference hexes (never modified).
 */
export const brandColors = {
  primary: '#0EACCC',
  secondary: '#6256B8',
  success: '#16A36D',
  warning: '#E89B20',
  error: '#DC4C55',
  info: '#376BE6',
  textPrimary: '#0F172A',
  textSecondary: '#64748B',
  border: '#E2E8F0',
  background: '#F7FBFC',
  surface: '#FFFFFF',
} as const;

/**
 * Tonal palettes (primitive tokens) generated via Material Color Utilities (HCT).
 */
export const tonalPalettes = {
  primary: {
    0: '#000000',
    4: '#001116',
    6: '#00161C',
    10: '#001F27',
    12: '#00232C',
    17: '#002F39',
    20: '#003641',
    22: '#003A47',
    24: '#003F4D',
    30: '#004E5E',
    35: '#005B6D',
    40: '#00677C',
    50: '#00829B',
    55: '#0090AC',
    60: '#009EBC',
    70: '#30BADA',
    80: '#57D6F7',
    87: '#94E6FF',
    90: '#B0ECFF',
    92: '#C2F0FF',
    94: '#D2F3FF',
    95: '#DAF5FF',
    96: '#E2F7FF',
    98: '#F1FBFF',
    99: '#F9FDFF',
    100: '#FFFFFF',
  },
  secondary: {
    0: '#000000',
    4: '#0C0040',
    6: '#10004E',
    10: '#180065',
    12: '#1B0070',
    17: '#26137B',
    20: '#2D1C81',
    22: '#322285',
    24: '#36278A',
    30: '#443798',
    35: '#5044A5',
    40: '#5C50B2',
    50: '#756ACD',
    55: '#8276DB',
    60: '#8F84E9',
    70: '#AA9FFF',
    80: '#C7BFFF',
    87: '#DCD5FF',
    90: '#E5DEFF',
    92: '#EAE5FF',
    94: '#F0EBFF',
    95: '#F3EEFF',
    96: '#F6F1FF',
    98: '#FCF8FF',
    99: '#FFFBFF',
    100: '#FFFFFF',
  },
  tertiary: {
    0: '#000000',
    4: '#070B29',
    6: '#0C112E',
    10: '#141937',
    12: '#191D3B',
    17: '#232846',
    20: '#2A2E4D',
    22: '#2E3352',
    24: '#323756',
    30: '#404565',
    35: '#4C5071',
    40: '#585C7E',
    50: '#717598',
    55: '#7D81A5',
    60: '#8A8EB3',
    70: '#A5A9CE',
    80: '#C0C4EB',
    87: '#D4D7FF',
    90: '#DEE0FF',
    92: '#E6E6FF',
    94: '#EDECFF',
    95: '#F0EFFF',
    96: '#F4F2FF',
    98: '#FBF8FF',
    99: '#FFFBFF',
    100: '#FFFFFF',
  },
  neutral: {
    0: '#000000',
    4: '#0B0E13',
    6: '#111418',
    10: '#191C20',
    12: '#1D2024',
    17: '#272A2F',
    20: '#2E3035',
    22: '#32353A',
    24: '#37393E',
    30: '#44474C',
    35: '#505258',
    40: '#5C5E64',
    50: '#75777D',
    55: '#828489',
    60: '#8F9196',
    70: '#A9ABB1',
    80: '#C5C6CC',
    87: '#D8DAE0',
    90: '#E1E2E8',
    92: '#E7E8EE',
    94: '#ECEDF4',
    95: '#EFF0F7',
    96: '#F2F3FA',
    98: '#F8F9FF',
    99: '#FDFCFF',
    100: '#FFFFFF',
  },
  neutralVariant: {
    0: '#000000',
    4: '#070F18',
    6: '#0C141E',
    10: '#141C26',
    12: '#18202B',
    17: '#232A35',
    20: '#29313C',
    22: '#2E3540',
    24: '#323A45',
    30: '#404753',
    35: '#4B535F',
    40: '#575F6B',
    50: '#707884',
    55: '#7D8491',
    60: '#89919E',
    70: '#A4ACB9',
    80: '#BFC7D5',
    87: '#D3DAE9',
    90: '#DBE3F1',
    92: '#E1E8F7',
    94: '#E7EEFD',
    95: '#EAF1FF',
    96: '#EFF4FF',
    98: '#F8F9FF',
    99: '#FDFCFF',
    100: '#FFFFFF',
  },
  error: {
    0: '#000000',
    4: '#270003',
    6: '#310005',
    10: '#410009',
    12: '#48000B',
    17: '#5C0010',
    20: '#680014',
    22: '#700016',
    24: '#790019',
    30: '#8E0F23',
    35: '#9F1E2D',
    40: '#B02B38',
    50: '#D2454E',
    55: '#E3515A',
    60: '#F45E65',
    70: '#FF888A',
    80: '#FFB3B2',
    87: '#FFCECD',
    90: '#FFDAD9',
    92: '#FFE1E0',
    94: '#FFE9E8',
    95: '#FFEDEC',
    96: '#FFF0EF',
    98: '#FFF8F7',
    99: '#FFFBFF',
    100: '#FFFFFF',
  },
  success: {
    0: '#000000',
    4: '#001208',
    6: '#00180C',
    10: '#002112',
    12: '#002515',
    17: '#00311D',
    20: '#003822',
    22: '#003D26',
    24: '#004229',
    30: '#005234',
    35: '#005F3D',
    40: '#006C46',
    50: '#008859',
    55: '#009763',
    60: '#1AA56E',
    70: '#43C087',
    80: '#62DDA1',
    87: '#77F1B4',
    90: '#80FABC',
    92: '#89FFC2',
    94: '#AFFFD1',
    95: '#BFFFD9',
    96: '#CEFFE0',
    98: '#E8FFEE',
    99: '#F4FFF5',
    100: '#FFFFFF',
  },
  warning: {
    0: '#000000',
    4: '#180B00',
    6: '#1F1000',
    10: '#2A1800',
    12: '#2F1B00',
    17: '#3D2500',
    20: '#462A00',
    22: '#4C2E00',
    24: '#523200',
    30: '#643F00',
    35: '#744900',
    40: '#845400',
    50: '#A56A00',
    55: '#B67600',
    60: '#C88200',
    70: '#E89B20',
    80: '#FFB959',
    87: '#FFD29D',
    90: '#FFDDB6',
    92: '#FFE4C6',
    94: '#FFEBD6',
    95: '#FFEEDD',
    96: '#FFF1E5',
    98: '#FFF8F4',
    99: '#FFFBFF',
    100: '#FFFFFF',
  },
  info: {
    0: '#000000',
    4: '#000B2E',
    6: '#001039',
    10: '#00174A',
    12: '#001B53',
    17: '#002469',
    20: '#002A76',
    22: '#002E80',
    24: '#003289',
    30: '#003EA6',
    35: '#0049BF',
    40: '#1655D0',
    50: '#3C6FEB',
    55: '#4C7DF8',
    60: '#608BFF',
    70: '#8BA8FF',
    80: '#B3C5FF',
    87: '#CFD9FF',
    90: '#DBE1FF',
    92: '#E3E7FF',
    94: '#EAEDFF',
    95: '#EEF0FF',
    96: '#F2F3FF',
    98: '#FAF8FF',
    99: '#FEFBFF',
    100: '#FFFFFF',
  },
} as const;

/**
 * State layer opacities (M3 standard).
 */
export const stateLayerOpacity = {
  hover: 0.08,
  focus: 0.1,
  pressed: 0.1,
  dragged: 0.16,
  disabledContent: 0.38,
  disabledContainer: 0.12,
} as const;

/**
 * Common color theme definition shape.
 */
export interface ColorTheme {
  primary: string;
  onPrimary: string;
  primaryContainer: string;
  onPrimaryContainer: string;
  primaryFixed: string;
  primaryFixedDim: string;
  onPrimaryFixed: string;
  onPrimaryFixedVariant: string;

  secondary: string;
  onSecondary: string;
  secondaryContainer: string;
  onSecondaryContainer: string;

  managerContainer: string;
  onManagerContainer: string;

  tertiary: string;
  onTertiary: string;
  tertiaryContainer: string;
  onTertiaryContainer: string;

  error: string;
  onError: string;
  errorContainer: string;
  onErrorContainer: string;

  success: string;
  onSuccess: string;
  successContainer: string;
  onSuccessContainer: string;

  warning: string;
  onWarning: string;
  warningContainer: string;
  onWarningContainer: string;

  info: string;
  onInfo: string;
  infoContainer: string;
  onInfoContainer: string;

  background: string;
  onBackground: string;
  surface: string;
  onSurface: string;
  surfaceVariant: string;
  onSurfaceVariant: string;
  surfaceDim: string;
  surfaceBright: string;
  surfaceContainerLowest: string;
  surfaceContainerLow: string;
  surfaceContainer: string;
  surfaceContainerHigh: string;
  surfaceContainerHighest: string;
  surfaceTint: string;

  outline: string;
  outlineVariant: string;
  inverseSurface: string;
  inverseOnSurface: string;
  inversePrimary: string;
  scrim: string;
  shadow: string;

  // Accessible text colors
  textError: string;
  textSuccess: string;
  textWarning: string;
  textInfo: string;
  textPrimaryAccessible: string;

  // Rota button roles (AX-01 exception preserved)
  buttonFilledBg: string;
  buttonFilledLabel: string;
  buttonFilledBgHover: string;
  buttonFilledBgPressed: string;
  buttonFilledBgAccessible: string;
  cardSurface: string;
  buttonDestructiveBg: string;
  buttonDestructiveLabel: string;

  // Product status tokens (product.css)
  shiftAssignedBg: string;
  shiftAssignedFg: string;
  shiftAssignedAccent: string;
  shiftUnassignedBg: string;
  shiftUnassignedFg: string;
  shiftUnassignedAccent: string;
  shiftMineBg: string;
  shiftMineFg: string;
  shiftMineAccent: string;

  swapPendingBg: string;
  swapPendingFg: string;
  swapPendingAccent: string;
  swapApprovedBg: string;
  swapApprovedFg: string;
  swapRejectedBg: string;
  swapRejectedFg: string;
  swapCancelledBg: string;
  swapCancelledFg: string;

  offlineBg: string;
  offlineFg: string;
  syncingBg: string;
  syncingFg: string;

  subscriptionPendingPaymentBg: string;
  subscriptionPendingPaymentFg: string;
  subscriptionActiveBg: string;
  subscriptionActiveFg: string;
  subscriptionPastDueBg: string;
  subscriptionPastDueFg: string;
  subscriptionRestrictedBg: string;
  subscriptionRestrictedFg: string;

  roleOwnerBg: string;
  roleOwnerFg: string;
  roleManagerBg: string;
  roleManagerFg: string;
  roleStaffBg: string;
  roleStaffFg: string;
  shiftOfferPendingBg: string;
  shiftOfferPendingFg: string;
  shiftNeedsCoverBg: string;
  shiftNeedsCoverFg: string;
  shiftOpenBg: string;
  shiftOpenFg: string;

  // Onboarding page tokens (Phase 10b-6 Designer Version)
  onboardingPage1Bg: string;
  onboardingPage1Stage: string;
  onboardingPage1Dots: string;
  onboardingPage1Text: string;
  onboardingPage2Bg: string;
  onboardingPage2Stage: string;
  onboardingPage2Dots: string;
  onboardingPage2Text: string;
  onboardingPage3Bg: string;
  onboardingPage3Stage: string;
  onboardingPage3Dots: string;
  onboardingPage3Text: string;

  // Approved soft top wash for entry screens (Decision 0054)
  entryWashStart: string;
  entryWashEnd: string;
}

/**
 * Light theme semantic colors.
 */
export const lightColors: ColorTheme = {
  primary: '#0EACCC',
  onPrimary: '#FFFFFF',
  primaryContainer: '#B0ECFF',
  onPrimaryContainer: '#004E5E',
  primaryFixed: '#B0ECFF',
  primaryFixedDim: '#57D6F7',
  onPrimaryFixed: '#001F27',
  onPrimaryFixedVariant: '#004E5E',

  secondary: '#6256B8',
  onSecondary: '#FFFFFF',
  secondaryContainer: '#E5DEFF',
  onSecondaryContainer: '#443798',

  managerContainer: '#B2D5FE',
  onManagerContainer: '#001A4D',

  tertiary: '#585C7E',
  onTertiary: '#FFFFFF',
  tertiaryContainer: '#DEE0FF',
  onTertiaryContainer: '#404565',

  error: '#DC4C55',
  onError: '#FFFFFF',
  errorContainer: '#FFDAD9',
  onErrorContainer: '#8E0F23',

  success: '#16A36D',
  onSuccess: '#FFFFFF',
  successContainer: '#C7FADA',
  onSuccessContainer: '#005234',

  warning: '#E89B20',
  onWarning: '#2A1800',
  warningContainer: '#FFE4C6',
  onWarningContainer: '#643F00',

  info: '#376BE6',
  onInfo: '#FFFFFF',
  infoContainer: '#E3E7FF',
  onInfoContainer: '#003EA6',

  background: '#F7FBFC',
  onBackground: '#0F172A',
  surface: '#FFFFFF',
  onSurface: '#0F172A',
  surfaceVariant: '#E1E8F7',
  onSurfaceVariant: '#64748B',
  surfaceDim: '#D8DAE0',
  surfaceBright: '#F8F9FF',
  surfaceContainerLowest: '#FFFFFF',
  surfaceContainerLow: '#F8F9FF',
  surfaceContainer: '#F2F3FA',
  surfaceContainerHigh: '#ECEDF4',
  surfaceContainerHighest: '#E7E8EE',
  surfaceTint: '#0EACCC',

  outline: '#7D8491',
  outlineVariant: '#E2E8F0', // AX-02 exception: resting border
  inverseSurface: '#2E3035',
  inverseOnSurface: '#EFF0F7',
  inversePrimary: '#57D6F7',
  scrim: '#000000',
  shadow: '#0F172A',

  textError: '#B02B38',
  textSuccess: '#006C46',
  textWarning: '#845400',
  textInfo: '#1655D0',
  textPrimaryAccessible: '#00677C',

  // AX-01 exception: primary filled button in light mode uses brand cyan (#0EACCC) with #FFFFFF label
  buttonFilledBg: '#0EACCC',
  buttonFilledLabel: '#FFFFFF',
  buttonFilledBgHover: '#009EBC',
  buttonFilledBgPressed: '#0090AC',
  buttonFilledBgAccessible: '#00677C',
  cardSurface: '#FFFFFF',
  buttonDestructiveBg: '#B02B38',
  buttonDestructiveLabel: '#FFFFFF',

  // Product status tokens
  shiftAssignedBg: '#E5DEFF',
  shiftAssignedFg: '#443798',
  shiftAssignedAccent: '#6256B8',
  shiftUnassignedBg: '#ECEDF4',
  shiftUnassignedFg: tonalPalettes.neutralVariant[40], // #575F6B (5.53:1 on #ECEDF4, >= 4.5:1)
  shiftUnassignedAccent: '#7D8491',
  shiftMineBg: '#B0ECFF',
  shiftMineFg: '#004E5E',
  shiftMineAccent: '#0EACCC',
  shiftOfferPendingBg: '#FFE4C6',
  shiftOfferPendingFg: '#643F00',
  shiftNeedsCoverBg: '#E3E7FF',
  shiftNeedsCoverFg: '#003EA6',
  shiftOpenBg: '#ECEDF4',
  shiftOpenFg: '#0F172A',

  swapPendingBg: '#FFE4C6',
  swapPendingFg: '#643F00',
  swapPendingAccent: '#E89B20',
  swapApprovedBg: '#C7FADA',
  swapApprovedFg: '#005234',
  swapRejectedBg: '#FFDAD9',
  swapRejectedFg: '#8E0F23',
  swapCancelledBg: '#E7E8EE',
  swapCancelledFg: '#64748B',

  offlineBg: '#2E3035',
  offlineFg: '#EFF0F7',
  syncingBg: '#E3E7FF',
  syncingFg: '#003EA6',

  subscriptionPendingPaymentBg: '#E3E7FF',
  subscriptionPendingPaymentFg: '#003EA6',
  subscriptionActiveBg: '#C7FADA',
  subscriptionActiveFg: '#005234',
  subscriptionPastDueBg: '#FFE4C6',
  subscriptionPastDueFg: '#643F00',
  subscriptionRestrictedBg: '#FFDAD9',
  subscriptionRestrictedFg: '#8E0F23',

  roleOwnerBg: '#DEE0FF',
  roleOwnerFg: '#404565',
  roleManagerBg: '#B2D5FE',
  roleManagerFg: '#001A4D',
  roleStaffBg: '#E7E8EE',
  roleStaffFg: '#64748B',

  // Onboarding page tokens (Light)
  onboardingPage1Bg: tonalPalettes.primary[96], // #E2F7FF (pale cyan)
  onboardingPage1Stage: tonalPalettes.primary[90], // #B0ECFF (cyan stage tint)
  onboardingPage1Dots: tonalPalettes.primary[50], // #00829B (cyan pattern dots)
  onboardingPage1Text: tonalPalettes.primary[20], // #003641 (dark teal)
  onboardingPage2Bg: tonalPalettes.secondary[96], // #F6F1FF (pale lavender)
  onboardingPage2Stage: tonalPalettes.secondary[90], // #E5DEFF (lavender stage tint)
  onboardingPage2Dots: tonalPalettes.secondary[50], // #756ACD (lavender pattern dots)
  onboardingPage2Text: tonalPalettes.secondary[20], // #2D1C81 (deep purple)
  onboardingPage3Bg: tonalPalettes.success[98], // #E8FFEE (pale mint)
  onboardingPage3Stage: tonalPalettes.success[94], // #AFFFD1 (mint stage tint)
  onboardingPage3Dots: tonalPalettes.success[50], // #008859 (mint pattern dots)
  onboardingPage3Text: tonalPalettes.success[20], // #003822 (deep green)

  // Approved soft top wash for entry screens (Decision 0054): primary T94 -> background
  entryWashStart: tonalPalettes.primary[94], // #D2F3FF (visible pale cyan)
  entryWashEnd: '#F7FBFC',
};

/**
 * Dark theme semantic colors.
 */
export const darkColors: ColorTheme = {
  primary: '#57D6F7',
  onPrimary: '#003641',
  primaryContainer: '#004E5E',
  onPrimaryContainer: '#B0ECFF',
  primaryFixed: '#B0ECFF',
  primaryFixedDim: '#57D6F7',
  onPrimaryFixed: '#001F27',
  onPrimaryFixedVariant: '#004E5E',

  secondary: '#C7BFFF',
  onSecondary: '#2D1C81',
  secondaryContainer: '#443798',
  onSecondaryContainer: '#E5DEFF',

  managerContainer: '#034A78',
  onManagerContainer: '#EAF0FF',

  tertiary: '#C0C4EB',
  onTertiary: '#2A2E4D',
  tertiaryContainer: '#404565',
  onTertiaryContainer: '#DEE0FF',

  error: '#FFB3B2',
  onError: '#680014',
  errorContainer: '#8E0F23',
  onErrorContainer: '#FFDAD9',

  success: '#62DDA1',
  onSuccess: '#003822',
  successContainer: '#004229',
  onSuccessContainer: '#80FABC',

  warning: '#FFB959',
  onWarning: '#462A00',
  warningContainer: '#523200',
  onWarningContainer: '#FFDDB6',

  info: '#B3C5FF',
  onInfo: '#002A76',
  infoContainer: '#003289',
  onInfoContainer: '#DBE1FF',

  background: '#111418',
  onBackground: '#E1E2E8',
  surface: '#111418',
  onSurface: '#E1E2E8',
  surfaceVariant: '#404753',
  onSurfaceVariant: '#BFC7D5',
  surfaceDim: '#111418',
  surfaceBright: '#37393E',
  surfaceContainerLowest: '#0B0E13',
  surfaceContainerLow: '#191C20',
  surfaceContainer: '#1D2024',
  surfaceContainerHigh: '#272A2F',
  surfaceContainerHighest: '#32353A',
  surfaceTint: '#57D6F7',

  outline: '#89919E',
  outlineVariant: '#404753',
  inverseSurface: '#E1E2E8',
  inverseOnSurface: '#2E3035',
  inversePrimary: '#00677C',
  scrim: '#000000',
  shadow: '#000000',

  textError: '#FFB3B2',
  textSuccess: '#62DDA1',
  textWarning: '#FFB959',
  textInfo: '#B3C5FF',
  textPrimaryAccessible: '#57D6F7',

  buttonFilledBg: '#57D6F7',
  buttonFilledLabel: '#003641',
  // Formula: color-mix(in srgb, #57D6F7 92%, #003641) -> round(87*0.92)=80 (#50), round(214*0.92 + 54*0.08)=201 (#C9), round(247*0.92 + 65*0.08)=232 (#E8) -> #50C9E8
  buttonFilledBgHover: '#50C9E8',
  // Formula: color-mix(in srgb, #57D6F7 90%, #003641) -> round(87*0.90)=78 (#4E), round(214*0.90 + 54*0.10)=198 (#C6), round(247*0.90 + 65*0.10)=229 (#E5) -> #4EC6E5
  buttonFilledBgPressed: '#4EC6E5',
  buttonFilledBgAccessible: '#57D6F7',
  cardSurface: '#191C20',
  buttonDestructiveBg: '#FFB3B2',
  buttonDestructiveLabel: '#680014',

  // Product status tokens
  shiftAssignedBg: '#443798',
  shiftAssignedFg: '#E5DEFF',
  shiftAssignedAccent: '#C7BFFF',
  shiftUnassignedBg: '#272A2F',
  shiftUnassignedFg: '#BFC7D5',
  shiftUnassignedAccent: '#89919E',
  shiftMineBg: '#004E5E',
  shiftMineFg: '#B0ECFF',
  shiftMineAccent: '#57D6F7',
  shiftOfferPendingBg: '#523200',
  shiftOfferPendingFg: '#FFDDB6',
  shiftNeedsCoverBg: '#003289',
  shiftNeedsCoverFg: '#DBE1FF',
  shiftOpenBg: '#272A2F',
  shiftOpenFg: '#E1E2E8',

  swapPendingBg: '#523200',
  swapPendingFg: '#FFDDB6',
  swapPendingAccent: '#FFB959',
  swapApprovedBg: '#004229',
  swapApprovedFg: '#80FABC',
  swapRejectedBg: '#8E0F23',
  swapRejectedFg: '#FFDAD9',
  swapCancelledBg: '#32353A',
  swapCancelledFg: '#BFC7D5',

  offlineBg: '#E1E2E8',
  offlineFg: '#2E3035',
  syncingBg: '#003289',
  syncingFg: '#DBE1FF',

  subscriptionPendingPaymentBg: '#003289',
  subscriptionPendingPaymentFg: '#DBE1FF',
  subscriptionActiveBg: '#004229',
  subscriptionActiveFg: '#80FABC',
  subscriptionPastDueBg: '#523200',
  subscriptionPastDueFg: '#FFDDB6',
  subscriptionRestrictedBg: '#8E0F23',
  subscriptionRestrictedFg: '#FFDAD9',

  roleOwnerBg: '#404565',
  roleOwnerFg: '#DEE0FF',
  roleManagerBg: '#034A78',
  roleManagerFg: '#EAF0FF',
  roleStaffBg: '#32353A',
  roleStaffFg: '#BFC7D5',

  // Onboarding page tokens (Dark)
  onboardingPage1Bg: tonalPalettes.primary[10], // #001F27 (dark cyan-slate)
  onboardingPage1Stage: tonalPalettes.primary[17], // #002F39 (tinted dark stage)
  onboardingPage1Dots: tonalPalettes.primary[80], // #57D6F7 (cyan dots)
  onboardingPage1Text: tonalPalettes.primary[90], // #B0ECFF (light cyan text)
  onboardingPage2Bg: tonalPalettes.secondary[10], // #180065 (dark purple-slate)
  onboardingPage2Stage: tonalPalettes.secondary[17], // #26137B (tinted dark stage)
  onboardingPage2Dots: tonalPalettes.secondary[80], // #C7BFFF (lavender dots)
  onboardingPage2Text: tonalPalettes.secondary[90], // #E5DEFF (light lavender text)
  onboardingPage3Bg: tonalPalettes.success[10], // #002112 (dark green-slate)
  onboardingPage3Stage: tonalPalettes.success[17], // #00311D (tinted dark stage)
  onboardingPage3Dots: tonalPalettes.success[80], // #62DDA1 (mint dots)
  onboardingPage3Text: tonalPalettes.success[90], // #80FABC (light mint text)

  // Approved soft top wash for entry screens (Decision 0054): primary T17 -> background
  entryWashStart: tonalPalettes.primary[17], // #002F39 (deep cyan-slate wash)
  entryWashEnd: '#111418',
};
