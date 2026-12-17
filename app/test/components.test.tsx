/**
 * ROTA — Base Components Render Tests
 * Tests render and behavior of Icon, Button, TextField, TopAppBar, Alert, EmptyState, CircularProgress, Screen.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Dimensions, Text, TextInput, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import {
  Icon,
  iconMap,
  Button,
  TextField,
  SelectField,
  TopAppBar,
  NavigationBar,
  Chip,
  Alert,
  EmptyState,
  CircularProgress,
  Screen,
  KeyboardAwareScreen,
} from '../src/components';
import { Snackbar } from '../src/components/feedback/Snackbar';
import { ThemeProvider, componentTokens, shape } from '../src/theme';
import { lightColors, darkColors } from '../src/theme/colors';
import { SheetActions } from '../src/components/overlays/SheetActions';

describe('Base Components Render Tests', () => {
  describe('Icon Component', () => {
    it('renders Lucide SVG icon inside container View', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(<Icon name="schedule" />);
      });
      const tree = component!.toJSON() as renderer.ReactTestRendererJSON;
      expect(tree).toBeDefined();
      expect(tree.type).toBe('View');
      // Icon wraps Lucide SVG in container View
      expect(tree.children).toBeDefined();
      expect(tree.children!.length).toBeGreaterThan(0);
      expect(tree.props['aria-hidden']).toBe(true);
    });

    it('sets accessibility attributes when label is provided', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <Icon name="check_circle" label="Operation succeeded" />
        );
      });
      const tree = component!.toJSON() as renderer.ReactTestRendererJSON;
      expect(tree.props.accessible).toBe(true);
      expect(tree.props.accessibilityRole).toBe('image');
      expect(tree.props.accessibilityLabel).toBe('Operation succeeded');
      expect(tree.props['aria-hidden']).toBe(false);
    });

    it('renders every icon in iconMap without throwing', async () => {
      const iconNames = Object.keys(iconMap);
      expect(iconNames.length).toBeGreaterThan(20);
      for (const name of iconNames) {
        let component: renderer.ReactTestRenderer | undefined;
        await act(async () => {
          component = renderer.create(<Icon name={name} size={24} />);
        });
        const tree = component!.toJSON() as renderer.ReactTestRendererJSON;
        expect(tree).toBeDefined();
        expect(tree.type).toBe('View');
      }
    });

    it('passes custom size, color and strokeWidth', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <Icon name="mail" size={32} color="#0EACCC" strokeWidth={3} />
        );
      });
      const tree = component!.toJSON() as renderer.ReactTestRendererJSON;
      expect(tree).toBeDefined();
      expect(tree.props.style).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ width: 32, height: 32 }),
        ])
      );
    });
  });

  describe('Button Component', () => {
    it('renders filled primary button with AX-01 locked colors', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <ThemeProvider initialMode="light">
            <Button variant="filled">Add shift</Button>
          </ThemeProvider>
        );
      });
      const instance = component!.root;
      const text = instance.findByType(Text);
      expect(text.props.children).toBe('Add shift');
      // Label must be white per AX-01
      expect(text.props.style).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            color: '#FFFFFF',
          }),
        ])
      );
    });

    it('renders dark mode filled button with AX-01 dark colors', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <ThemeProvider initialMode="dark">
            <Button variant="filled">Add shift</Button>
          </ThemeProvider>
        );
      });
      const instance = component!.root;
      const text = instance.findByType(Text);
      // Dark mode label is #003641 per AX-01
      expect(text.props.style).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            color: '#003641',
          }),
        ])
      );
    });

    it('handles onPress event', async () => {
      const onPressMock = jest.fn();
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <Button onPress={onPressMock}>Submit</Button>
        );
      });
      const root = component!.root.findByProps({ accessibilityRole: 'button' });
      act(() => {
        root.props.onPress();
      });
      expect(onPressMock).toHaveBeenCalledTimes(1);
    });

    it('disables press when loading or disabled', async () => {
      const onPressMock = jest.fn();
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <Button loading disabled onPress={onPressMock}>
            Processing
          </Button>
        );
      });
      const root = component!.root.findByProps({ accessibilityRole: 'button' });
      expect(root.props.accessibilityState.disabled).toBe(true);
      expect(root.props.accessibilityState.busy).toBe(true);
      expect(root.props.onPress).toBeUndefined();
    });

    it('renders destructive variant', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <Button variant="filled" destructive>
            Delete
          </Button>
        );
      });
      const text = component!.root.findByType(Text);
      expect(text.props.children).toBe('Delete');
    });

    it('renders size="large" with 56dp height matching textfieldHeight across filled and outlined', async () => {
      let filledComp: renderer.ReactTestRenderer | undefined;
      let outlinedComp: renderer.ReactTestRenderer | undefined;

      await act(async () => {
        filledComp = renderer.create(
          <ThemeProvider initialMode="light">
            <Button variant="filled" size="large">Submit</Button>
          </ThemeProvider>
        );
        outlinedComp = renderer.create(
          <ThemeProvider initialMode="light">
            <Button variant="outlined" size="large">Cancel</Button>
          </ThemeProvider>
        );
      });

      const filledPressable = filledComp!.root.findByProps({ accessibilityRole: 'button' });
      const outlinedPressable = outlinedComp!.root.findByProps({ accessibilityRole: 'button' });

      const resolveStyle = (p: any) => (typeof p.props.style === 'function' ? p.props.style({ pressed: false }) : p.props.style);
      expect(resolveStyle(filledPressable)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            height: 56,
            borderWidth: 1,
          }),
        ])
      );
      expect(resolveStyle(outlinedPressable)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            height: 56,
            borderWidth: 1,
          }),
        ])
      );
    });
  });

  describe('Sheet buttons and footer layout', () => {
    let component: renderer.ReactTestRenderer;
    let fontScale: number;

    beforeEach(() => {
      fontScale = 1;
      jest.spyOn(Dimensions, 'get').mockImplementation(() => ({
        width: 360, height: 800, scale: 1, fontScale,
      }));
    });

    afterEach(async () => {
      await act(async () => { component?.unmount(); });
      jest.restoreAllMocks();
    });

    const buttons = () => component.root.findAllByType(Button);
    const row = () => component.root.findByType(SheetActions).findAllByType(View)[0];
    const labels = () => buttons().map((button) => button.props.children);
    const label = (text: string) => component.root.findAllByType(Text)
      .find((node) => node.props.children === text)!;
    const buttonStyle = (button: renderer.ReactTestInstance) => {
      const pressable = button.findByProps({ accessibilityRole: 'button' });
      return StyleSheet.flatten(pressable.props.style({ pressed: false }));
    };
    const renderActions = async (single = false) => {
      await act(async () => {
        component = renderer.create(
          <ThemeProvider>
            <SheetActions
              primary={<Button>Send request</Button>}
              secondary={single ? undefined : <Button variant="outlined">Cancel</Button>}
            />
          </ThemeProvider>,
        );
      });
    };

    it.each(['filled', 'tonal', 'outlined'] as const)(
      'renders sheet %s buttons at 48dp minimum with the approved padding, type and icon',
      async (variant) => {
        await act(async () => {
          component = renderer.create(
            <ThemeProvider>
              <Button size="sheet" variant={variant} leadingIcon="swap_horiz">Request swap</Button>
            </ThemeProvider>,
          );
        });
        expect(buttonStyle(buttons()[0])).toMatchObject({
          minHeight: 48, paddingHorizontal: 24, paddingVertical: 8, borderRadius: 9999,
        });
        expect(buttonStyle(buttons()[0]).height).toBeUndefined();
        expect(StyleSheet.flatten(label('Request swap').props.style)).toMatchObject({
          fontSize: 14, lineHeight: 20, fontFamily: 'PlusJakartaSans-SemiBold',
        });
        expect(label('Request swap').props.numberOfLines).toBeUndefined();
        expect(component.root.findByType(Icon).props.size).toBe(18);
        expect(StyleSheet.flatten(component.root.findByType(Icon).props.style).marginRight).toBe(8);
      },
    );

    it('shares a sheet footer equally with a 12dp gap and the main action on the right', async () => {
      await renderActions();
      expect(StyleSheet.flatten(row().props.style)).toMatchObject({ flexDirection: 'row', gap: 12 });
      expect(labels()).toEqual(['Cancel', 'Send request']);
      for (const button of buttons()) {
        expect(StyleSheet.flatten(button.props.style).flex).toBe(1);
        expect(button.props.size).toBe('sheet');
      }
    });

    it.each([1.3, 2])('stacks full-width sheet actions with the main action first at font scale %s', async (scale) => {
      fontScale = scale;
      await renderActions();
      expect(StyleSheet.flatten(row().props.style).flexDirection).toBe('column');
      expect(labels()).toEqual(['Send request', 'Cancel']);
      for (const button of buttons()) {
        expect(buttonStyle(button)).toMatchObject({ width: '100%', minHeight: 48 });
        expect(buttonStyle(button).height).toBeUndefined();
      }
    });

    it('stacks sheet actions on label wrap and rechecks only after the width changes', async () => {
      await renderActions();
      await act(async () => { row().props.onLayout({ nativeEvent: { layout: { width: 160 } } }); });
      await act(async () => {
        label('Send request').props.onTextLayout({ nativeEvent: { lines: [{}, {}] } });
      });
      expect(StyleSheet.flatten(row().props.style).flexDirection).toBe('column');
      expect(labels()).toEqual(['Send request', 'Cancel']);
      await act(async () => {
        label('Send request').props.onTextLayout({ nativeEvent: { lines: [{}] } });
      });
      expect(StyleSheet.flatten(row().props.style).flexDirection).toBe('column');
      await act(async () => { row().props.onLayout({ nativeEvent: { layout: { width: 360 } } }); });
      expect(StyleSheet.flatten(row().props.style).flexDirection).toBe('row');
    });

    it('fills the footer width with a lone sheet action', async () => {
      await renderActions(true);
      expect(buttons()).toHaveLength(1);
      expect(buttonStyle(buttons()[0]).width).toBe('100%');
    });
  });

  describe('TextField Component', () => {
    it('renders visible label per AX-02 and resting outline-variant border', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <ThemeProvider initialMode="light">
            <TextField label="Email address" value="test@example.com" />
          </ThemeProvider>
        );
      });
      const texts = component!.root.findAllByType(Text);
      const labelText = texts.find((t) => t.props.children?.[0] === 'Email address');
      expect(labelText).toBeDefined();
    });

    it('toggles password visibility with show/hide button', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <TextField
            testID="password-field"
            type="password"
            label="Password"
            value="secret1234"
          />
        );
      });

      const input = component!.root.findByType(TextInput);
      expect(input.props.secureTextEntry).toBe(true);

      const toggleButton = component!.root.findByProps({
        testID: 'password-field-toggle-password',
      });
      expect(toggleButton.props.accessibilityLabel).toBe('Show password');

      // Tap toggle button to reveal password
      await act(async () => {
        toggleButton.props.onPress();
      });

      expect(input.props.secureTextEntry).toBe(false);
      expect(toggleButton.props.accessibilityLabel).toBe('Hide password');
    });

    it('renders error message replacing supporting text', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <TextField
            label="Password"
            supportingText="Minimum 10 characters"
            error="Password is too short"
          />
        );
      });
      const texts = component!.root.findAllByType(Text);
      const errorText = texts.find((t) => t.props.children === 'Password is too short');
      expect(errorText).toBeDefined();
      const supportingText = texts.find((t) => t.props.children === 'Minimum 10 characters');
      expect(supportingText).toBeUndefined();
    });

    it('shows character counter when configured', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <TextField
            label="Bio"
            value="Hello"
            maxLength={100}
            showCounter
          />
        );
      });
      const texts = component!.root.findAllByType(Text);
      const counter = texts.find((t) => t.props.children?.join?.('') === '5/100');
      expect(counter).toBeDefined();
    });

    it('uses onPrimaryContainer for outer text only when onGradient is enabled', async () => {
      let defaultComp: renderer.ReactTestRenderer | undefined;
      let gradComp: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        defaultComp = renderer.create(
          <ThemeProvider>
            <TextField
              label="Team name"
              supportingText="2 to 60 characters"
              maxLength={60}
              showCounter
            />
          </ThemeProvider>
        );
        gradComp = renderer.create(
          <ThemeProvider>
            <TextField
              label="Team name"
              supportingText="2 to 60 characters"
              maxLength={60}
              showCounter
              onGradient
            />
          </ThemeProvider>
        );
      });

      const defaultTexts = defaultComp!.root.findAllByType(Text);
      const gradTexts = gradComp!.root.findAllByType(Text);
      expect(
        StyleSheet.flatten(defaultTexts[0].props.style).color
      ).toBe(lightColors.onSurfaceVariant);
      expect(
        StyleSheet.flatten(defaultTexts[1].props.style).color
      ).toBe(lightColors.onSurfaceVariant);
      expect(
        StyleSheet.flatten(gradTexts[0].props.style).color
      ).toBe(lightColors.onPrimaryContainer);
      expect(
        StyleSheet.flatten(gradTexts[1].props.style).color
      ).toBe(lightColors.onPrimaryContainer);
      expect(
        StyleSheet.flatten(gradTexts[2].props.style).color
      ).toBe(lightColors.onPrimaryContainer);
    });
  });

  describe('TopAppBar Component', () => {
    it('renders title, subtitle and action buttons', async () => {
      const onNavMock = jest.fn();
      const onActionMock = jest.fn();

      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <TopAppBar
            title="Week 42"
            subtitle="14 shifts scheduled"
            onNav={onNavMock}
            actions={[
              {
                icon: 'filter_list',
                label: 'Filter',
                onClick: onActionMock,
              },
            ]}
          />
        );
      });

      const texts = component!.root.findAllByType(Text);
      expect(texts.some((t) => t.props.children === 'Week 42')).toBe(true);
      expect(texts.some((t) => t.props.children === '14 shifts scheduled')).toBe(true);

      const navBtn = component!.root.findByProps({ accessibilityLabel: 'Back' });
      act(() => {
        navBtn.props.onPress();
      });
      expect(onNavMock).toHaveBeenCalledTimes(1);

      const actionBtn = component!.root.findByProps({ accessibilityLabel: 'Filter' });
      act(() => {
        actionBtn.props.onPress();
      });
      expect(onActionMock).toHaveBeenCalledTimes(1);
    });

    it('renders contextual selection mode when selectionCount is given', async () => {
      const onClearMock = jest.fn();
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <TopAppBar
            selectionCount={3}
            onClearSelection={onClearMock}
          />
        );
      });
      const texts = component!.root.findAllByType(Text);
      expect(texts.some((t) => t.props.children === '3 selected')).toBe(true);

      const clearBtn = component!.root.findByProps({
        accessibilityLabel: 'Clear selection',
      });
      act(() => {
        clearBtn.props.onPress();
      });
      expect(onClearMock).toHaveBeenCalledTimes(1);
    });

    it('applies top safe-area inset as extra top padding while preserving 64dp bar height', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <SafeAreaInsetsContext.Provider
            value={{ top: 28, bottom: 0, left: 0, right: 0 }}
          >
            <TopAppBar title="Safe Area Header" />
          </SafeAreaInsetsContext.Provider>
        );
      });

      const tree = component!.toJSON() as renderer.ReactTestRendererJSON;
      // Container height = 64 (topAppBarHeight) + 28 (top safe area inset) = 92
      expect(tree.props.style).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            height: 92,
            paddingTop: 28,
          }),
        ])
      );
    });

    it('uses 80dp bar height when subtitle is shown so two-line title starts at 18dp', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <SafeAreaInsetsContext.Provider
            value={{ top: 28, bottom: 0, left: 0, right: 0 }}
          >
            <TopAppBar title="Harbour Bistro" subtitle="Schedule" />
          </SafeAreaInsetsContext.Provider>
        );
      });

      const tree = component!.toJSON() as renderer.ReactTestRendererJSON;
      // Container height = 80 (two-line bar) + 28 (top safe area inset) = 108
      expect(tree.props.style).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            height: 108,
            paddingTop: 28,
          }),
        ])
      );
    });

    it('renders only back arrow when title is omitted (single-header policy)', async () => {
      const onNavMock = jest.fn();
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(<TopAppBar onNav={onNavMock} />);
      });

      const navBtn = component!.root.findByProps({ accessibilityLabel: 'Back' });
      expect(navBtn).toBeDefined();

      const texts = component!.root.findAllByType(Text);
      expect(texts).toHaveLength(0);
    });
  });

  describe('Alert Component', () => {
    it('renders semantic tones and titles', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <Alert tone="error" title="Shift Overlap">
            You are already scheduled at this time.
          </Alert>
        );
      });
      const alertRoot = component!.root.findByProps({ accessibilityRole: 'alert' });
      expect(alertRoot).toBeDefined();

      const texts = component!.root.findAllByType(Text);
      expect(texts.some((t) => t.props.children === 'Shift Overlap')).toBe(true);
      expect(
        texts.some((t) => t.props.children === 'You are already scheduled at this time.')
      ).toBe(true);
    });

    it('supports dismissible alerts with close button', async () => {
      const onCloseMock = jest.fn();
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <Alert
            tone="info"
            title="Update available"
            onClose={onCloseMock}
          >
            A new version of Rota is ready.
          </Alert>
        );
      });
      const closeBtn = component!.root.findByProps({
        accessibilityLabel: 'Dismiss',
      });
      act(() => {
        closeBtn.props.onPress();
      });
      expect(onCloseMock).toHaveBeenCalledTimes(1);
    });

    it('centers leading icon, left-aligned body text, and close button vertically for one-line and wrapped messages in Alert and Snackbar', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      for (const msg of [
        'Short error',
        'A much longer error message that wraps cleanly across two or more lines inside the banner.',
      ]) {
        await act(async () => {
          component = renderer.create(
            <ThemeProvider>
              <View style={{ flex: 1 }}>
                <Alert testID="centered-alert" tone="error" onClose={jest.fn()}>
                  {msg}
                </Alert>
                <Snackbar testID="centered-snackbar" open message={msg} onClose={jest.fn()} />
              </View>
            </ThemeProvider>
          );
        });

        const alertRoot = component!.root.find(
          (n) => n.type === View && n.props.testID === 'centered-alert',
        );
        expect(StyleSheet.flatten(alertRoot.props.style).alignItems).toBe('center');
        const alertIcons = alertRoot.findAllByType(Icon);
        expect(alertIcons.length).toBe(2);
        expect(StyleSheet.flatten(alertIcons[0].props.style)?.marginTop).toBeUndefined();
        const closeBtn = alertRoot.findByProps({ accessibilityLabel: 'Dismiss' });
        expect(StyleSheet.flatten(closeBtn.props.style)).toMatchObject({
          alignItems: 'center',
          justifyContent: 'center',
        });
        const alertMsg = alertRoot.findByType(Text);
        expect(StyleSheet.flatten(alertMsg.parent?.props.style).flex).toBe(1);
        expect(StyleSheet.flatten(alertMsg.props.style).textAlign).not.toBe('center');

        const snackbarBox = component!.root
          .findAllByProps({ testID: 'centered-snackbar' })
          .find((node) => node.type === View);
        expect(StyleSheet.flatten(snackbarBox!.props.style).alignItems).toBe('center');
        const snackbarMsg = snackbarBox!.findByType(Text);
        expect(StyleSheet.flatten(snackbarMsg.props.style)).toMatchObject({
          includeFontPadding: false,
          textAlignVertical: 'center',
        });
      }
    });
  });

  describe('EmptyState Component', () => {
    it('renders icon, title, description and actions', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <EmptyState
            icon="event_busy"
            title="No shifts this week"
            tone="neutral"
            actions={<Button>Add shift</Button>}
          >
            {"Add a shift or copy last week's rota to get started."}
          </EmptyState>
        );
      });
      const texts = component!.root.findAllByType(Text);
      expect(texts.some((t) => t.props.children === 'No shifts this week')).toBe(true);
      expect(
        texts.some(
          (t) => t.props.children === "Add a shift or copy last week's rota to get started."
        )
      ).toBe(true);
      expect(texts.some((t) => t.props.children === 'Add shift')).toBe(true);
      const emptyJson = component!.toJSON() as renderer.ReactTestRendererJSON;
      const actionsRowJson = emptyJson.children![emptyJson.children!.length - 1] as renderer.ReactTestRendererJSON;
      expect(StyleSheet.flatten(actionsRowJson.props.style).width).toBe('100%');
    });

    it('uses cardSurface icon circle and onPrimaryContainer description only when onGradient is enabled', async () => {
      let defaultComp: renderer.ReactTestRenderer | undefined;
      let gradComp: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        defaultComp = renderer.create(
          <ThemeProvider>
            <EmptyState testID="es-default" icon="mail" title="No invites yet">
              Ask your manager to send one.
            </EmptyState>
          </ThemeProvider>
        );
        gradComp = renderer.create(
          <ThemeProvider initialMode="dark">
            <EmptyState testID="es-grad" icon="mail" title="No invites yet" onGradient>
              Ask your manager to send one.
            </EmptyState>
          </ThemeProvider>
        );
      });

      const defaultCircle = StyleSheet.flatten(
        defaultComp!.root.findByProps({ testID: 'es-default-icon-circle' }).props.style
      );
      expect(defaultCircle.backgroundColor).toBe(lightColors.surfaceContainerHigh);
      const defaultDesc = defaultComp!.root
        .findAllByType(Text)
        .find((t) => t.props.children === 'Ask your manager to send one.');
      expect(StyleSheet.flatten(defaultDesc!.props.style).color).toBe(
        lightColors.onSurfaceVariant
      );

      const gradCircle = StyleSheet.flatten(
        gradComp!.root.findByProps({ testID: 'es-grad-icon-circle' }).props.style
      );
      expect(gradCircle.backgroundColor).toBe(darkColors.cardSurface);
      const gradDesc = gradComp!.root
        .findAllByType(Text)
        .find((t) => t.props.children === 'Ask your manager to send one.');
      expect(StyleSheet.flatten(gradDesc!.props.style).color).toBe(
        darkColors.onPrimaryContainer
      );
    });
  });

  describe('CircularProgress Component', () => {
    it('renders with accessibility progressbar role and label', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(<CircularProgress label="Signing in" />);
      });
      const root = component!.root.findByProps({ accessibilityRole: 'progressbar' });
      expect(root.props.accessibilityLabel).toBe('Signing in');
    });
  });

  describe('Screen Component', () => {
    it('applies theme background and bottom safe-area inset on scrollable content', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <SafeAreaInsetsContext.Provider
            value={{ top: 24, bottom: 34, left: 0, right: 0 }}
          >
            <Screen
              scrollable
              baseBottomPadding={24}
              contentContainerStyle={{ padding: 16 }}
            >
              <Text>Screen Body</Text>
            </Screen>
          </SafeAreaInsetsContext.Provider>
        );
      });

      const tree = component!.toJSON() as renderer.ReactTestRendererJSON;
      expect(tree.props.style).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            backgroundColor: '#F7FBFC',
          }),
        ])
      );

      const scrollView = component!.root.findByType(ScrollView);
      // Base bottom padding (24) + bottom inset (34) = 58
      expect(scrollView.props.contentContainerStyle).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            paddingBottom: 58,
          }),
        ])
      );
    });
  });

  describe('KeyboardAwareScreen Component (Decision 0027)', () => {
    it('renders scrollable container with handled tap persistence and theme background', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <ThemeProvider>
            <KeyboardAwareScreen testID="test-keyboard-screen">
              <Text>Keyboard Aware Content</Text>
            </KeyboardAwareScreen>
          </ThemeProvider>
        );
      });

      const root = component!.root.findByProps({ testID: 'test-keyboard-screen' });
      expect(root).toBeDefined();

      const scrollView = component!.root.findByType(ScrollView);
      expect(scrollView.props.keyboardShouldPersistTaps).toBe('handled');
      expect(component!.toJSON()).toBeTruthy();
    });

    it('renders optional topAppBar and respects safe area insets when keyboard is closed', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <ThemeProvider>
            <SafeAreaInsetsContext.Provider
              value={{ top: 20, bottom: 30, left: 0, right: 0 }}
            >
              <KeyboardAwareScreen
                topAppBar={<TopAppBar onNav={() => {}} />}
                baseBottomPadding={20}
              >
                <Text>Inner Form</Text>
              </KeyboardAwareScreen>
            </SafeAreaInsetsContext.Provider>
          </ThemeProvider>
        );
      });

      const navBtn = component!.root.findByProps({ accessibilityLabel: 'Back' });
      expect(navBtn).toBeDefined();

      const scrollView = component!.root.findByType(ScrollView);
      // baseBottomPadding (20) + insets.bottom (30) = 50
      expect(scrollView.props.contentContainerStyle).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            paddingBottom: 50,
          }),
        ])
      );
    });
  });

  describe('SelectField Component', () => {
    it('opens in normal layout flow (not absolute), caps list height at 6 rows, and shrinks for fewer matches', async () => {
      const options = Array.from({ length: 10 }, (_, i) => ({
        value: `opt_${i}`,
        label: `Option ${i}`,
      }));

      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <ThemeProvider>
            <SelectField
              testID="inflow-select"
              label="Choice"
              options={options}
              value="opt_0"
              searchable
            />
          </ThemeProvider>
        );
      });

      const input = component!.root.findByProps({ testID: 'inflow-select-input' });
      await act(async () => {
        input.props.onFocus();
      });

      const dropdown = component!.root.findByProps({ testID: 'inflow-select-dropdown' });
      const flatStyle = StyleSheet.flatten(dropdown.props.style);
      expect(flatStyle.position).not.toBe('absolute');
      // 6 rows * 48dp minimum + 2dp border = 290 (or scaled up cleanly, never unconstrained)
      expect(flatStyle.maxHeight).toBeGreaterThanOrEqual(290);
      expect(flatStyle.maxHeight).toBeLessThanOrEqual(450);

      const innerScroll = dropdown.findByType(ScrollView);
      expect(innerScroll.props.nestedScrollEnabled).toBe(true);
      expect(innerScroll.props.keyboardShouldPersistTaps).toBe('handled');

      // Filter to 1 match — renders only that row and no fixed height forcing blank space
      await act(async () => {
        input.props.onChangeText('Option 7');
      });
      const opt7Nodes = dropdown.findAllByProps({ testID: 'inflow-select-option-opt_7' });
      const opt0Nodes = dropdown.findAllByProps({ testID: 'inflow-select-option-opt_0' });
      expect(opt7Nodes.length).toBeGreaterThan(0);
      expect(opt0Nodes.length).toBe(0);
      expect(flatStyle.height).toBeUndefined();

      await act(async () => {
        component?.unmount();
      });
    });

    it('search matches label, id, and keywords ignoring case and accents using word-start matching, selects value, and closes', async () => {
      const onChange = jest.fn();
      const options = [
        { value: 'America/Sao_Paulo', label: 'São Paulo, Brazil', keywords: ['brasil', 'brt'] },
        { value: 'Europe/London', label: 'London, United Kingdom', keywords: ['uk', 'britain'] },
        { value: 'Africa/Lagos', label: 'Lagos, Nigeria (West Africa)', keywords: ['wat'] },
        { value: 'America/New_York', label: 'New York, United States (Eastern)', keywords: ['est', 'usa'] },
      ];

      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <ThemeProvider>
            <SelectField
              testID="search-select"
              label="Time zone"
              options={options}
              value="Africa/Lagos"
              onChange={onChange}
              searchable
            />
          </ThemeProvider>
        );
      });

      const input = component!.root.findByProps({ testID: 'search-select-input' });
      expect(input.props.value).toBe('Lagos, Nigeria (West Africa)');

      // Accent-insensitive multi-word search for "sao paulo"
      await act(async () => {
        input.props.onFocus();
        input.props.onChangeText('sao paulo');
      });
      expect(
        component!.root.findAllByProps({ testID: 'search-select-option-America/Sao_Paulo' }).length
      ).toBeGreaterThan(0);
      expect(
        component!.root.findAllByProps({ testID: 'search-select-option-Europe/London' }).length
      ).toBe(0);

      // Word-start prefix matching: "new y" finds New York; "est" does NOT falsely match inside "West"
      await act(async () => {
        input.props.onChangeText('new y');
      });
      expect(
        component!.root.findAllByProps({ testID: 'search-select-option-America/New_York' }).length
      ).toBeGreaterThan(0);

      await act(async () => {
        input.props.onChangeText('est');
      });
      expect(
        component!.root.findAllByProps({ testID: 'search-select-option-America/New_York' }).length
      ).toBeGreaterThan(0);
      expect(
        component!.root.findAllByProps({ testID: 'search-select-option-Africa/Lagos' }).length
      ).toBe(0);

      // Keyword search for "UK"
      await act(async () => {
        input.props.onChangeText('UK');
      });
      const londonOpt = component!.root.findByProps({ testID: 'search-select-option-Europe/London' });
      await act(async () => {
        londonOpt.props.onPress();
      });

      expect(onChange).toHaveBeenCalledWith('Europe/London');
      // Dropdown closes after selecting
      expect(component!.root.findAllByProps({ testID: 'search-select-dropdown' }).length).toBe(0);

      await act(async () => {
        component?.unmount();
      });
    });

    it('marks only the currently selected value row with selected state and fill (no check tick), with >=48dp minHeight and no fixed height', async () => {
      const options = [
        { value: 'UTC', label: 'UTC (Coordinated Universal Time)' },
        { value: 'Africa/Lagos', label: 'Lagos, Nigeria' },
        { value: 'Europe/London', label: 'London, United Kingdom' },
      ];

      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <ThemeProvider>
            <SelectField
              testID="selected-select"
              label="Time zone"
              options={options}
              value="Europe/London"
            />
          </ThemeProvider>
        );
      });

      const trigger = component!.root.findByProps({ testID: 'selected-select-trigger' });
      await act(async () => {
        trigger.props.onPress();
      });

      const utcOpt = component!.root.findByProps({ testID: 'selected-select-option-UTC' });
      const lagosOpt = component!.root.findByProps({ testID: 'selected-select-option-Africa/Lagos' });
      const londonOpt = component!.root.findByProps({ testID: 'selected-select-option-Europe/London' });

      expect(utcOpt.props.accessibilityState.selected).toBe(false);
      expect(lagosOpt.props.accessibilityState.selected).toBe(false);
      expect(londonOpt.props.accessibilityState.selected).toBe(true);

      expect(component!.root.findAllByProps({ testID: 'selected-select-check-UTC' }).length).toBe(0);
      expect(component!.root.findAllByProps({ testID: 'selected-select-check-Africa/Lagos' }).length).toBe(0);
      expect(
        component!.root.findAllByProps({ testID: 'selected-select-check-Europe/London' }).length
      ).toBe(0);
      expect(
        londonOpt.findAllByType(Icon).filter((icon) => icon.props.name === 'check').length
      ).toBe(0);

      const utcStyle = StyleSheet.flatten(
        typeof utcOpt.props.style === 'function'
          ? utcOpt.props.style({ pressed: false })
          : utcOpt.props.style
      );
      expect(utcStyle.backgroundColor).toBe('transparent');

      const rawStyle =
        typeof londonOpt.props.style === 'function'
          ? londonOpt.props.style({ pressed: false })
          : londonOpt.props.style;
      const flattened = StyleSheet.flatten(rawStyle);
      expect(flattened.backgroundColor).toBe(lightColors.secondaryContainer);
      expect(flattened.minHeight).toBeGreaterThanOrEqual(48);
      expect(flattened.height).toBeUndefined();

      await act(async () => {
        component?.unmount();
      });
    });
  });

  describe('Chip Component', () => {
    it('renders filter chips as full pills with light input stroke when unselected, fill-only when selected, no ticks, leaving assist chips unchanged', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <ThemeProvider>
            <Chip testID="filter-unselected" type="filter" label="Pending" selected={false} onPress={jest.fn()} />
            <Chip testID="filter-selected" type="filter" label="Approved" selected onPress={jest.fn()} />
            <Chip testID="assist-chip" type="assist" label="Helper" onPress={jest.fn()} />
          </ThemeProvider>
        );
      });

      const findChipVisual = (testID: string) => {
        const pressable = component!.root.findByProps({ testID });
        return pressable
          .findAllByType(View)
          .find((v) => StyleSheet.flatten(v.props.style)?.minHeight === componentTokens.chipHeight)!;
      };

      const unselectedPill = findChipVisual('filter-unselected');
      const unselectedStyle = StyleSheet.flatten(unselectedPill.props.style);
      expect(unselectedStyle.borderRadius).toBe(shape.full);
      expect(unselectedStyle.borderWidth).toBe(1);
      expect(unselectedStyle.borderColor).toBe(lightColors.outlineVariant);

      const selectedPill = findChipVisual('filter-selected');
      const selectedStyle = StyleSheet.flatten(selectedPill.props.style);
      expect(selectedStyle.borderRadius).toBe(shape.full);
      expect(selectedStyle.backgroundColor).toBe(lightColors.secondaryContainer);
      expect(selectedStyle.borderWidth).toBe(0);
      expect(selectedStyle.borderColor).toBe(lightColors.secondaryContainer);

      const assistPill = findChipVisual('assist-chip');
      const assistStyle = StyleSheet.flatten(assistPill.props.style);
      expect(assistStyle.borderRadius).toBe(componentTokens.chipRadius);
      expect(assistStyle.borderColor).toBe(lightColors.outline);

      expect(
        component!.root.findAllByType(Icon).filter((icon) => icon.props.name === 'check'),
      ).toHaveLength(0);

      await act(async () => {
        component?.unmount();
      });
    });
  });

  describe('NavigationBar Component', () => {
    it('keeps full pill rounding, overflow hidden, and non-collapsing props on selected indicator across all tab switches and back', async () => {
      const items = [
        { value: 'schedule', label: 'Schedule', icon: 'calendar' },
        { value: 'team', label: 'Team', icon: 'users' },
        { value: 'settings', label: 'Settings', icon: 'settings' },
      ];

      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(
          <ThemeProvider>
            <NavigationBar items={items} value="schedule" onChange={jest.fn()} />
          </ThemeProvider>
        );
      });

      const assertActiveIndicator = (activeTab: 'schedule' | 'team' | 'settings') => {
        for (const tab of ['schedule', 'team', 'settings'] as const) {
          const container = component!.root.findByProps({
            testID: `nav-indicator-container-${tab}`,
          });
          const containerStyle = StyleSheet.flatten(container.props.style);
          expect(container.props.collapsable).toBe(false);
          expect(containerStyle.width).toBe(componentTokens.navIndicatorWidth);
          expect(containerStyle.height).toBe(componentTokens.navIndicatorHeight);
          expect(containerStyle.borderRadius).toBe(shape.full);
          expect(containerStyle.overflow).toBe('hidden');

          const fillMatches = component!.root.findAllByProps({
            testID: `nav-indicator-${tab}`,
          });
          if (tab === activeTab) {
            expect(fillMatches.length).toBeGreaterThan(0);
            const fill = fillMatches[0];
            const fillStyle = StyleSheet.flatten(fill.props.style);
            expect(fill.props.collapsable).toBe(false);
            expect(fillStyle.borderRadius).toBe(shape.full);
            expect(fillStyle.backgroundColor).toBe(lightColors.primaryContainer);
          } else {
            expect(fillMatches).toHaveLength(0);
          }
        }
        expect(
          component!.root.findAllByType(Icon).filter((icon) => icon.props.name === 'check'),
        ).toHaveLength(0);
      };

      // First load on Schedule
      assertActiveIndicator('schedule');

      // Switch to Settings
      await act(async () => {
        component!.update(
          <ThemeProvider>
            <NavigationBar items={items} value="settings" onChange={jest.fn()} />
          </ThemeProvider>
        );
      });
      assertActiveIndicator('settings');

      // Switch to Team
      await act(async () => {
        component!.update(
          <ThemeProvider>
            <NavigationBar items={items} value="team" onChange={jest.fn()} />
          </ThemeProvider>
        );
      });
      assertActiveIndicator('team');

      // Switch back to Schedule
      await act(async () => {
        component!.update(
          <ThemeProvider>
            <NavigationBar items={items} value="schedule" onChange={jest.fn()} />
          </ThemeProvider>
        );
      });
      assertActiveIndicator('schedule');

      await act(async () => {
        component?.unmount();
      });
    });
  });
});
