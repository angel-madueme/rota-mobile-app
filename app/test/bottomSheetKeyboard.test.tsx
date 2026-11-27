/**
 * ROTA — BottomSheet & InviteSheet Keyboard Handling Tests (Phase 15 fix)
 * Verifies:
 * - Keyboard show raises the sheet above the keyboard and shrinks maxHeight leaving >= 24dp top gap
 * - Keyboard hide restores bottom offset to 0 and restores normal maxHeight
 * - ScrollView uses keyboardShouldPersistTaps="handled", nestedScrollEnabled, and wraps content + actions
 * - Focusing Email address triggers scroll-into-view like KeyboardAwareScreen
 * - Server/network error Alerts in InviteSheet render inside the scrollable area (above Send invite)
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
import { Button } from '../src/components/actions/Button';
import { ApiError } from '../src/lib/apiClient';
import { ThemeProvider } from '../src/theme';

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

describe('BottomSheet Keyboard Handling & Scrolling', () => {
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

  it('raises sheet by exact keyboard height, shrinks maxHeight with >= 24dp top space, and restores on hide', async () => {
    const { listeners, showEvent, hideEvent } = mockKeyboardListeners();
    const windowHeight = Dimensions.get('window').height;
    const insets = { top: 32, bottom: 24, left: 0, right: 0 };
    const topClearance = Math.max(24, insets.top + 24);
    const expectedClosedMaxHeight = Math.floor(
      Math.min(windowHeight * 0.92, windowHeight - topClearance),
    );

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

    expect(sheetViewBefore).toBeDefined();
    expect(StyleSheet.flatten(containerBefore.props.style).paddingBottom).toBe(0);
    expect(StyleSheet.flatten(sheetViewBefore!.props.style).maxHeight).toBe(
      expectedClosedMaxHeight,
    );

    // Simulate keyboard opening with height 320
    const keyboardHeight = 320;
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

    const expectedOpenMaxHeight = Math.floor(
      windowHeight - keyboardHeight - topClearance,
    );
    expect(StyleSheet.flatten(containerOpen.props.style).paddingBottom).toBe(
      keyboardHeight,
    );
    expect(StyleSheet.flatten(sheetViewOpen!.props.style).maxHeight).toBe(
      expectedOpenMaxHeight,
    );
    expect(expectedOpenMaxHeight).toBeLessThan(expectedClosedMaxHeight);
    expect(windowHeight - keyboardHeight - expectedOpenMaxHeight).toBeGreaterThanOrEqual(
      24,
    );

    // Simulate keyboard hiding -> offset returns to 0 and maxHeight returns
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

    expect(StyleSheet.flatten(containerAfter.props.style).paddingBottom).toBe(0);
    expect(StyleSheet.flatten(sheetViewAfter!.props.style).maxHeight).toBe(
      expectedClosedMaxHeight,
    );
  });

  it('renders scrollable body and actions with keyboardShouldPersistTaps="handled" and nestedScrollEnabled', async () => {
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

    // Both body and actions are inside the ScrollView so nothing is unreachable at larger font scales
    expect(scrollView.findByProps({ testID: 'sheet-body-text' })).toBeDefined();
    expect(scrollView.findByProps({ testID: 'sheet-action-btn' })).toBeDefined();
  });

  it('renders InviteSheet error alert inside the ScrollView above Send invite and scrolls focused field into view', async () => {
    jest.useFakeTimers();

    const currentlyFocusedMock = jest.fn(() => 'mock-native-handle');
    const stateObj = (TextInput as unknown as { State?: { currentlyFocusedInput?: () => unknown } }).State;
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
      const scrollToEndSpy = jest.fn();
      if (scrollView.instance) {
        (scrollView.instance as unknown as {
          scrollResponderScrollNativeHandleToKeyboard?: (...args: unknown[]) => void;
          scrollToEnd?: (opts: { animated?: boolean }) => void;
        }).scrollResponderScrollNativeHandleToKeyboard = scrollResponderSpy;
        (scrollView.instance as unknown as {
          scrollToEnd?: (opts: { animated?: boolean }) => void;
        }).scrollToEnd = scrollToEndSpy;
      }

      // Focus email input -> schedules scrollResponderScrollNativeHandleToKeyboard just like KeyboardAwareScreen
      const emailInput = activeComponent!.root.findByProps({ testID: 'invite-email-input' });
      await act(async () => {
        emailInput.props.onFocus();
        jest.advanceTimersByTime(60);
      });
      if (scrollView.instance && stateObj) {
        expect(scrollResponderSpy).toHaveBeenCalledWith('mock-native-handle', 24, true);
      }

      // Submit invalid/full team invite -> error Alert appears inside ScrollView above Send invite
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
      const errorAlert = updatedScrollView.findByProps({ testID: 'invite-sheet-error' });
      expect(errorAlert).toBeDefined();
      expect(errorAlert.props.title).toBe(
        'Your team is full. Cancel an invite to make room.',
      );
      expect(updatedScrollView.findByProps({ testID: 'invite-send-button' })).toBeDefined();
      if (scrollView.instance) {
        expect(scrollToEndSpy).toHaveBeenCalledWith({ animated: true });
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
});
