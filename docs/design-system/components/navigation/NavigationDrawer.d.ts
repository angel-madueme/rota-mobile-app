import * as React from 'react';

/**
 * M3 navigation drawer — modal (compact/medium) or standard (expanded).
 */
export interface NavigationDrawerProps {
  sections: { title?: string;
  items: { value: string; label: string; icon: string; badge?: any }[] }[];
  value?: string;
  onChange?: (v: string) => void;
  modal?: boolean;
  open?: boolean;
  onClose?: () => void;
  header?: React.ReactNode;
}

export declare function NavigationDrawer(props: NavigationDrawerProps): React.ReactElement | null;
