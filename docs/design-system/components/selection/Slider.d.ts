import * as React from 'react';

/**
 * M3 slider (continuous, discrete, range) e.g. max hours per week or availability window.
 */
export interface SliderProps {
  value: number | [number, number];
  onChange?: (v: any) => void;
  min?: number;
  max?: number;
  step?: number;
  ticks?: boolean;
  disabled?: boolean;
  label?: string;
  format?: (v: number) => string;
  showValue?: boolean;
}

export declare function Slider(props: SliderProps): React.ReactElement | null;
