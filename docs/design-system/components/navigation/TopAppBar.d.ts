import * as React from 'react';

/**
 * M3 top app bar (small · center · medium · large) incl. contextual-selection mode.
 */
export interface TopAppBarProps {
  title?: string;
  subtitle?: string;
  variant?: 'small'|'center'|'medium'|'large';
  navIcon?: string|null;
  onNav?: () => void;
  navLabel?: string;
  actions?: { icon: string; label: string; onClick?: () => void }[];
  scrolled?: boolean;
  selectionCount?: number;
  onClearSelection?: () => void;
}

export declare function TopAppBar(props: TopAppBarProps): React.ReactElement | null;
