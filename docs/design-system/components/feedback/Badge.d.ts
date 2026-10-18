import * as React from 'react';

/**
 * M3 badge (dot or count) for notifications and navigation.
 */
export interface BadgeProps {
  count?: number;
  max?: number;
  children?: React.ReactNode;
  label?: string;
}

export declare function Badge(props: BadgeProps): React.ReactElement | null;
