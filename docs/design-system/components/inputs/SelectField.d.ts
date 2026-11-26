import * as React from 'react';

/**
 * M3 exposed dropdown menu; `searchable` makes it an autocomplete.
 * Renders the open list in-flow below the field (capped at 6 rows, minimum 3 rows
 * when space is constrained), scrolling into view above the soft keyboard with
 * at least 24dp clearance under the top safe area.
 */
export interface SelectFieldProps {
  label?: string;
  options: (string | { value: string; label: string; icon?: string; keywords?: string[] })[];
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
