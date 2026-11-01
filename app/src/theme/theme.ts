/**
 * ROTA — Theme Definitions
 * Combines colors, typography, spacing, shape, elevation, motion, and component sizing tokens.
 */

import { ColorTheme, lightColors, darkColors } from './colors';
import { typography, typeAliases } from './typography';
import { spacing } from './spacing';
import { shape } from './shape';
import { elevation, shadowColor } from './elevation';
import { motionDurations, motionEasings } from './motion';
import { componentTokens } from './components';

export interface Theme {
  isDark: boolean;
  colors: ColorTheme;
  typography: typeof typography;
  typeAliases: typeof typeAliases;
  spacing: typeof spacing;
  shape: typeof shape;
  elevation: typeof elevation;
  shadowColor: string;
  motionDurations: typeof motionDurations;
  motionEasings: typeof motionEasings;
  components: typeof componentTokens;
}

export const lightTheme: Theme = {
  isDark: false,
  colors: lightColors,
  typography,
  typeAliases,
  spacing,
  shape,
  elevation,
  shadowColor: shadowColor.light,
  motionDurations,
  motionEasings,
  components: componentTokens,
};

export const darkTheme: Theme = {
  isDark: true,
  colors: darkColors,
  typography,
  typeAliases,
  spacing,
  shape,
  elevation,
  shadowColor: shadowColor.dark,
  motionDurations,
  motionEasings,
  components: componentTokens,
};
