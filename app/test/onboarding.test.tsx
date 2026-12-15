/**
 * ROTA — Splash & Onboarding Unit Tests (Sub-Phase 10b-6)
 *
 * Covers:
 * - BrandMark and Splash rendering, sizing, and 600ms hold time
 * - Auth gate routing table (signedIn -> /home, signedOut + unseen -> /onboarding, signedOut + seen -> /login, storage failure -> /onboarding)
 * - Onboarding copy (exact matches, line breaks normalized, single shared headline style)
 * - Illustrations rendering by testID and accessibility hidden decoration checks
 * - Segmented progress indicator and Skip / Next / Create account / Log in actions
 * - Flag setting in SecureStore on Skip, Create account, and Log in
 * - Android hardware back behavior across pages
 */

import React from 'react';
import { BackHandler, Text, StyleSheet, View } from 'react-native';
import * as ReactNative from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import renderer, { act } from 'react-test-renderer';
import { ThemeProvider, lightTheme } from '../src/theme';
import { useAuthStore } from '../src/lib/authStore';
import {
  ROTA_ONBOARDING_SEEN_KEY,
  hasSeenOnboarding,
  setOnboardingSeen,
  clearOnboardingSeen,
} from '../src/lib/onboardingStore';
import { BrandMark } from '../src/components/brand/BrandMark';
import { Splash } from '../src/components/brand/Splash';
import { AvatarSlot } from '../src/components/onboarding/AvatarSlot';
import OnboardingScreen, { ONBOARDING_PAGES } from '../src/app/onboarding';
import IndexScreen from '../src/app/index';
import * as SecureStore from 'expo-secure-store';

// In-memory mock storage
const mockSecureStorage = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockSecureStorage.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, val: string) => {
    mockSecureStorage.set(key, String(val));
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockSecureStorage.delete(key);
  }),
}));

// Mock expo-router
const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
};

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  usePathname: () => '/',
  useLocalSearchParams: () => ({}),
}));

function TestWrapper({ children }: { children: React.ReactNode }) {
  return (
    <SafeAreaInsetsContext.Provider value={{ top: 0, bottom: 0, left: 0, right: 0 }}>
      <ThemeProvider>
        {children}
      </ThemeProvider>
    </SafeAreaInsetsContext.Provider>
  );
}

describe('Phase 10b-6: Splash and Onboarding', () => {
  let activeComponent: renderer.ReactTestRenderer | undefined;
  let backHandlerCallbacks: ((event?: any) => boolean | null | undefined)[] = [];

  beforeEach(() => {
    jest.clearAllMocks();
    mockSecureStorage.clear();
    backHandlerCallbacks = [];
    ReactNative.Dimensions.set({
      window: { width: 360, height: 800, scale: 1, fontScale: 1 },
      screen: { width: 360, height: 800, scale: 1, fontScale: 1 },
    });
    jest.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({
      width: 360,
      height: 800,
      scale: 1,
      fontScale: 1,
    });
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((event, handler) => {
      if (event === 'hardwareBackPress') {
        backHandlerCallbacks.push(handler);
      }
      return {
        remove: () => {
          backHandlerCallbacks = backHandlerCallbacks.filter((h) => h !== handler);
        },
      } as any;
    });
  });

  afterEach(() => {
    if (activeComponent) {
      try {
        act(() => {
          activeComponent!.unmount();
        });
      } catch {
        // Ignore unmount error
      }
      activeComponent = undefined;
    }
    jest.useRealTimers();
  });

  describe('1. BrandMark & Splash', () => {
    it('renders BrandMark with rounded square, primary color, and white "R"', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <TestWrapper>
            <BrandMark size={72} testID="test-brand-mark" />
          </TestWrapper>
        );
      });

      const markInstance = activeComponent!.root.findByProps({ testID: 'test-brand-mark' });
      const markView = markInstance.findByType(View);
      const flatStyle = StyleSheet.flatten(markView.props.style);
      expect(flatStyle.width).toBe(72);
      expect(flatStyle.height).toBe(72);
      expect(flatStyle.borderRadius).toBe(16);
      expect(flatStyle.backgroundColor).toBe(lightTheme.colors.primary);

      const text = markInstance.findByType(Text);
      expect(text.props.children).toBe('R');
      const textStyle = StyleSheet.flatten(text.props.style);
      expect(textStyle.color).toBe('#FFFFFF');
      expect(textStyle.fontWeight).toBe('700');
    });

    it('renders Splash component centering BrandMark on GradientBackground', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <TestWrapper>
            <Splash testID="test-splash" />
          </TestWrapper>
        );
      });

      const splashInstance = activeComponent!.root.findByProps({ testID: 'test-splash' });
      const splashView = splashInstance.findByType(View);
      const flatStyle = StyleSheet.flatten(splashView.props.style);
      expect(flatStyle.backgroundColor).toBe(lightTheme.colors.entryWashEnd);
      expect(activeComponent!.root.findByProps({ testID: 'gradient-background-svg' })).toBeDefined();

      const brand = activeComponent!.root.findByProps({ testID: 'splash-brand-mark' });
      expect(brand).toBeDefined();
    });

    it('shows server wake notice when isWaking is true after delay', async () => {
      jest.useFakeTimers();

      await act(async () => {
        activeComponent = renderer.create(
          <TestWrapper>
            <Splash isWaking={true} />
          </TestWrapper>
        );
      });

      // Initially before 5000ms delay, no wake notice
      expect(activeComponent!.root.findAllByProps({ title: 'Waking the server up' }).length).toBe(0);

      // Fast-forward past 5000ms
      act(() => {
        jest.advanceTimersByTime(5000);
      });

      expect(activeComponent!.root.findAllByProps({ title: 'Waking the server up' }).length).toBe(1);
    });
  });

  describe('2. Auth Gate Routing Table (IndexScreen)', () => {
    it('holds splash for at least 600ms before routing', async () => {
      jest.useFakeTimers();
      await act(async () => {
        useAuthStore.setState({ status: 'signedIn', user: { id: 'u1', email: 'user@example.com' } });
      });

      await act(async () => {
        activeComponent = renderer.create(
          <TestWrapper>
            <IndexScreen />
          </TestWrapper>
        );
      });

      // At 500ms, router.replace has not been called yet
      act(() => {
        jest.advanceTimersByTime(500);
      });
      expect(mockRouter.replace).not.toHaveBeenCalled();

      // At 600ms, router.replace is called
      act(() => {
        jest.advanceTimersByTime(100);
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
      expect(activeComponent!.root.findByProps({ testID: 'auth-gate-splash' })).toBeDefined();
    });

    it('routes signedIn user to /home', async () => {
      jest.useFakeTimers();
      await act(async () => {
        useAuthStore.setState({ status: 'signedIn', user: { id: 'u1', email: 'user@example.com' } });
      });

      await act(async () => {
        activeComponent = renderer.create(
          <TestWrapper>
            <IndexScreen />
          </TestWrapper>
        );
      });

      act(() => {
        jest.advanceTimersByTime(600);
      });

      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
    });

    it('routes signedOut user with unseen onboarding to /onboarding', async () => {
      jest.useFakeTimers();
      await act(async () => {
        useAuthStore.setState({ status: 'signedOut', user: null, accessToken: null });
        mockSecureStorage.delete(ROTA_ONBOARDING_SEEN_KEY);
      });

      await act(async () => {
        activeComponent = renderer.create(
          <TestWrapper>
            <IndexScreen />
          </TestWrapper>
        );
      });

      act(() => {
        jest.advanceTimersByTime(600);
      });

      expect(mockRouter.replace).toHaveBeenCalledWith('/onboarding');
    });

    it('routes signedOut user with seen onboarding to /login', async () => {
      jest.useFakeTimers();
      await act(async () => {
        useAuthStore.setState({ status: 'signedOut', user: null, accessToken: null });
        mockSecureStorage.set(ROTA_ONBOARDING_SEEN_KEY, 'true');
      });

      await act(async () => {
        activeComponent = renderer.create(
          <TestWrapper>
            <IndexScreen />
          </TestWrapper>
        );
      });

      act(() => {
        jest.advanceTimersByTime(600);
      });

      expect(mockRouter.replace).toHaveBeenCalledWith('/login');
    });

    it('routes to /onboarding if SecureStore read throws error (fails safe)', async () => {
      jest.useFakeTimers();
      await act(async () => {
        useAuthStore.setState({ status: 'signedOut', user: null, accessToken: null });
      });

      (SecureStore.getItemAsync as jest.Mock).mockRejectedValueOnce(
        new Error('Hardware Keystore error')
      );

      await act(async () => {
        activeComponent = renderer.create(
          <TestWrapper>
            <IndexScreen />
          </TestWrapper>
        );
      });

      act(() => {
        jest.advanceTimersByTime(600);
      });

      expect(mockRouter.replace).toHaveBeenCalledWith('/onboarding');
    });
  });

  describe('3. Onboarding Screen Copy & Structure', () => {
    it('matches exact copy with line breaks normalized and has exactly one deliberate line break in titles', () => {
      const expectedNormalized = [
        {
          title: 'Build the week in minutes.',
          body: 'Create shifts, assign your team and publish the schedule in one place.',
        },
        {
          title: 'Everyone knows their shift.',
          body: 'Staff get a notification the moment a shift is added or changed.',
        },
        {
          title: 'Swap shifts without chaos.',
          body: 'Request a swap with a colleague. Your manager approves it and the schedule updates.',
        },
      ];

      ONBOARDING_PAGES.forEach((page, idx) => {
        // Title has exactly one line break
        const lines = page.title.split('\n');
        expect(lines.length).toBe(2);

        // Normalized copy matches exactly
        const normalizedTitle = page.title.replace(/\n/g, ' ');
        expect(normalizedTitle).toBe(expectedNormalized[idx].title);
        expect(page.body).toBe(expectedNormalized[idx].body);
      });
    });

    it('renders all 3 pages with single shared headline style and illustrations', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <TestWrapper>
            <OnboardingScreen />
          </TestWrapper>
        );
      });

      // Verify Page 1
      const page1 = activeComponent!.root.findByProps({ testID: 'onboarding-page-1' });
      expect(page1).toBeDefined();
      const title1 = activeComponent!.root.findByProps({ testID: 'onboarding-title-1' });
      const flatTitle1 = StyleSheet.flatten(title1.props.style);
      expect(flatTitle1.fontSize).toBe(lightTheme.typography.onboardingTitle.fontSize);
      expect(flatTitle1.lineHeight).toBe(lightTheme.typography.onboardingTitle.lineHeight);
      expect(flatTitle1.fontWeight).toBe('700');
      expect(activeComponent!.root.findByProps({ testID: 'onboarding-illustration-schedule' })).toBeDefined();

      // Verify Page 2
      const page2 = activeComponent!.root.findByProps({ testID: 'onboarding-page-2' });
      expect(page2).toBeDefined();
      const title2 = activeComponent!.root.findByProps({ testID: 'onboarding-title-2' });
      const flatTitle2 = StyleSheet.flatten(title2.props.style);
      expect(flatTitle2.fontSize).toBe(lightTheme.typography.onboardingTitle.fontSize);
      expect(activeComponent!.root.findByProps({ testID: 'onboarding-illustration-notify' })).toBeDefined();

      // Verify Page 3
      const page3 = activeComponent!.root.findByProps({ testID: 'onboarding-page-3' });
      expect(page3).toBeDefined();
      const title3 = activeComponent!.root.findByProps({ testID: 'onboarding-title-3' });
      const flatTitle3 = StyleSheet.flatten(title3.props.style);
      expect(flatTitle3.fontSize).toBe(lightTheme.typography.onboardingTitle.fontSize);
      expect(flatTitle3.fontSize).toBe(34);
      expect(activeComponent!.root.findByProps({ testID: 'onboarding-illustration-swap' })).toBeDefined();
    });

    it('hides decorative illustration elements from the accessibility tree', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <TestWrapper>
            <OnboardingScreen />
          </TestWrapper>
        );
      });

      // Verify that decorative mocks are hidden from screen readers
      const decorativeViews = activeComponent!.root.findAll(
        (node) => node.props.accessibilityElementsHidden === true
      );
      expect(decorativeViews.length).toBeGreaterThan(0);

      // Verify illustration containers have image role and accessible label
      const schedule = activeComponent!.root.findByProps({ testID: 'onboarding-illustration-schedule' });
      expect(schedule.props.accessible).toBe(true);
      expect(schedule.props.accessibilityRole).toBe('image');
      expect(schedule.props.accessibilityLabel).toBeDefined();
    });
  });

  describe('4. Navigation Actions & Buttons', () => {
    it('shows Skip and Next on pages 1 and 2, but not on page 3', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <TestWrapper>
            <OnboardingScreen />
          </TestWrapper>
        );
      });

      expect(activeComponent!.root.findByProps({ testID: 'onboarding-skip-button-1' })).toBeDefined();
      expect(activeComponent!.root.findByProps({ testID: 'onboarding-skip-button-2' })).toBeDefined();
      expect(activeComponent!.root.findAllByProps({ testID: 'onboarding-skip-button-3' }).length).toBe(0);

      expect(activeComponent!.root.findByProps({ testID: 'onboarding-next-button-1' })).toBeDefined();
      expect(activeComponent!.root.findByProps({ testID: 'onboarding-next-button-2' })).toBeDefined();
      expect(activeComponent!.root.findAllByProps({ testID: 'onboarding-next-button-3' }).length).toBe(0);

      expect(activeComponent!.root.findByProps({ testID: 'onboarding-create-account-button' })).toBeDefined();
      expect(activeComponent!.root.findByProps({ testID: 'onboarding-login-button' })).toBeDefined();
    });

    it('Skip button marks onboarding seen and routes to /login', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <TestWrapper>
            <OnboardingScreen />
          </TestWrapper>
        );
      });

      const skipBtn = activeComponent!.root.findByProps({ testID: 'onboarding-skip-button-1' });
      await act(async () => {
        skipBtn.props.onPress();
      });

      expect(mockSecureStorage.get(ROTA_ONBOARDING_SEEN_KEY)).toBe('true');
      expect(mockRouter.replace).toHaveBeenCalledWith('/login');
    });

    it('Create account button on page 3 marks onboarding seen and routes to /signup', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <TestWrapper>
            <OnboardingScreen />
          </TestWrapper>
        );
      });

      const createBtn = activeComponent!.root.findByProps({ testID: 'onboarding-create-account-button' });
      await act(async () => {
        createBtn.props.onPress();
      });

      expect(mockSecureStorage.get(ROTA_ONBOARDING_SEEN_KEY)).toBe('true');
      expect(mockRouter.replace).toHaveBeenCalledWith('/signup');
    });

    it('Login button on page 3 marks onboarding seen and routes to /login', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <TestWrapper>
            <OnboardingScreen />
          </TestWrapper>
        );
      });

      const loginBtn = activeComponent!.root.findByProps({ testID: 'onboarding-login-button' });
      await act(async () => {
        loginBtn.props.onPress();
      });

      expect(mockSecureStorage.get(ROTA_ONBOARDING_SEEN_KEY)).toBe('true');
      expect(mockRouter.replace).toHaveBeenCalledWith('/login');
    });

    it('Next button scrolls horizontally to the next page', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <TestWrapper>
            <OnboardingScreen />
          </TestWrapper>
        );
      });

      const scrollView = activeComponent!.root.findByProps({ testID: 'onboarding-scroll-view' });
      const scrollSpy = jest.fn();
      scrollView.instance.scrollTo = scrollSpy;

      const nextBtn = activeComponent!.root.findByProps({ testID: 'onboarding-next-button-1' });
      act(() => {
        nextBtn.props.onPress();
      });

      expect(scrollSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          animated: true,
        })
      );
    });
  });

  describe('5. Android Hardware Back Button', () => {
    it('returns false on page 1 to leave app', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <TestWrapper>
            <OnboardingScreen />
          </TestWrapper>
        );
      });

      expect(backHandlerCallbacks.length).toBeGreaterThan(0);
      const latestCallback = backHandlerCallbacks[backHandlerCallbacks.length - 1];
      expect(latestCallback()).toBe(false);
    });

    it('returns true on page 2 or 3 and scrolls to previous page', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <TestWrapper>
            <OnboardingScreen />
          </TestWrapper>
        );
      });

      const scrollView = activeComponent!.root.findByProps({ testID: 'onboarding-scroll-view' });
      const scrollSpy = jest.fn();
      scrollView.instance.scrollTo = scrollSpy;

      // Simulate scrolling to page 2 (index 1)
      await act(async () => {
        scrollView.props.onMomentumScrollEnd({
          nativeEvent: {
            contentOffset: { x: 360 },
          },
        });
      });

      expect(backHandlerCallbacks.length).toBeGreaterThan(0);
      const latestCallback = backHandlerCallbacks[backHandlerCallbacks.length - 1];
      expect(latestCallback()).toBe(true);
      expect(scrollSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          x: 0,
          animated: true,
        })
      );
    });
  });

  describe('6. Onboarding Storage Helper', () => {
    it('stores, checks, and clears the seen flag correctly', async () => {
      expect(await hasSeenOnboarding()).toBe(false);

      await setOnboardingSeen();
      expect(await hasSeenOnboarding()).toBe(true);

      await clearOnboardingSeen();
      expect(await hasSeenOnboarding()).toBe(false);
    });
  });

  describe('7. AvatarSlot Component', () => {
    it('shows vector placeholder when source is null', () => {
      let tree: renderer.ReactTestRenderer | undefined;
      act(() => {
        tree = renderer.create(
          <TestWrapper>
            <AvatarSlot slotId="avatar-1" size={40} />
          </TestWrapper>
        );
      });

      const placeholder = tree!.root.findByProps({
        testID: 'avatar-placeholder-avatar-1',
      });
      expect(placeholder).toBeDefined();
      expect(
        tree!.root.findAllByProps({ testID: 'avatar-image-avatar-1' }).length
      ).toBe(0);
    });

    it('shows Image component when source is set', () => {
      let tree: renderer.ReactTestRenderer | undefined;
      const fakeSource = { uri: 'https://example.com/avatar.jpg' };
      act(() => {
        tree = renderer.create(
          <TestWrapper>
            <AvatarSlot slotId="avatar-2" size={40} source={fakeSource} />
          </TestWrapper>
        );
      });

      const image = tree!.root.findByProps({
        testID: 'avatar-image-avatar-2',
      });
      expect(image).toBeDefined();
      expect(image.props.source).toEqual(fakeSource);
      expect(
        tree!.root.findAllByProps({ testID: 'avatar-placeholder-avatar-2' })
          .length
      ).toBe(0);
    });
  });
});
