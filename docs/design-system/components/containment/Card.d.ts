import * as React from 'react';

/**
 * M3 card (elevated · filled · outlined); interactive and selectable variants.
 */
export interface CardProps {
  variant?: 'elevated'|'filled'|'outlined';
  children: React.ReactNode;
  onClick?: () => void;
  selected?: boolean;
  disabled?: boolean;
  padding?: number;
  direction?: 'row'|'column';
  gap?: number;
  dragged?: boolean;
  ariaLabel?: string;
  style?: React.CSSProperties;
}

export declare function Card(props: CardProps): React.ReactElement | null;
