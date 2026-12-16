import { resolveMemberLabel } from './memberLabel';
import { DEFAULT_FALLBACK_TIME_ZONE, formatActivityShiftWhen } from './shiftTime';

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
  teamTimeZone: string = DEFAULT_FALLBACK_TIME_ZONE,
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
  const owner = person(p.ownerEmail ?? p.actorEmail);
  const offerer = person(p.offererEmail);
  const title = text(p.title, 'the shift');
  const swapTitle = text(p.shiftTitle, 'the shift');
  const coverWhen = formatActivityShiftWhen(p.shiftStartsAt, p.shiftEndsAt, teamTimeZone)
    ?? 'the scheduled time';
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
    case 'COVER_REQUESTED':
      sentence = `${owner} asked for cover on ${swapTitle}, ${coverWhen}.`;
      break;
    case 'COVER_OFFERED':
      sentence = `${offerer} offered to cover ${swapTitle}, ${coverWhen}.`;
      break;
    case 'COVER_APPROVED':
      sentence = `${actor} approved ${offerer} to cover ${swapTitle}, ${coverWhen}.`;
      break;
    case 'COVER_DECLINED':
      sentence = `${actor} declined the offer to cover ${swapTitle}, ${coverWhen}.`;
      break;
    case 'COVER_CANCELLED':
      switch (p.cause) {
        case 'REQUESTER':
          sentence = `${owner} cancelled the cover request for ${swapTitle}, ${coverWhen}.`;
          break;
        case 'OFFERER':
          sentence = `${offerer} withdrew the offer to cover ${swapTitle}, ${coverWhen}.`;
          break;
        case 'SHIFT_CHANGED':
          sentence = `The cover request for ${swapTitle}, ${coverWhen} ended because the shift changed.`;
          break;
        case 'SHIFT_DELETED':
          sentence = `The cover request for ${swapTitle}, ${coverWhen} ended because the shift was deleted.`;
          break;
        case 'MEMBER_REMOVED':
          sentence = `The cover request for ${swapTitle}, ${coverWhen} ended because a team member was removed.`;
          break;
        default: sentence = generic;
      }
      break;
    default: sentence = generic;
  }
  const displayActor =
    event.type === 'SWAP_REQUESTED' ? requester
      : event.type === 'SWAP_ACCEPTED' || event.type === 'SWAP_DECLINED' ? target
        : event.type === 'COVER_OFFERED' ? offerer
          : event.type === 'COVER_REQUESTED' ? owner
            : event.type === 'COVER_CANCELLED' && p.cause === 'OFFERER' ? offerer
              : event.type === 'COVER_CANCELLED' && p.cause === 'REQUESTER' ? owner
                : actor;
  return { sentence, actor: displayActor };
}
