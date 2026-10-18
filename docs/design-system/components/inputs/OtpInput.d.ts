import * as React from 'react';

/**
 * Rota extension — 6-digit verification code input with auto-advance and paste.
 */
export interface OtpInputProps {
  length?: number;
  value?: string;
  onChange?: (v: string) => void;
  error?: boolean;
  disabled?: boolean;
  label?: string;
}

export declare function OtpInput(props: OtpInputProps): React.ReactElement | null;
