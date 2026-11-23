/**
 * ROTA — Onboarding Avatar Configuration
 *
 * Configures image sources for the onboarding illustration avatar slots (avatar-1 to avatar-8).
 * Currently source is null for all slots, which renders an accessible vector placeholder
 * (Lucide User icon on a soft tinted circular token surface).
 *
 * Note: Image files will be added later by Angel to app/assets/images/onboarding/
 * and their require(...) sources will be registered in this file.
 */

import { ImageSourcePropType } from 'react-native';

export interface AvatarSlotConfig {
  id: string;
  source: ImageSourcePropType | null;
  /** Index into the semantic container palette for distinct slot tinting */
  paletteIndex: number;
}

export const ONBOARDING_AVATAR_SLOTS: Record<string, AvatarSlotConfig> = {
  'avatar-1': { id: 'avatar-1', source: null, paletteIndex: 0 },
  'avatar-2': { id: 'avatar-2', source: null, paletteIndex: 1 },
  'avatar-3': { id: 'avatar-3', source: null, paletteIndex: 2 },
  'avatar-4': { id: 'avatar-4', source: null, paletteIndex: 3 },
  'avatar-5': { id: 'avatar-5', source: null, paletteIndex: 4 },
  'avatar-6': { id: 'avatar-6', source: null, paletteIndex: 5 },
  'avatar-7': { id: 'avatar-7', source: null, paletteIndex: 6 },
  'avatar-8': { id: 'avatar-8', source: null, paletteIndex: 7 },
};
