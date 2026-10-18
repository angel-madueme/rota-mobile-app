import * as React from 'react';

/**
 * M3 checkbox (+ Radio, RadioGroup in the same module) for multi-select and single-select lists.
 */
export interface CheckboxProps {
  checked?: boolean | 'indeterminate';
  onChange?: (v: boolean) => void;
  label?: string;
  supporting?: string;
  disabled?: boolean;
  error?: boolean;
  id?: string;
}

export declare function Checkbox(props: CheckboxProps): React.ReactElement | null;
