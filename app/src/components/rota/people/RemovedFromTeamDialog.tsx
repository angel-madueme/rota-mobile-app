/**
 * ROTA — Removed-From-Team Confirmation Dialog (Phase 18a follow-up, Decision 0045)
 * Persistent non-timeout modal dialog informing the user they were removed from a team
 * and either switched to their remaining team or sent to /create-team.
 */

import React, { createContext } from 'react';
import { Dialog } from '../../overlays/Dialog';
import { useRemovedNoticeStore } from '../../../lib/removedNoticeStore';

export const RemovedNoticeHostContext = createContext(false);

export function RemovedFromTeamDialog(): React.ReactElement | null {
  const notice = useRemovedNoticeStore((s) => s.notice);
  const dismissNotice = useRemovedNoticeStore((s) => s.dismissNotice);

  if (!notice) {
    return null;
  }

  const body = notice.nextTeamName
    ? `You are now in ${notice.nextTeamName}.`
    : 'You can create a team or join one with an invite.';

  return (
    <Dialog
      testID="removed-from-team-dialog"
      open
      dismissible={false}
      title={`You are no longer a member of ${notice.removedTeamName}`}
      dismissLabel=""
      confirmLabel="Continue"
      onConfirm={dismissNotice}
    >
      {body}
    </Dialog>
  );
}

/**
 * Convenience host provider for multi-screen test harnesses or root containers so
 * nested screens do not mount a second copy of the dialog.
 */
export function RemovedNoticeHost({
  children,
  showDialog = true,
}: {
  children: React.ReactNode;
  showDialog?: boolean;
}): React.ReactElement {
  return (
    <RemovedNoticeHostContext.Provider value>
      {children}
      {showDialog ? <RemovedFromTeamDialog /> : null}
    </RemovedNoticeHostContext.Provider>
  );
}
