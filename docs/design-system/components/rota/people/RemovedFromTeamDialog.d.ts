import * as React from 'react';

export interface RemovedNoticeHostProps {
  children: React.ReactNode;
  showDialog?: boolean;
}

/**
 * Persistent non-dismissible modal dialog informing a member they were removed from a team.
 */
export declare function RemovedFromTeamDialog(): React.ReactElement | null;

export declare function RemovedNoticeHost(props: RemovedNoticeHostProps): React.ReactElement;
