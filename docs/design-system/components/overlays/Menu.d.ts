import * as React from 'react';

/**
 * M3 menu (single/multi-select, overflow, context) plus Tooltip.
 */
export interface MenuProps {
  items: { label: string; icon?: string; trailing?: string; value?: any; destructive?: boolean; disabled?: boolean; divider?: boolean; selected?: boolean }[];
  open?: boolean;
  onSelect?: (v: any) => void;
  onClose?: () => void;
  multi?: boolean;
  style?: React.CSSProperties;
}

export declare function Menu(props: MenuProps): React.ReactElement | null;
