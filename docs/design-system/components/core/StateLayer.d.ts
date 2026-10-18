import * as React from 'react';

/**
 * M3 state-layer overlay plus the useInteraction hook and focusRing helper used by every interactive component.
 */
export interface StateLayerProps {
  color?: string;
  hover?: boolean;
  focus?: boolean;
  pressed?: boolean;
  dragged?: boolean;
}

export declare function StateLayer(props: StateLayerProps): React.ReactElement | null;
