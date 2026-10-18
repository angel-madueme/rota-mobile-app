import * as React from 'react';

/**
 * M3 floating action button for the single primary create action on a screen.
 */
export interface FABProps {
  icon?: string;
  label?: string;
  size?: 'small'|'regular'|'large';
  color?: 'primary'|'secondary'|'tertiary'|'surface';
  lowered?: boolean;
  ariaLabel?: string;
  onClick?: () => void;
  style?: React.CSSProperties;
}

export declare function FAB(props: FABProps): React.ReactElement | null;
