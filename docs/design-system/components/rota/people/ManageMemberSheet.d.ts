import * as React from 'react';

export type ManageMemberRole = 'MANAGER' | 'STAFF';

export interface ManageMemberTarget {
  id: string;
  teamId: string;
  userId: string;
  role: 'OWNER' | 'MANAGER' | 'STAFF';
  user: {
    id: string;
    email: string;
  };
}

/**
 * Rota Owner-only bottom sheet for changing a non-Owner member's role or starting member removal.
 */
export interface ManageMemberSheetProps {
  open: boolean;
  member: ManageMemberTarget | null;
  removing: boolean;
  onClose: () => void;
  onSubmitRoleChange: (userId: string, role: ManageMemberRole) => Promise<unknown>;
  onRoleSaved: () => Promise<void> | void;
  onCloseWithSnackbar: (message: string) => Promise<void> | void;
  onRequestRemove: () => void;
}

export declare function ManageMemberSheet(props: ManageMemberSheetProps): React.ReactElement | null;
