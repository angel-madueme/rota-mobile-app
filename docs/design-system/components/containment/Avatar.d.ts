import * as React from 'react';

/**
 * Employee avatar — photo or initials with optional availability dot.
 */
export interface AvatarProps {
  name: string;
  src?: string;
  size?: number;
  availability?: 'available'|'busy'|'off'|'unavailable';
  style?: React.CSSProperties;
}

export declare function Avatar(props: AvatarProps): React.ReactElement | null;
