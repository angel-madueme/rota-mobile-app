import React from 'react';
import * as RN from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { ThemeProvider, lightColors } from '../src/theme';
import { Button } from '../src/components/actions/Button';
import { SwapCard } from '../src/components/rota/scheduling/SwapCard';
import type { SwapRequest } from '../src/lib/swaps';

const swap: SwapRequest = {
  id: 'pending', shiftId: 'shift', status: 'PENDING',
  requesterUserId: 'requester', targetUserId: 'target',
  createdAt: '2026-12-07T13:30:00.000Z', targetAcceptedAt: '2026-12-09T12:35:00.000Z', resolvedAt: null, resolvedByUserId: null, shift: null,
};
describe('Swap card actions', () => {
  let component: renderer.ReactTestRenderer;
  let fontScale: number;
  const onApprove = jest.fn();
  const onReject = jest.fn();
  const onCancel = jest.fn();
  const onAccept = jest.fn();
  const onDecline = jest.fn();
  beforeEach(() => {
    fontScale = 1;
    jest.spyOn(RN.Dimensions, 'get').mockImplementation(() => ({
      width: 360, height: 800, scale: 1, fontScale,
    }));
  });
  afterEach(async () => {
    await act(async () => { component?.unmount(); });
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });
  const card = (role = 'OWNER', viewer = 'requester', status = swap.status, busy = false, accepted = true) =>
    <ThemeProvider><SwapCard swap={{ ...swap, status, targetAcceptedAt: accepted ? swap.targetAcceptedAt : null }} teamTimeZone="Africa/Lagos"
      currentUserId={viewer} canManage={role !== 'STAFF'} resolveMemberEmail={(id) => `${id}@example.com`}
      onAccept={onAccept} onDecline={onDecline} onApprove={onApprove} onReject={onReject} onCancel={onCancel} actionsDisabled={busy} />
    </ThemeProvider>;
  async function render(element: React.ReactElement = card()) {
    await act(async () => { component = renderer.create(element); });
  }
  const buttons = () => component.root.findAllByType(Button);
  const actionRow = () => component.root.findByProps({ testID: 'swap-actions-pending' });
  const labels = () => buttons().map((node) => node.props.children);
  const label = (value: string) => component.root.findAllByType(RN.Text)
    .find((node) => node.props.children === value)!;

  it.each<[string, string, string[]]>([
    ['OWNER', 'viewer', ['Reject', 'Approve']],
    ['MANAGER', 'viewer', ['Reject', 'Approve']],
    ['OWNER', 'requester', ['Cancel', 'Approve']],
    ['MANAGER', 'requester', ['Cancel', 'Approve']],
    ['OWNER', 'target', ['Reject', 'Approve']],
    ['MANAGER', 'target', ['Reject', 'Approve']],
    ['STAFF', 'requester', ['Cancel']],
    ['STAFF', 'target', []],
    ['STAFF', 'viewer', []],
  ])('shows only the allowed actions for %s as %s', async (role, viewer, expected) => {
    await render(card(role, viewer));
    expect(labels()).toEqual(expected);
    expect(buttons().length).toBeLessThanOrEqual(2);
  });
  it.each(['APPROVED', 'REJECTED', 'CANCELLED'] as const)(
    'shows no actions for a resolved %s swap', async (status) => {
      await render(card('OWNER', 'requester', status));
      expect(buttons()).toHaveLength(0);
    },
  );
  it('shares horizontal width equally and preserves outlined and filled colors', async () => {
    await render();
    expect(RN.StyleSheet.flatten(actionRow().props.style).flexDirection).toBe('row');
    const [secondary, approve] = buttons();
    expect(secondary.props.variant).toBe('outlined');
    expect(secondary.props.destructive).toBe(true);
    expect(approve.props.variant).toBe('filled');
    for (const button of buttons()) {
      expect(RN.StyleSheet.flatten(button.props.style)).toEqual({ flex: 1 });
    }
    expect(RN.StyleSheet.flatten(label('Cancel').props.style).color).toBe(lightColors.textError);
    expect(RN.StyleSheet.flatten(label('Approve').props.style).color).toBe(lightColors.buttonFilledLabel);
  });
  it('stacks full-width buttons with Approve first at the largest font scale', async () => {
    fontScale = 2;
    await render();
    expect(RN.StyleSheet.flatten(actionRow().props.style).flexDirection).toBe('column');
    expect(labels()).toEqual(['Approve', 'Cancel']);
    for (const button of buttons()) {
      expect(button.props.fullWidth).toBe(true);
      const pressable = button.findByProps({ accessibilityRole: 'button' });
      expect(RN.StyleSheet.flatten(pressable.props.style({ pressed: false })).width).toBe('100%');
    }
  });
  it('stacks when a label wraps at normal scale and rechecks after a width change', async () => {
    await render(card('OWNER', 'viewer'));
    await act(async () => { actionRow().props.onLayout({ nativeEvent: { layout: { width: 140 } } }); });
    await act(async () => { label('Approve').props.onTextLayout({ nativeEvent: { lines: [{}, {}] } }); });
    expect(RN.StyleSheet.flatten(actionRow().props.style).flexDirection).toBe('column');
    expect(labels()).toEqual(['Approve', 'Reject']);
    // A single line in the stacked layout must not cause row/column oscillation.
    await act(async () => { label('Approve').props.onTextLayout({ nativeEvent: { lines: [{}] } }); });
    expect(RN.StyleSheet.flatten(actionRow().props.style).flexDirection).toBe('column');
    await act(async () => { actionRow().props.onLayout({ nativeEvent: { layout: { width: 360 } } }); });
    expect(RN.StyleSheet.flatten(actionRow().props.style).flexDirection).toBe('row');
    expect(labels()).toEqual(['Reject', 'Approve']);
  });
  it('allows complete labels to wrap and buttons to grow without a fixed height', async () => {
    fontScale = 2;
    await render();
    for (const value of ['Approve', 'Cancel']) {
      expect(label(value).props.numberOfLines).toBeUndefined();
    }
    for (const button of buttons()) {
      const pressable = button.findByProps({ accessibilityRole: 'button' });
      const style = RN.StyleSheet.flatten(pressable.props.style({ pressed: false }));
      expect(style.height).toBeUndefined();
      expect(style.minHeight).toBe(40);
      expect(style.paddingVertical).toBe(8);
    }
  });
  it('keeps Cancel and Approve callbacks and disables both buttons while busy', async () => {
    await render();
    for (const button of buttons()) {
      await act(async () => { button.findByProps({ accessibilityRole: 'button' }).props.onPress(); });
    }
    expect(onCancel).toHaveBeenCalledWith('pending');
    expect(onApprove).toHaveBeenCalledWith('pending');
    expect(onReject).not.toHaveBeenCalled();
    await act(async () => { component.update(card('OWNER', 'requester', 'PENDING', true)); });
    for (const button of buttons()) {
      const pressable = button.findByProps({ accessibilityRole: 'button' });
      expect(pressable.props.accessibilityState.disabled).toBe(true);
      expect(pressable.props.onPress).toBeUndefined();
    }
  });

  it.each<[string, string, string[]]>([
    ['OWNER', 'viewer', ['Reject']], ['MANAGER', 'viewer', ['Reject']],
    ['OWNER', 'requester', ['Cancel']], ['MANAGER', 'requester', ['Cancel']],
    ['OWNER', 'target', ['Decline', 'Accept']], ['MANAGER', 'target', ['Decline', 'Accept']],
    ['STAFF', 'requester', ['Cancel']], ['STAFF', 'target', ['Decline', 'Accept']],
    ['STAFF', 'viewer', []],
  ])('shows unaccepted consent actions for %s as %s', async (role, viewer, expected) => {
    await render(card(role, viewer, 'PENDING', false, false));
    expect(labels()).toEqual(expected); expect(buttons().length).toBeLessThanOrEqual(2);
  });
  it.each([1.3, 2])('stacks Accept first at font scale %s without truncation or ticks', async (scale) => {
    fontScale = scale;
    await render(card('STAFF', 'target', 'PENDING', false, false));
    expect(labels()).toEqual(['Accept', 'Decline']);
    expect(RN.StyleSheet.flatten(actionRow().props.style).flexDirection).toBe('column');
    for (const button of buttons()) expect(button.props.wrapLabel).toBe(true);
    expect(component.root.findAllByProps({ name: 'check' })).toHaveLength(0);
  });
  it('stacks Accept first when its label wraps and calls only consent callbacks', async () => {
    await render(card('MANAGER', 'target', 'PENDING', false, false));
    await act(async () => { label('Accept').props.onTextLayout({ nativeEvent: { lines: [{},{}] } }); });
    expect(labels()).toEqual(['Accept', 'Decline']);
    for (const button of buttons()) await act(async () => {
      button.findByProps({ accessibilityRole: 'button' }).props.onPress();
    });
    expect(onAccept).toHaveBeenCalledWith('pending'); expect(onDecline).toHaveBeenCalledWith('pending');
    expect(onApprove).not.toHaveBeenCalled(); expect(onReject).not.toHaveBeenCalled();
  });
  it('shows waiting, accepted and declined-by email copy with removed-person fallback', async () => {
    await render(card('STAFF', 'requester', 'PENDING', false, false));
    const text = () => JSON.stringify(component.toJSON());
    expect(text()).toContain('Waiting for target@example.com to accept');
    await act(async () => { component.update(card('STAFF', 'requester')); });
    expect(text()).toContain('target@example.com accepted, waiting for approval');
    await act(async () => { component.update(<ThemeProvider><SwapCard
      swap={{ ...swap, status: 'REJECTED', resolvedByUserId: 'target' }}
      teamTimeZone="Africa/Lagos" canManage={false} resolveMemberEmail={() => 'Former team member'} />
    </ThemeProvider>); });
    expect(text()).toContain('Declined by');
    expect(text()).toContain('Former team member');
    expect(buttons()).toHaveLength(0);
  });

  it('hides Accept and Approve on ended shifts, shows "This shift has ended.", and keeps Decline, Reject, and Cancel (while keeping Accept/Approve while in progress)', async () => {
    const shiftWindow = {
      id: 'shift_win_1',
      title: 'Evening Bar',
      startsAt: '2026-12-09T09:00:00.000Z',
      endsAt: '2026-12-09T17:00:00.000Z',
      assigneeUserId: 'requester',
    };
    const inProgressNow = new Date('2026-12-09T12:00:00.000Z');
    const exactEndNow = new Date('2026-12-09T17:00:00.000Z');

    // In progress -> Accept and Approve stay visible, no ended text
    await render(
      <ThemeProvider>
        <SwapCard
          swap={{ ...swap, targetAcceptedAt: null, shift: shiftWindow }}
          teamTimeZone="Africa/Lagos"
          currentUserId="target"
          canManage={false}
          now={inProgressNow}
          resolveMemberEmail={(id) => `${id}@example.com`}
        />
      </ThemeProvider>,
    );
    expect(labels()).toEqual(['Decline', 'Accept']);
    expect(JSON.stringify(component.toJSON())).not.toContain('This shift has ended.');

    await render(
      <ThemeProvider>
        <SwapCard
          swap={{ ...swap, shift: shiftWindow }}
          teamTimeZone="Africa/Lagos"
          currentUserId="viewer"
          canManage
          now={inProgressNow}
          resolveMemberEmail={(id) => `${id}@example.com`}
        />
      </ThemeProvider>,
    );
    expect(labels()).toEqual(['Reject', 'Approve']);
    expect(JSON.stringify(component.toJSON())).not.toContain('This shift has ended.');

    // Ended (endsAt === now): target sees only Decline + "This shift has ended."
    await render(
      <ThemeProvider>
        <SwapCard
          swap={{ ...swap, targetAcceptedAt: null, shift: shiftWindow }}
          teamTimeZone="Africa/Lagos"
          currentUserId="target"
          canManage
          now={exactEndNow}
          resolveMemberEmail={(id) => `${id}@example.com`}
        />
      </ThemeProvider>,
    );
    expect(labels()).toEqual(['Decline']);
    expect(JSON.stringify(component.toJSON())).toContain('This shift has ended.');

    // Ended (accepted swap): manager sees only Reject + "This shift has ended."
    await render(
      <ThemeProvider>
        <SwapCard
          swap={{ ...swap, shift: shiftWindow }}
          teamTimeZone="Africa/Lagos"
          currentUserId="viewer"
          canManage
          now={exactEndNow}
          resolveMemberEmail={(id) => `${id}@example.com`}
        />
      </ThemeProvider>,
    );
    expect(labels()).toEqual(['Reject']);
    expect(JSON.stringify(component.toJSON())).toContain('This shift has ended.');

    // Ended (requester manager): sees only Cancel + "This shift has ended."
    await render(
      <ThemeProvider>
        <SwapCard
          swap={{ ...swap, shift: shiftWindow }}
          teamTimeZone="Africa/Lagos"
          currentUserId="requester"
          canManage
          now={exactEndNow}
          resolveMemberEmail={(id) => `${id}@example.com`}
        />
      </ThemeProvider>,
    );
    expect(labels()).toEqual(['Cancel']);
    expect(JSON.stringify(component.toJSON())).toContain('This shift has ended.');
  });
});
