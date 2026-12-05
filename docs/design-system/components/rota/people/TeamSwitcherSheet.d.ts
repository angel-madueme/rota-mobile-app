import * as React from 'react';

export interface SwitcherMembership {
  id: string;
  teamId: string;
  role: 'OWNER' | 'MANAGER' | 'STAFF';
  team: {
    id: string;
    name: string;
    timeZone: string;
    status: string;
  };
}

/**
 * Rota Settings bottom sheet for switching the active team when a member has two or more teams.
 */
export interface TeamSwitcherSheetProps {
  open: boolean;
  memberships: SwitcherMembership[];
  activeTeamId: string | null;
  loading: boolean;
  hasError: boolean;
  onRetry: () => void;
  onSelectTeam: (membership: SwitcherMembership) => void;
  onClose: () => void;
}

export declare function TeamSwitcherSheet(props: TeamSwitcherSheetProps): React.ReactElement;
