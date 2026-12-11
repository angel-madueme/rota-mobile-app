/**
 * ROTA — BottomSheet Keyboard, Error Placement & SegmentedButton Look Tests (Phase 15)
 * Verifies:
 * - Keyboard show raises the sheet above the keyboard, shrinks maxHeight (>= 24dp top gap), and sets footer bottom padding to 24dp
 * - Keyboard hide restores bottom offset to 0, restores normal maxHeight, and restores nav-bar footer padding
 * - Body (handle, title, fields) sits inside ScrollView with keyboardShouldPersistTaps="handled" & nestedScrollEnabled, while actions footer is pinned outside ScrollView
 * - InviteSheet renders server/network error Alert before Email address inside ScrollView and scrolls body to top on error
 * - Focusing Email address triggers scroll-into-view like KeyboardAwareScreen
 * - SegmentedButton has no outer border, 1dp outlineVariant vertical divider, and TextField surface fill for unselected segments
 * - Keyboard listeners and timers are removed cleanly on close and unmount (zero open handles)
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import {
  Dimensions,
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { BottomSheet } from '../src/components/overlays/BottomSheet';
import { InviteSheet } from '../src/components/rota/people/InviteSheet';
import { SegmentedButton } from '../src/components/actions/SegmentedButton';
import { TextField } from '../src/components/inputs/TextField';
import { Button } from '../src/components/actions/Button';
import { Icon } from '../src/components/core/Icon';
import { ApiError } from '../src/lib/apiClient';
import { ThemeProvider, lightColors } from '../src/theme';

type ListenerMap = Record<string, { cb: (e: unknown) => void; remove: jest.Mock }[]>;

function mockKeyboardListeners() {
  const listeners: ListenerMap = {};
  const spy = jest.spyOn(Keyboard, 'addListener').mockImplementation(((
    event: string,
    cb: (e: unknown) => void,
  ) => {
    const remove = jest.fn();
    listeners[event] = listeners[event] ?? [];
    listeners[event].push({ cb, remove });
    return { remove } as unknown as ReturnType<typeof Keyboard.addListener>;
  }) as typeof Keyboard.addListener);

  const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
  const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

  return { spy, listeners, showEvent, hideEvent };
}

function findJsonByTestId(
  node: renderer.ReactTestRendererJSON | renderer.ReactTestRendererJSON[] | null,
  testId: string,
): renderer.ReactTestRendererJSON | null {
  if (!node) return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findJsonByTestId(child, testId);
      if (hit) return hit;
    }
    return null;
  }
  if (node.props?.testID === testId) {
    return node;
  }
  if (node.children) {
    for (const child of node.children) {
      if (typeof child === 'object' && child !== null) {
        const hit = findJsonByTestId(child, testId);
        if (hit) return hit;
      }
    }
  }
  return null;
}

function collectOrderedMarkers(
  node: renderer.ReactTestRendererJSON | renderer.ReactTestRendererJSON[] | null,
  out: string[] = [],
): string[] {
  if (!node) return out;
  if (Array.isArray(node)) {
    for (const child of node) {
      collectOrderedMarkers(child, out);
    }
    return out;
  }
  if (typeof node.props?.testID === 'string') {
    out.push(`testID:${node.props.testID}`);
  }
  if (node.children) {
    for (const child of node.children) {
      if (typeof child === 'string') {
        out.push(`text:${child}`);
      } else if (typeof child === 'object' && child !== null) {
        collectOrderedMarkers(child, out);
      }
    }
  }
  return out;
}

describe('BottomSheet Keyboard Handling, Error Position & SegmentedButton Look', () => {
  let activeComponent: renderer.ReactTestRenderer | undefined;

  afterEach(async () => {
    if (activeComponent) {
      const target = activeComponent;
      activeComponent = undefined;
      await act(async () => {
        target.unmount();
      });
    }
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('raises sheet by keyboard height, sets 24dp footer bottom padding, shrinks maxHeight (>= 24dp top space), and restores on hide', async () => {
    const { listeners, showEvent, hideEvent } = mockKeyboardListeners();
    const windowHeight = Dimensions.get('window').height;
    const insets = { top: 32, bottom: 48, left: 0, right: 0 };
    const topClearance = Math.max(24, insets.top + 24);
    const expectedClosedMaxHeight = Math.floor(
      Math.min(windowHeight * 0.92, windowHeight - topClearance),
    );
    const expectedClosedFooterPadding = Math.max(24, insets.bottom + 16);

    await act(async () => {
      activeComponent = renderer.create(
        <ThemeProvider>
          <SafeAreaInsetsContext.Provider value={insets}>
            <BottomSheet
              testID="test-sheet"
              open
              onClose={() => {}}
              title="Sheet Title"
              actions={
                <Button variant="filled" onPress={() => {}}>
                  Confirm
                </Button>
              }
            >
              <Text>Body</Text>
            </BottomSheet>
          </SafeAreaInsetsContext.Provider>
        </ThemeProvider>,
      );
    });

    const containerBefore = activeComponent!.root.findByProps({
      testID: 'test-sheet-container',
    });
    const sheetViewBefore = activeComponent!.root
      .findAllByProps({ testID: 'test-sheet' })
      .find((node) => node.type === View);
    const footerBefore = activeComponent!.root.findByProps({
      testID: 'test-sheet-footer',
    });

    expect(sheetViewBefore).toBeDefined();
    expect(StyleSheet.flatten(containerBefore.props.style).paddingBottom).toBe(0);
    expect(StyleSheet.flatten(sheetViewBefore!.props.style).maxHeight).toBe(
      expectedClosedMaxHeight,
    );
    expect(StyleSheet.flatten(footerBefore.props.style).paddingBottom).toBe(
      expectedClosedFooterPadding,
    );

    // Simulate keyboard opening with height 300 while bottom system inset is 48
    const keyboardHeight = 300;
    const expectedBottomOffset = keyboardHeight + insets.bottom; // 348
    expect((listeners[showEvent] ?? []).length).toBeGreaterThan(0);
    await act(async () => {
      for (const entry of listeners[showEvent] ?? []) {
        entry.cb({ endCoordinates: { height: keyboardHeight } });
      }
    });

    const containerOpen = activeComponent!.root.findByProps({
      testID: 'test-sheet-container',
    });
    const sheetViewOpen = activeComponent!.root
      .findAllByProps({ testID: 'test-sheet' })
      .find((node) => node.type === View);
    const footerOpen = activeComponent!.root.findByProps({
      testID: 'test-sheet-footer',
    });

    const expectedOpenMaxHeight = Math.floor(
      windowHeight - expectedBottomOffset - topClearance,
    );
    expect(StyleSheet.flatten(containerOpen.props.style).paddingBottom).toBe(
      expectedBottomOffset,
    );
    expect(StyleSheet.flatten(sheetViewOpen!.props.style).maxHeight).toBe(
      expectedOpenMaxHeight,
    );
    expect(StyleSheet.flatten(footerOpen.props.style).paddingBottom).toBe(24);
    expect(expectedOpenMaxHeight).toBeLessThan(expectedClosedMaxHeight);
    expect(
      windowHeight - expectedBottomOffset - expectedOpenMaxHeight,
    ).toBeGreaterThanOrEqual(24);

    // Simulate keyboard hiding -> container offset returns to 0, footer padding and maxHeight return
    expect((listeners[hideEvent] ?? []).length).toBeGreaterThan(0);
    await act(async () => {
      for (const entry of listeners[hideEvent] ?? []) {
        entry.cb({});
      }
    });

    const containerAfter = activeComponent!.root.findByProps({
      testID: 'test-sheet-container',
    });
    const sheetViewAfter = activeComponent!.root
      .findAllByProps({ testID: 'test-sheet' })
      .find((node) => node.type === View);
    const footerAfter = activeComponent!.root.findByProps({
      testID: 'test-sheet-footer',
    });

    expect(StyleSheet.flatten(containerAfter.props.style).paddingBottom).toBe(0);
    expect(StyleSheet.flatten(sheetViewAfter!.props.style).maxHeight).toBe(
      expectedClosedMaxHeight,
    );
    expect(StyleSheet.flatten(footerAfter.props.style).paddingBottom).toBe(
      expectedClosedFooterPadding,
    );
  });

  it('places body (title and fields) inside ScrollView with keyboardShouldPersistTaps="handled" and pins actions footer outside ScrollView', async () => {
    await act(async () => {
      activeComponent = renderer.create(
        <ThemeProvider>
          <BottomSheet
            testID="scroll-sheet"
            open
            onClose={() => {}}
            title="Scrollable"
            actions={
              <Button testID="sheet-action-btn" variant="filled" onPress={() => {}}>
                Save
              </Button>
            }
          >
            <Text testID="sheet-body-text">Inner body</Text>
          </BottomSheet>
        </ThemeProvider>,
      );
    });

    const scrollView = activeComponent!.root.findByType(ScrollView);
    expect(scrollView.props.scrollEnabled).toBe(true);
    expect(scrollView.props.nestedScrollEnabled).toBe(true);
    expect(scrollView.props.keyboardShouldPersistTaps).toBe('handled');

    // Title and body sit inside the ScrollView
    expect(scrollView.findByProps({ accessibilityRole: 'header' })).toBeDefined();
    expect(scrollView.findByProps({ testID: 'sheet-body-text' })).toBeDefined();

    // Actions footer is pinned outside the ScrollView at the bottom of the sheet
    expect(scrollView.findAllByProps({ testID: 'sheet-action-btn' })).toHaveLength(0);
    const footer = activeComponent!.root.findByProps({ testID: 'scroll-sheet-footer' });
    expect(footer.findByProps({ testID: 'sheet-action-btn' })).toBeDefined();
  });

  it('renders InviteSheet error before email field inside ScrollView, scrolls body to top on error, and keeps Send invite pinned outside ScrollView', async () => {
    jest.useFakeTimers();

    const currentlyFocusedMock = jest.fn(() => 'mock-native-handle');
    const stateObj = (
      TextInput as unknown as { State?: { currentlyFocusedInput?: () => unknown } }
    ).State;
    const origCurrentlyFocused = stateObj?.currentlyFocusedInput;
    if (stateObj) {
      stateObj.currentlyFocusedInput = currentlyFocusedMock;
    }

    const onSubmitInvite = jest.fn().mockRejectedValue(
      new ApiError({
        code: 'SEAT_LIMIT_REACHED',
        message: 'Full',
        status: 409,
      }),
    );

    try {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <InviteSheet
              open
              hasPendingInvites
              onClose={() => {}}
              onSubmitInvite={onSubmitInvite}
              onSuccess={() => {}}
              onRefetchMe={async () => {}}
            />
          </ThemeProvider>,
        );
      });

      const scrollView = activeComponent!.root.findByType(ScrollView);
      const scrollResponderSpy = jest.fn();
      const scrollToSpy = jest.fn();
      if (scrollView.instance) {
        (
          scrollView.instance as unknown as {
            scrollResponderScrollNativeHandleToKeyboard?: (...args: unknown[]) => void;
            scrollTo?: (opts: { y: number; animated?: boolean }) => void;
          }
        ).scrollResponderScrollNativeHandleToKeyboard = scrollResponderSpy;
        (
          scrollView.instance as unknown as {
            scrollTo?: (opts: { y: number; animated?: boolean }) => void;
          }
        ).scrollTo = scrollToSpy;
      }

      // Focus email input -> schedules scrollResponderScrollNativeHandleToKeyboard like KeyboardAwareScreen
      const emailInput = activeComponent!.root.findByProps({
        testID: 'invite-email-input',
      });
      await act(async () => {
        emailInput.props.onFocus();
        jest.advanceTimersByTime(60);
      });
      if (scrollView.instance && stateObj) {
        expect(scrollResponderSpy).toHaveBeenCalledWith('mock-native-handle', 24, true);
      }

      // Submit full-team invite -> error Alert renders between title and email field, scrolls body to top
      await act(async () => {
        emailInput.props.onChangeText('new@example.com');
      });
      await act(async () => {
        await activeComponent!.root
          .findByProps({ testID: 'invite-send-button' })
          .props.onPress();
      });
      await act(async () => {
        jest.advanceTimersByTime(60);
      });

      const updatedScrollView = activeComponent!.root.findByType(ScrollView);
      const errorAlert = updatedScrollView.findByProps({
        testID: 'invite-sheet-error',
      });
      expect(errorAlert).toBeDefined();
      expect(errorAlert.props.title).toBe(
        'Your team is full. Cancel an invite or remove a member to make room.',
      );

      // Send invite button stays pinned in footer outside ScrollView
      expect(
        updatedScrollView.findAllByProps({ testID: 'invite-send-button' }),
      ).toHaveLength(0);
      const footer = activeComponent!.root.findByProps({
        testID: 'invite-sheet-footer',
      });
      const sendInvite = footer.findByProps({ testID: 'invite-send-button' });
      expect(sendInvite.props.size).toBe('sheet');
      expect(sendInvite.props.fullWidth).toBe(true);

      // Verify order inside tree: title -> error Alert -> Email address input -> Role
      const ordered = collectOrderedMarkers(activeComponent!.toJSON());
      const titleIdx = ordered.indexOf('text:Invite member');
      const errorIdx = ordered.indexOf('testID:invite-sheet-error');
      const emailIdx = ordered.indexOf('testID:invite-email-input');
      expect(titleIdx).toBeGreaterThanOrEqual(0);
      expect(errorIdx).toBeGreaterThan(titleIdx);
      expect(emailIdx).toBeGreaterThan(errorIdx);

      if (scrollView.instance) {
        expect(scrollToSpy).toHaveBeenCalledWith({ y: 0, animated: true });
      }
    } finally {
      if (stateObj) {
        stateObj.currentlyFocusedInput = origCurrentlyFocused;
      }
    }
  });

  it('removes keyboard listeners on unmount and when open becomes false', async () => {
    const { listeners, showEvent, hideEvent } = mockKeyboardListeners();

    await act(async () => {
      activeComponent = renderer.create(
        <ThemeProvider>
          <BottomSheet testID="cleanup-sheet" open onClose={() => {}}>
            <Text>Hello</Text>
          </BottomSheet>
        </ThemeProvider>,
      );
    });

    const showRemove = listeners[showEvent]?.[0]?.remove;
    const hideRemove = listeners[hideEvent]?.[0]?.remove;
    expect(showRemove).toBeDefined();
    expect(hideRemove).toBeDefined();
    expect(showRemove).not.toHaveBeenCalled();
    expect(hideRemove).not.toHaveBeenCalled();

    // Closing the sheet removes listeners immediately
    await act(async () => {
      activeComponent!.update(
        <ThemeProvider>
          <BottomSheet testID="cleanup-sheet" open={false} onClose={() => {}}>
            <Text>Hello</Text>
          </BottomSheet>
        </ThemeProvider>,
      );
    });

    expect(showRemove).toHaveBeenCalledTimes(1);
    expect(hideRemove).toHaveBeenCalledTimes(1);

    // Reopening attaches fresh listeners and unmounting removes them
    await act(async () => {
      activeComponent!.update(
        <ThemeProvider>
          <BottomSheet testID="cleanup-sheet" open onClose={() => {}}>
            <Text>Hello</Text>
          </BottomSheet>
        </ThemeProvider>,
      );
    });

    const showRemove2 = listeners[showEvent]?.[1]?.remove;
    const hideRemove2 = listeners[hideEvent]?.[1]?.remove;
    expect(showRemove2).toBeDefined();
    expect(hideRemove2).toBeDefined();

    const target = activeComponent!;
    activeComponent = undefined;
    await act(async () => {
      target.unmount();
    });

    expect(showRemove2).toHaveBeenCalledTimes(1);
    expect(hideRemove2).toHaveBeenCalledTimes(1);
  });

  it('renders SegmentedButton with 1dp outlineVariant stroke, clipped fills, 1dp divider, and TextField surface fill', async () => {
    await act(async () => {
      activeComponent = renderer.create(
        <ThemeProvider>
          <View>
            <TextField testID="ref-email-input" label="Email address" value="" />
            <SegmentedButton
              testID="role-segmented"
              ariaLabel="Role"
              value="STAFF"
              onChange={() => {}}
              options={[
                { value: 'MANAGER', label: 'Manager', testID: 'role-mgr' },
                { value: 'STAFF', label: 'Staff', testID: 'role-staff' },
              ]}
            />
          </View>
        </ThemeProvider>,
      );
    });

    const tree = activeComponent!.toJSON() as renderer.ReactTestRendererJSON;
    const groupNode = findJsonByTestId(tree, 'role-segmented')!;
    const dividerNode = findJsonByTestId(tree, 'role-segmented-divider-1')!;
    const mgrNode = findJsonByTestId(tree, 'role-mgr')!;
    const staffNode = findJsonByTestId(tree, 'role-staff')!;

    const groupStyle = StyleSheet.flatten(groupNode.props.style);
    const dividerStyle = StyleSheet.flatten(dividerNode.props.style);
    const mgrStyle = StyleSheet.flatten(mgrNode.props.style);
    const staffStyle = StyleSheet.flatten(staffNode.props.style);

    // Reference TextField container styles (parent View wrapping TextInput)
    const refTextInput = activeComponent!.root
      .findAllByProps({ testID: 'ref-email-input' })
      .find((node) => node.type === TextInput)!;
    expect(refTextInput).toBeDefined();
    const textFieldBoxStyle = StyleSheet.flatten(refTextInput.parent!.props.style);

    // 1dp outer stroke matching TextField resting border token (outlineVariant), with fills clipped inside
    expect(groupStyle.borderWidth).toBe(1);
    expect(groupStyle.borderColor).toBe(lightColors.outlineVariant);
    expect(groupStyle.borderColor).toBe(textFieldBoxStyle.borderColor);
    expect(groupStyle.overflow).toBe('hidden');
    expect(mgrStyle.borderWidth ?? 0).toBe(0);
    expect(staffStyle.borderWidth ?? 0).toBe(0);

    // 1dp full-height divider matches TextField resting border token (outlineVariant)
    expect(dividerStyle.width).toBe(1);
    expect(dividerStyle.alignSelf).toBe('stretch');
    expect(dividerStyle.backgroundColor).toBe(lightColors.outlineVariant);
    expect(dividerStyle.backgroundColor).toBe(textFieldBoxStyle.borderColor);

    // Unselected segment fill matches TextField resting fill token (surface)
    expect(mgrStyle.backgroundColor).toBe(lightColors.surface);
    expect(mgrStyle.backgroundColor).toBe(textFieldBoxStyle.backgroundColor);

    // Selected segment preserves tinted fill, >= 48dp touch height, accessibilityState.selected, and no check tick
    expect(staffStyle.backgroundColor).toBe(lightColors.secondaryContainer);
    expect(mgrStyle.minHeight).toBeGreaterThanOrEqual(48);
    expect(staffStyle.minHeight).toBeGreaterThanOrEqual(48);
    const mgrPressable = activeComponent!.root.findByProps({
      testID: 'role-mgr',
    });
    const staffPressable = activeComponent!.root.findByProps({
      testID: 'role-staff',
    });
    expect(mgrPressable.props.accessibilityState.selected).toBe(false);
    expect(staffPressable.props.accessibilityState.selected).toBe(true);
    expect(
      staffPressable.findAllByType(Icon).filter((i) => i.props.name === 'check'),
    ).toHaveLength(0);
  });
});
