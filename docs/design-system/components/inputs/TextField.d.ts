import * as React from 'react';

/**
 * M3 text field (outlined · filled) for all Rota form input.
 * @startingPoint section="Forms" subtitle="Text fields, all states" viewport="700x640"
 */
export interface TextFieldProps {
  variant?: 'outlined'|'filled';
  label?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (v: string, e: any) => void;
  placeholder?: string;
  type?: string;
  inputMode?: string;
  leadingIcon?: string;
  trailingIcon?: string;
  onTrailingClick?: () => void;
  trailingLabel?: string;
  prefix?: string;
  suffix?: string;
  supportingText?: string;
  error?: boolean|string;
  maxLength?: number;
  showCounter?: boolean;
  required?: boolean;
  optional?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  multiline?: boolean;
  rows?: number;
  containerColor?: string;
  id?: string;
  autoFocus?: boolean;
  style?: React.CSSProperties;
}

export declare function TextField(props: TextFieldProps): React.ReactElement | null;
