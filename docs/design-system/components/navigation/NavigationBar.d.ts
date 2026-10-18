import * as React from 'react';

/**
 * M3 navigation bar (compact) and NavigationRail (medium) for 3–5 top-level destinations.
 */
export interface NavigationBarProps {
  items: { value: string; label: string; icon: string; badge?: number | true }[];
  value: string;
  onChange?: (v: string) => void;
}

export declare function NavigationBar(props: NavigationBarProps): React.ReactElement | null;
