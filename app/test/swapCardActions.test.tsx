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
  createdAt: '2026-12-07T13:30:00.000Z', resolvedAt: null, resolvedByUserId: null, shift: null,
};
describe('Swap card actions', () => {
  let component: renderer.ReactTestRenderer;
  let fontScale: number;
  const onApprove = jest.fn();
  const onReject = jest.fn();
  const onCancel = jest.fn();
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
  const card = (role = 'OWNER', viewer = 'requester', status = swap.status, busy = false) =>
    <ThemeProvider><SwapCard swap={{ ...swap, status }} teamTimeZone="Africa/Lagos"
      currentUserId={viewer} canManage={role !== 'STAFF'} resolveMemberEmail={(id) => `${id}@example.com`}
      onApprove={onApprove} onReject={onReject} onCancel={onCancel} actionsDisabled={busy} />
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
});
