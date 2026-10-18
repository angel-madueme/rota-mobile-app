import * as React from 'react';

/**
 * M3 switch for settings that apply immediately.
 */
export interface SwitchProps {
  checked?: boolean;
  onChange?: (v: boolean) => void;
  label?: string;
  supporting?: string;
  disabled?: boolean;
  icons?: boolean;
}

export declare function Switch(props: SwitchProps): React.ReactElement | null;
