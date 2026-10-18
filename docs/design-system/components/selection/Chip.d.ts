import * as React from 'react';

/**
 * M3 chip — assist, filter, input, suggestion.
 */
export interface ChipProps {
  type?: 'assist'|'filter'|'input'|'suggestion';
  label: string;
  selected?: boolean;
  leadingIcon?: string;
  avatar?: React.ReactNode;
  onClick?: () => void;
  onRemove?: () => void;
  elevated?: boolean;
  disabled?: boolean;
}

export declare function Chip(props: ChipProps): React.ReactElement | null;
