import * as React from 'react';

/**
 * Rota skeleton loader plus EmptyState (empty, no-results, offline, error recovery).
 */
export interface SkeletonProps {
  width?: number|string;
  height?: number;
  radius?: number;
  circle?: boolean;
  style?: React.CSSProperties;
}

export declare function Skeleton(props: SkeletonProps): React.ReactElement | null;
