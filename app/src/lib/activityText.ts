import { resolveMemberLabel } from './memberLabel';

export interface ActivityEvent {
  id: string;
  type: string;
  occurredAt: string;
  // Treat stored JSON defensively so old or unknown events cannot break the list.
  payload: unknown;
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

export function describeActivity(
  event: ActivityEvent,
  rosterEmails?: ReadonlyMap<string, string>,
): { sentence: string; actor: string } {
  const p = record(event.payload);
  const person = (value: unknown): string => {
    const email = text(value, '');
    if (!email) return 'a team member';
    return resolveMemberLabel(
      email, rosterEmails, rosterEmails ? 'Former team member' : email,
    );
  };
  const actor = person(p.actorEmail);
  const requester = person(p.requesterEmail);
  const target = person(p.targetEmail);
  const title = text(p.title, 'the shift');
  const swapTitle = text(p.shiftTitle, 'the shift');
  const generic = 'Something changed in your team.';
  let sentence: string;
  switch (event.type) {
    case 'SHIFT_CREATED':
      sentence = `${actor} added ${title} for ${p.assigneeEmail === null ? 'no one' : person(p.assigneeEmail)}.`;
      break;
    case 'SHIFT_UPDATED':
      // Update snapshots only contain changed fields, not the complete shift.
      sentence = `${actor} changed ${text(record(record(p.changes).title).new, 'the shift')}.`;
      break;
    case 'SHIFT_DELETED':
      sentence = `${actor} deleted ${title}.`;
      break;
    case 'SWAP_REQUESTED':
      sentence = `${requester} asked ${target} to take ${swapTitle}.`;
      break;
    case 'SWAP_ACCEPTED':
      sentence = `${target} accepted the swap request for ${swapTitle}.`;
      break;
    case 'SWAP_DECLINED':
      sentence = `${target} declined the swap request for ${swapTitle}.`;
      break;
    case 'SWAP_APPROVED':
      sentence = `${actor} approved the swap of ${swapTitle} from ${requester} to ${target}.`;
      break;
    case 'SWAP_REJECTED':
      sentence = `${actor} declined the swap of ${swapTitle} from ${requester} to ${target}.`;
      break;
    case 'SWAP_CANCELLED':
      switch (p.cause) {
        case 'REQUESTER':
          sentence = `${requester} cancelled the swap request for ${swapTitle}.`;
          break;
        case 'SHIFT_CHANGED':
          sentence = `The swap request for ${swapTitle} was cancelled because the shift changed.`;
          break;
        case 'SHIFT_DELETED':
          sentence = `The swap request for ${swapTitle} was cancelled because the shift was deleted.`;
          break;
        case 'MEMBER_REMOVED':
          sentence = `The swap request for ${swapTitle} was cancelled because a team member was removed.`;
          break;
        default: sentence = generic;
      }
      break;
    default: sentence = generic;
  }
  return { sentence, actor: event.type === 'SWAP_REQUESTED' ? requester
    : event.type === 'SWAP_ACCEPTED' || event.type === 'SWAP_DECLINED' ? target : actor };
}
