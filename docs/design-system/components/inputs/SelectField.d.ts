import * as React from 'react';

/**
 * M3 exposed dropdown menu; `searchable` makes it an autocomplete.
 */
export interface SelectFieldProps {
  label?: string;
  options: (string | { value: string; label: string; icon?: string })[];
  value?: string;
  onChange?: (v: string) => void;
  variant?: 'outlined'|'filled';
  leadingIcon?: string;
  supportingText?: string;
  error?: boolean|string;
  disabled?: boolean;
  searchable?: boolean;
  placeholder?: string;
  containerColor?: string;
}

export declare function SelectField(props: SelectFieldProps): React.ReactElement | null;
