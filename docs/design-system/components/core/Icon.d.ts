import * as React from 'react';

/**
 * Material Symbols Outlined glyph wrapper — use for every icon in Rota.
 */
export interface IconProps {
  name: string;
  size?: number;
  fill?: boolean;
  weight?: number;
  grade?: number;
  color?: string;
  label?: string;
  style?: React.CSSProperties;
}

export declare function Icon(props: IconProps): React.ReactElement | null;
