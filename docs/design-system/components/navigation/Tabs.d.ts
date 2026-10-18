import * as React from 'react';

/**
 * M3 primary/secondary tabs, fixed or scrollable.
 */
export interface TabsProps {
  tabs: { value: string; label?: string; icon?: string; count?: number }[];
  value: string;
  onChange?: (v: string) => void;
  variant?: 'primary'|'secondary';
  scrollable?: boolean;
}

export declare function Tabs(props: TabsProps): React.ReactElement | null;
