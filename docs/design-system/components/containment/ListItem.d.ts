import * as React from 'react';

/**
 * M3 list item (1/2/3-line) plus Divider.
 */
export interface ListItemProps {
  headline: React.ReactNode;
  supporting?: React.ReactNode;
  overline?: string;
  leadingIcon?: string;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  trailingIcon?: string;
  onClick?: () => void;
  selected?: boolean;
  disabled?: boolean;
  lines?: 1|2|3;
  divider?: boolean;
  accessibilityLabel?: string;
  style?: React.CSSProperties;
}

export declare function ListItem(props: ListItemProps): React.ReactElement | null;
