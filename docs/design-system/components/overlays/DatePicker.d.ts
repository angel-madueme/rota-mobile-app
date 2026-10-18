import * as React from 'react';

/**
 * M3 date picker (single/range, docked or in a dialog) plus TimePicker (input mode).
 */
export interface DatePickerProps {
  value?: Date | [Date, Date];
  onChange?: (v: any) => void;
  range?: boolean;
  weekStart?: 0|1;
  today?: Date;
  marked?: Date[];
  locale?: string;
  onCancel?: () => void;
  onConfirm?: () => void;
  headline?: string;
}

export declare function DatePicker(props: DatePickerProps): React.ReactElement | null;
