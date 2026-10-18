import * as React from 'react';

/**
 * Rota inline alert + M3 Banner for semantic messages.
 */
export interface AlertProps {
  tone?: 'success'|'warning'|'error'|'info';
  title?: string;
  children?: React.ReactNode;
  action?: string;
  onAction?: () => void;
  onClose?: () => void;
  icon?: string;
}

export declare function Alert(props: AlertProps): React.ReactElement | null;
