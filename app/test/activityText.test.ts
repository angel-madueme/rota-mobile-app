import { describeActivity, type ActivityEvent } from '../src/lib/activityText';
import { formatActivityOccurredAt, formatActivityShiftWhen } from '../src/lib/shiftTime';

const payload = {
  actorEmail: 'owner@example.com', assigneeEmail: 'staff@example.com',
  requesterEmail: 'requester@example.com', targetEmail: 'target@example.com',
  ownerEmail: 'owner@example.com', offererEmail: 'offerer@example.com',
  shiftStartsAt: '2026-12-09T14:00:00.000Z',
  shiftEndsAt: '2026-12-09T22:00:00.000Z',
  title: 'Morning', shiftTitle: 'Morning', changes: { title: { old: 'Evening', new: 'Morning' } },
};
const event = (type: string, extra: object = {}): ActivityEvent => ({
  id: 'event1', type, occurredAt: '2026-12-07T13:30:00.000Z', payload: { ...payload, ...extra },
});

describe('Activity sentences', () => {
  it.each([
    ['SHIFT_CREATED', 'owner@example.com added Morning for staff@example.com.'],
    ['SHIFT_UPDATED', 'owner@example.com changed Morning.'],
    ['SHIFT_DELETED', 'owner@example.com deleted Morning.'],
    ['SWAP_REQUESTED', 'requester@example.com asked target@example.com to take Morning.'],
    ['SWAP_ACCEPTED', 'target@example.com accepted the swap request for Morning.'],
    ['SWAP_DECLINED', 'target@example.com declined the swap request for Morning.'],
    ['SWAP_APPROVED', 'owner@example.com approved the swap of Morning from requester@example.com to target@example.com.'],
    ['SWAP_REJECTED', 'owner@example.com declined the swap of Morning from requester@example.com to target@example.com.'],
    ['SWAP_CANCELLED', 'requester@example.com cancelled the swap request for Morning.'],
  ])('renders %s', (type, expected) => {
    expect(describeActivity(event(type, { cause: 'REQUESTER' })).sentence).toBe(expected);
  });
  it.each([
    ['REQUESTER', 'requester@example.com cancelled the swap request for Morning.'],
    ['SHIFT_CHANGED', 'The swap request for Morning was cancelled because the shift changed.'],
    ['SHIFT_DELETED', 'The swap request for Morning was cancelled because the shift was deleted.'],
    ['MEMBER_REMOVED', 'The swap request for Morning was cancelled because a team member was removed.'],
  ])('renders cancellation cause %s', (cause, expected) => {
    expect(describeActivity(event('SWAP_CANCELLED', { cause })).sentence).toBe(expected);
  });
  it('handles an unknown event type safely', () => {
    expect(describeActivity(event('FUTURE')).sentence).toBe('Something changed in your team.');
  });
  it('handles an unknown cancellation cause safely', () => {
    expect(describeActivity(event('SWAP_CANCELLED', { cause: 'FUTURE' })).sentence)
      .toBe('Something changed in your team.');
  });
  it('uses no one for an unassigned shift', () => {
    expect(describeActivity(event('SHIFT_CREATED', { assigneeEmail: null })).sentence)
      .toBe('owner@example.com added Morning for no one.');
  });
  it('uses safe fallbacks for missing payload fields and a sparse update', () => {
    expect(describeActivity({ ...event('SHIFT_CREATED'), payload: null }).sentence)
      .toBe('a team member added the shift for a team member.');
    expect(describeActivity(event('SHIFT_UPDATED', { changes: { note: { new: 'New note' } } })).sentence)
      .toBe('owner@example.com changed the shift.');
  });
  it('labels a removed person only after the roster loads', () => {
    expect(describeActivity(event('SHIFT_DELETED'), new Map()).sentence)
      .toBe('Former team member deleted Morning.');
  });
  it('keeps the stored email while the roster is loading or unavailable', () => {
    expect(describeActivity(event('SHIFT_DELETED')).sentence)
      .toBe('owner@example.com deleted Morning.');
  });
  it('keeps the stored email when the person is in the roster', () => {
    expect(describeActivity(event('SHIFT_DELETED'), new Map([['owner@example.com', 'owner@example.com']])).sentence)
      .toBe('owner@example.com deleted Morning.');
  });
  it.each(['SWAP_ACCEPTED', 'SWAP_DECLINED'])('uses the target avatar and roster fallback for %s', (type) => {
    expect(describeActivity(event(type)).actor).toBe('target@example.com');
    expect(describeActivity(event(type), new Map()).sentence).toContain('Former team member');
  });
  it('uses the requester as the avatar for a requested swap', () => {
    expect(describeActivity(event('SWAP_REQUESTED')).actor).toBe('requester@example.com');
  });
  it('formats activity time in the team time zone', () => {
    expect(formatActivityOccurredAt('2026-12-07T13:30:00.000Z', 'Africa/Lagos')).toBe('Mon, 7 Dec, 14:30');
    expect(formatActivityOccurredAt('2026-12-07T01:30:00.000Z', 'America/New_York')).toBe('Sun, 6 Dec, 20:30');
  });
  it('uses a safe label for a malformed event time', () => {
    expect(formatActivityOccurredAt('bad', 'Africa/Lagos')).toBe('Time unavailable');
  });

  it('formats cover shift window without year in team time zone via formatActivityShiftWhen', () => {
    expect(
      formatActivityShiftWhen('2026-12-09T14:00:00.000Z', '2026-12-09T22:00:00.000Z', 'America/New_York'),
    ).toBe('Wed 9 Dec, 09:00 - 17:00');
    expect(formatActivityShiftWhen(undefined, '2026-12-09T22:00:00.000Z', 'America/New_York')).toBeNull();
  });

  it.each([
    ['COVER_REQUESTED', 'owner@example.com asked for cover on Morning, Wed 9 Dec, 09:00 - 17:00.'],
    ['COVER_OFFERED', 'offerer@example.com offered to cover Morning, Wed 9 Dec, 09:00 - 17:00.'],
    ['COVER_APPROVED', 'owner@example.com approved offerer@example.com to cover Morning, Wed 9 Dec, 09:00 - 17:00.'],
    ['COVER_DECLINED', 'owner@example.com declined the offer to cover Morning, Wed 9 Dec, 09:00 - 17:00.'],
  ])('renders %s with team time zone shift window', (type, expected) => {
    expect(describeActivity(event(type), undefined, 'America/New_York').sentence).toBe(expected);
  });

  it.each([
    ['REQUESTER', 'owner@example.com cancelled the cover request for Morning, Wed 9 Dec, 09:00 - 17:00.'],
    ['OFFERER', 'offerer@example.com withdrew the offer to cover Morning, Wed 9 Dec, 09:00 - 17:00.'],
    ['SHIFT_CHANGED', 'The cover request for Morning, Wed 9 Dec, 09:00 - 17:00 ended because the shift changed.'],
    ['SHIFT_DELETED', 'The cover request for Morning, Wed 9 Dec, 09:00 - 17:00 ended because the shift was deleted.'],
    ['MEMBER_REMOVED', 'The cover request for Morning, Wed 9 Dec, 09:00 - 17:00 ended because a team member was removed.'],
  ])('renders COVER_CANCELLED cause %s', (cause, expected) => {
    expect(describeActivity(event('COVER_CANCELLED', { cause }), undefined, 'America/New_York').sentence).toBe(expected);
  });

  it('handles missing cover payload fields and unknown COVER_CANCELLED causes safely', () => {
    expect(describeActivity(event('COVER_REQUESTED', {
      ownerEmail: null,
      actorEmail: null,
      shiftTitle: null,
      shiftStartsAt: null,
      shiftEndsAt: null,
    }), undefined, 'America/New_York').sentence).toBe(
      'a team member asked for cover on the shift, the scheduled time.',
    );
    expect(describeActivity(event('COVER_CANCELLED', { cause: 'UNKNOWN' })).sentence).toBe(
      'Something changed in your team.',
    );
  });
});
