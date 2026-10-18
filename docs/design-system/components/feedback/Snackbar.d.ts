import * as React from 'react';

/**
 * M3 snackbar for brief, low-priority confirmations with one optional action.
 */
export interface SnackbarProps {
  message: string;
  action?: string;
  onAction?: () => void;
  onClose?: () => void;
  twoLine?: boolean;
  style?: React.CSSProperties;
}

export declare function Snackbar(props: SnackbarProps): React.ReactElement | null;
