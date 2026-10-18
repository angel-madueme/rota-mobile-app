import * as React from 'react';

/**
 * M3 dialog (basic, confirmation, destructive, full-screen) plus BottomSheet.
 */
export interface DialogProps {
  open?: boolean;
  onClose?: () => void;
  icon?: string;
  title?: string;
  children?: React.ReactNode;
  confirmLabel?: string;
  onConfirm?: () => void;
  dismissLabel?: string;
  onDismiss?: () => void;
  destructive?: boolean;
  fullScreen?: boolean;
  inline?: boolean;
  confirmDisabled?: boolean;
}

export declare function Dialog(props: DialogProps): React.ReactElement | null;
