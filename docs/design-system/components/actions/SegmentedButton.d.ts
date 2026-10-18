import * as React from 'react';

/**
 * M3 segmented button for switching views or filtering among 2–5 options.
 */
export interface SegmentedButtonProps {
  options: { value: string; label: string; icon?: string; disabled?: boolean }[];
  value: string | string[];
  onChange?: (v: any) => void;
  multi?: boolean;
  density?: number;
  ariaLabel?: string;
}

export declare function SegmentedButton(props: SegmentedButtonProps): React.ReactElement | null;
