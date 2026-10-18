import * as React from 'react';

/**
 * M3 common button (filled · tonal · elevated · outlined · text) for every Rota action.
 * @startingPoint section="Actions" subtitle="All button variants & states" viewport="700x620"
 */
export interface ButtonProps {
  variant?: 'filled'|'tonal'|'elevated'|'outlined'|'text';
  size?: 'small'|'medium'|'large';
  children: React.ReactNode;
  leadingIcon?: string;
  trailingIcon?: string;
  loading?: boolean;
  disabled?: boolean;
  destructive?: boolean;
  fullWidth?: boolean;
  onClick?: () => void;
  type?: 'button'|'submit';
  ariaLabel?: string;
  style?: React.CSSProperties;
}

export declare function Button(props: ButtonProps): React.ReactElement | null;
