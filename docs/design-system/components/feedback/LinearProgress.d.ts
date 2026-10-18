import * as React from 'react';

/**
 * M3 linear progress plus CircularProgress (determinate / indeterminate).
 */
export interface LinearProgressProps {
  value?: number;
  label?: string;
  style?: React.CSSProperties;
}

export declare function LinearProgress(props: LinearProgressProps): React.ReactElement | null;
