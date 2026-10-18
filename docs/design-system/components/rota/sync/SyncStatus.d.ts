import * as React from 'react';

/**
 * Rota offline/sync status strip plus LastUpdated chip.
 */
export interface SyncStatusProps {
  state?: 'offline'|'reconnecting'|'syncing'|'synced'|'failed';
  lastUpdated?: string;
  progress?: number;
  done?: number;
  total?: number;
  title?: string;
  body?: string;
  onRetry?: () => void;
}

export declare function SyncStatus(props: SyncStatusProps): React.ReactElement | null;
