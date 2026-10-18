import * as React from 'react';

/**
 * M3 icon button (standard · filled · tonal · outlined), optionally a toggle via `selected`.
 */
export interface IconButtonProps {
  icon: string;
  selectedIcon?: string;
  variant?: 'standard'|'filled'|'tonal'|'outlined';
  selected?: boolean;
  disabled?: boolean;
  label: string;
  onClick?: () => void;
  size?: number;
  style?: React.CSSProperties;
}

export declare function IconButton(props: IconButtonProps): React.ReactElement | null;
