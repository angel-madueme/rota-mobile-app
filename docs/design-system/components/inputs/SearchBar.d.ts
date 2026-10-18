import * as React from 'react';

/**
 * M3 search bar for finding staff, shifts and locations.
 */
export interface SearchBarProps {
  placeholder?: string;
  value?: string;
  onChange?: (v: string) => void;
  onBack?: () => void;
  trailing?: React.ReactNode;
  autoFocus?: boolean;
}

export declare function SearchBar(props: SearchBarProps): React.ReactElement | null;
