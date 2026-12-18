/**
 * ROTA — Auth Screens & Auth Gate Unit Tests (Sub-Phase 10b-1)
 * Covers:
 * - Auth gate in index & layout
 * - /login (Password mode, in-place magic link mode, 401, 403, 429, 503, success)
 * - /signup (Option A password checklist, neutral response routing to /check-email)
 * - /check-email (Dynamic copy by context, Linking mailto, resend calls magic-link, 429 cooldown)
 * - /verify-email-needed (Option A layout, prefilled email, magic link dispatch)
 * - /home (Signed-in placeholder, user display, logout, logout-all)
 */

import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import renderer, { act } from 'react-test-renderer';
import * as Linking from 'expo-linking';
import { useAuthStore } from '../src/lib/authStore';
import { usePendingEmailStore, setPendingEmail, clearPendingEmail, getPendingEmail } from '../src/lib/pendingEmailStore';
import { clearMagicAttempt } from '../src/lib/magicAttemptStore';
import { clearResetAttempt } from '../src/lib/resetAttemptStore';
import { ThemeProvider } from '../src/theme';

import IndexScreen from '../src/app/index';
import LoginScreen from '../src/app/login';
import SignUpScreen from '../src/app/signup';
import CheckEmailScreen from '../src/app/check-email';
import VerifyEmailNeededScreen from '../src/app/verify-email-needed';
import SettingsScreen from '../src/app/home/settings';
import MagicScreen from '../src/app/magic';
import ResetScreen from '../src/app/reset';
import NotFoundScreen from '../src/app/+not-found';
import RootLayout from '../src/app/_layout';
import * as queryClientModule from '../src/lib/queryClient';
import { EmptyState, TopAppBar, TOP_APP_BAR_HEIGHT } from '../src/components';
import { InvalidLink } from '../src/components/auth/InvalidLink';

// In-memory mock storage
const mockSecureStorage = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockSecureStorage.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, val: string) => {
    mockSecureStorage.set(key, val);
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
  canGoBack: jest.fn(() => true),
  setParams: jest.fn((newParams: any) => {
    Object.assign(mockSearchParams, newParams);
  }),
};
let mockSearchParams: Record<string, any> = {};
let mockPathname = '/';

jest.mock('expo-router', () => {
  function MockStack({ children }: any) {
    return children;
  }
  function MockScreen() {
    return null;
  }
  MockStack.Screen = MockScreen;

  function MockLink({ children }: any) {
    return children;
  }

  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => mockSearchParams,
    usePathname: () => mockPathname,
    Link: MockLink,
    Stack: MockStack,
    Redirect: function MockRedirect({ href }: { href: string }) {
      mockRouter.replace(href);
      return null;
    },
  };
});

// Mock expo-font
jest.mock('expo-font', () => ({
  useFonts: () => [true, null],
}));

// Mock expo-splash-screen
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn().mockResolvedValue(true),
  hideAsync: jest.fn().mockResolvedValue(true),
}));

// Mock expo-notifications
jest.mock('expo-notifications', () => ({
  getLastNotificationResponseAsync: jest.fn().mockResolvedValue(null),
}));

// Mock expo-linking
jest.mock('expo-linking', () => ({
  openURL: jest.fn().mockResolvedValue(true),
}));

describe('Sub-Phase 10b-1 & 10b-2 Auth Screens & Auth Gate', () => {
  let mockFetch: jest.Mock;
  let activeComponent: renderer.ReactTestRenderer | undefined;
  const originalQueryDefaults = queryClientModule.queryClient.getDefaultOptions();

  beforeAll(() => {
    process.env.EXPO_PUBLIC_API_URL = 'https://api.rota.test';
    // Logout can detach a query before its observer unmounts. That orphan can
    // schedule a 24-hour GC timer after clear(), keeping Jest alive.
    // This suite clears explicitly, so it does not need timed garbage collection.
    queryClientModule.queryClient.setDefaultOptions({
      ...originalQueryDefaults,
      queries: { ...originalQueryDefaults.queries, gcTime: Infinity },
    });
  });

  beforeEach(async () => {
    if (activeComponent) {
      await act(async () => {
        activeComponent?.unmount();
      });
      activeComponent = undefined;
    }

    jest.clearAllMocks();
    mockSecureStorage.clear();
    mockSearchParams = {};
    mockPathname = '/';
    mockRouter.canGoBack.mockReturnValue(true);

    mockFetch = jest.fn(async (url: string) => {
      if (typeof url === 'string' && url.includes('/api/v1/auth/password-reset/check')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'Content-Type': 'application/json' }),
          json: async () => ({ data: { valid: true } }),
        };
      }
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ data: {} }),
      };
    });
    global.fetch = mockFetch;

    // Reset all stores inside act
    await act(async () => {
      clearPendingEmail();
      clearMagicAttempt();
      clearResetAttempt();
      useAuthStore.setState({
        status: 'signedOut',
        user: null,
        accessToken: null,
      });
    });
  });

  afterAll(() => {
    queryClientModule.queryClient.setDefaultOptions(originalQueryDefaults);
  });

  afterEach(async () => {
    if (activeComponent) {
      await act(async () => {
        activeComponent?.unmount();
      });
      activeComponent = undefined;
    }
    await queryClientModule.queryClient.cancelQueries();
    queryClientModule.queryClient.clear();
    jest.useRealTimers();
  });

  describe('1. Auth Gate (IndexScreen)', () => {
    it('renders splash screen when auth status is loading', async () => {
      await act(async () => {
        useAuthStore.setState({ status: 'loading' });
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <IndexScreen />
          </ThemeProvider>
        );
      });

      expect(mockRouter.replace).not.toHaveBeenCalled();
      const splash = activeComponent!.root.findByProps({ testID: 'auth-gate-splash' });
      expect(splash).toBeDefined();
    });

    it('redirects to /home when auth status is signedIn after splash hold', async () => {
      jest.useFakeTimers();
      await act(async () => {
        useAuthStore.setState({
          status: 'signedIn',
          user: { id: 'u1', email: 'user@example.com' },
        });
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <IndexScreen />
          </ThemeProvider>
        );
      });

      act(() => {
        jest.advanceTimersByTime(600);
      });

      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
      jest.useRealTimers();
    });

    it('redirects to /login when auth status is signedOut and onboarding seen', async () => {
      jest.useFakeTimers();
      mockSecureStorage.set('rota.onboarding.v1.seen', 'true');
      await act(async () => {
        useAuthStore.setState({ status: 'signedOut' });
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <IndexScreen />
          </ThemeProvider>
        );
      });

      act(() => {
        jest.advanceTimersByTime(600);
      });

      expect(mockRouter.replace).toHaveBeenCalledWith('/login');
      jest.useRealTimers();
    });

    it('redirects to /onboarding when auth status is signedOut and onboarding unseen', async () => {
      jest.useFakeTimers();
      mockSecureStorage.delete('rota.onboarding.v1.seen');
      await act(async () => {
        useAuthStore.setState({ status: 'signedOut' });
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <IndexScreen />
          </ThemeProvider>
        );
      });

      act(() => {
        jest.advanceTimersByTime(600);
      });

      expect(mockRouter.replace).toHaveBeenCalledWith('/onboarding');
      jest.useRealTimers();
    });

    it('allows /magic and /reset when signed out and signed in (gate reachability)', async () => {
      // 1. Signed out on /magic
      await act(async () => {
        useAuthStore.setState({ status: 'signedOut', user: null, accessToken: null });
      });
      mockPathname = '/magic';
      mockRouter.replace.mockClear();

      await act(async () => {
        activeComponent = renderer.create(<RootLayout />);
      });
      expect(mockRouter.replace).not.toHaveBeenCalledWith('/login');

      // 2. Signed out on /reset
      mockPathname = '/reset';
      mockRouter.replace.mockClear();
      await act(async () => {
        activeComponent?.update(<RootLayout />);
      });
      expect(mockRouter.replace).not.toHaveBeenCalledWith('/login');

      // 3. Signed in on /magic
      await act(async () => {
        useAuthStore.setState({
          status: 'signedIn',
          user: { id: 'usr_signed_in', email: 'signedin@example.com' },
          accessToken: 'valid-access-token',
        });
      });
      mockPathname = '/magic';
      mockRouter.replace.mockClear();
      await act(async () => {
        activeComponent?.update(<RootLayout />);
      });
      expect(mockRouter.replace).not.toHaveBeenCalledWith('/login');

      // 4. Signed in on /reset
      mockPathname = '/reset';
      mockRouter.replace.mockClear();
      await act(async () => {
        activeComponent?.update(<RootLayout />);
      });
      expect(mockRouter.replace).not.toHaveBeenCalledWith('/login');

      // 5. Contrasting check: signed out on protected route /home redirects to /login
      await act(async () => {
        useAuthStore.setState({ status: 'signedOut', user: null, accessToken: null });
      });
      mockPathname = '/home';
      mockRouter.replace.mockClear();
      await act(async () => {
        activeComponent?.update(<RootLayout />);
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/login');
    });
  });

  const VALID_TEST_PASSWORD = 'ValidPassword123!';

  describe('2. LoginScreen (/login)', () => {
    it('renders login screen with password and never renders TopAppBar, "Rota" title, or magic-link toggle (Decision 0028)', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Log in');
      expect(json).toContain('Welcome back');
      expect(json).toContain('Enter your email and password to access your team');
      // No "Rota" top app bar title
      expect(json).not.toContain('"Rota"');
      // No magic link toggle or copy
      expect(json).not.toContain('Email me a link instead');
      expect(json).not.toContain('Sign in with link');
      expect(json).not.toContain('login-toggle-mode-button');
      // No TopAppBar
      const topAppBars = activeComponent!.root.findAllByType(TopAppBar);
      expect(topAppBars).toHaveLength(0);
    });

    it('aligns heading vertical position using TOP_APP_BAR_HEIGHT and safe-area top inset without TopAppBar', async () => {
      // 1. In default test environment (insets.top = 0)
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      // Confirm no TopAppBar is rendered
      expect(activeComponent!.root.findAllByType(TopAppBar)).toHaveLength(0);

      // Verify ScrollView contentContainerStyle uses TOP_APP_BAR_HEIGHT + 16
      let scrollView = activeComponent!.root.findByType(ScrollView);
      let flattenedStyle = StyleSheet.flatten(scrollView.props.contentContainerStyle);
      expect(flattenedStyle.paddingTop).toBe(TOP_APP_BAR_HEIGHT + 16);

      // 2. With safe-area top inset (e.g. 38dp notch/status bar)
      await act(async () => {
        activeComponent?.unmount();
        activeComponent = renderer.create(
          <ThemeProvider>
            <SafeAreaInsetsContext.Provider
              value={{ top: 38, bottom: 0, left: 0, right: 0 }}
            >
              <LoginScreen />
            </SafeAreaInsetsContext.Provider>
          </ThemeProvider>
        );
      });

      expect(activeComponent!.root.findAllByType(TopAppBar)).toHaveLength(0);
      scrollView = activeComponent!.root.findByType(ScrollView);
      flattenedStyle = StyleSheet.flatten(scrollView.props.contentContainerStyle);
      expect(flattenedStyle.paddingTop).toBe(38 + TOP_APP_BAR_HEIGHT + 16);
    });

    it('handles 401 UNAUTHENTICATED: clears password, retains email, shows generic error', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          error: { code: 'UNAUTHENTICATED', message: 'Email or password is incorrect' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const emailInput = activeComponent!.root.findByProps({ testID: 'login-email-input' });
      const passwordInput = activeComponent!.root.findByProps({ testID: 'login-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'login-submit-button' });

      await act(async () => {
        emailInput.props.onChangeText('alice@example.com');
        passwordInput.props.onChangeText('WrongPassword123');
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      // Assert request sent correctly
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/login'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ email: 'alice@example.com', password: 'WrongPassword123' }),
        })
      );

      // Verify generic error displayed and password field cleared
      const jsonAfter = JSON.stringify(activeComponent!.toJSON());
      expect(jsonAfter).toContain('Email or password is incorrect');
      expect(passwordInput.props.value).toBe('');
      expect(emailInput.props.value).toBe('alice@example.com');
    });

    it('handles 403 EMAIL_NOT_VERIFIED: navigates to /verify-email-needed', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 403,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          error: { code: 'EMAIL_NOT_VERIFIED', message: 'Please verify your email before logging in' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const emailInput = activeComponent!.root.findByProps({ testID: 'login-email-input' });
      const passwordInput = activeComponent!.root.findByProps({ testID: 'login-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'login-submit-button' });

      await act(async () => {
        emailInput.props.onChangeText('unverified@example.com');
        passwordInput.props.onChangeText('ValidPassword123');
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      expect(mockRouter.push).toHaveBeenCalledWith('/verify-email-needed');
      expect(usePendingEmailStore.getState().email).toBe('unverified@example.com');
    });

    it('handles successful password login: stores session and navigates to /home', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          data: {
            accessToken: 'test_access_jwt',
            refreshToken: 'test_refresh_token',
            user: { id: 'usr_123', email: 'owner@example.com' },
          },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const emailInput = activeComponent!.root.findByProps({ testID: 'login-email-input' });
      const passwordInput = activeComponent!.root.findByProps({ testID: 'login-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'login-submit-button' });

      await act(async () => {
        emailInput.props.onChangeText('owner@example.com');
        passwordInput.props.onChangeText('ValidPassword123');
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      expect(useAuthStore.getState().status).toBe('signedIn');
      expect(useAuthStore.getState().user).toEqual({ id: 'usr_123', email: 'owner@example.com' });
      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
    });

    it('navigates to /reset when "Forgot password?" is pressed', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const forgotBtn = activeComponent!.root.findByProps({ testID: 'login-forgot-password-button' });
      await act(async () => {
        forgotBtn.props.onPress();
      });

      expect(mockRouter.push).toHaveBeenCalledWith('/reset');
    });

    it('enforces password max length 128: shows inline error and disables submit when length > 128 (Decision A)', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const emailInput = activeComponent!.root.findByProps({ testID: 'login-email-input' });
      const passwordInput = activeComponent!.root.findByProps({ testID: 'login-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'login-submit-button' });

      await act(async () => {
        emailInput.props.onChangeText('user@example.com');
        passwordInput.props.onChangeText('A1!' + 'a'.repeat(125));
      });

      expect(submitBtn.props.disabled).toBe(false);

      await act(async () => {
        passwordInput.props.onChangeText('A1!' + 'a'.repeat(126));
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Password cannot exceed 128 characters.');
      expect(submitBtn.props.disabled).toBe(true);
    });

    it('renders success notice alert when routed with notice=password_reset', async () => {
      mockSearchParams = { notice: 'password_reset' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Password updated');
      expect(json).toContain('Sign in with your new password.');
    });

    it('handles 429 RATE_LIMITED: enforces cooldown and disables action', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ 'Content-Type': 'application/json', 'Retry-After': '45' }),
        json: async () => ({
          error: { code: 'RATE_LIMITED', message: 'Too many requests' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const emailInput = activeComponent!.root.findByProps({ testID: 'login-email-input' });
      const passwordInput = activeComponent!.root.findByProps({ testID: 'login-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'login-submit-button' });

      await act(async () => {
        emailInput.props.onChangeText('rate@example.com');
        passwordInput.props.onChangeText('Password123');
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('45 seconds');
      expect(json).toContain('Try again in 45s');
    });

    it('handles 429 RATE_LIMITED with retryAfter of 569: displays "Too many attempts. Try again in 10 minutes."', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ 'Content-Type': 'application/json', 'Retry-After': '569' }),
        json: async () => ({
          error: { code: 'RATE_LIMITED', message: 'Too many requests' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const emailInput = activeComponent!.root.findByProps({ testID: 'login-email-input' });
      const passwordInput = activeComponent!.root.findByProps({ testID: 'login-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'login-submit-button' });

      await act(async () => {
        emailInput.props.onChangeText('rate569@example.com');
        passwordInput.props.onChangeText('Password123');
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Too many attempts. Try again in 10 minutes.');
      expect(json).toContain('Try again in 9:29');
    });

    it('handles 429 cooldown lifecycle: auto-clears message and enables button after cooldown without input', async () => {
      jest.useFakeTimers();

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ 'Content-Type': 'application/json', 'Retry-After': '3' }),
        json: async () => ({
          error: { code: 'RATE_LIMITED', message: 'Too many requests' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const emailInput = activeComponent!.root.findByProps({ testID: 'login-email-input' });
      const passwordInput = activeComponent!.root.findByProps({ testID: 'login-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'login-submit-button' });

      await act(async () => {
        emailInput.props.onChangeText('cooldown@example.com');
        passwordInput.props.onChangeText('Password123');
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      // 1. After a 429 with retry-after 3, the message and the disabled button are visible
      let json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Too many attempts. Try again in 3 seconds.');
      expect(json).toContain('Try again in 3s');
      expect(submitBtn.props.disabled).toBe(true);

      // 2. After advancing the timers past 3 seconds, with NO input event or focus,
      // the message is gone and the button reads "Log in" and is enabled
      for (let i = 0; i < 4; i++) {
        act(() => {
          jest.advanceTimersByTime(1000);
        });
      }

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).not.toContain('Too many attempts');
      expect(json).toContain('Log in');
      expect(submitBtn.props.disabled).toBe(false);

      // 3. A 401 wrong password message is not removed by the cooldown ending
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          error: { code: 'UNAUTHENTICATED', message: 'Email or password is incorrect' },
        }),
      });

      await act(async () => {
        passwordInput.props.onChangeText('WrongPassword123');
      });
      await act(async () => {
        submitBtn.props.onPress();
      });

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Email or password is incorrect');

      for (let i = 0; i < 5; i++) {
        act(() => {
          jest.advanceTimersByTime(1000);
        });
      }

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Email or password is incorrect');

      // 4. A second 429 after the first cooldown shows the message again
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ 'Content-Type': 'application/json', 'Retry-After': '3' }),
        json: async () => ({
          error: { code: 'RATE_LIMITED', message: 'Too many requests' },
        }),
      });

      await act(async () => {
        passwordInput.props.onChangeText('Password123');
      });
      await act(async () => {
        submitBtn.props.onPress();
      });

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Too many attempts. Try again in 3 seconds.');
      expect(json).toContain('Try again in 3s');
      expect(submitBtn.props.disabled).toBe(true);

      jest.useRealTimers();
    });

    it('renders Component showcase link on /login when isSpikesEnabled is true', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const showcaseBtn = activeComponent!.root.findByProps({ testID: 'login-showcase-button' });
      expect(showcaseBtn).toBeDefined();

      await act(async () => {
        showcaseBtn.props.onPress();
      });
      expect(mockRouter.push).toHaveBeenCalledWith('/showcase');
    });

    it('never renders password rules checklist and accepts valid password (Decision 0027)', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const passwordInput = activeComponent!.root.findByProps({ testID: 'login-password-input' });
      await act(async () => {
        passwordInput.props.onFocus();
        passwordInput.props.onChangeText('simplepassword');
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).not.toContain('password-rules-checklist');
      expect(json).not.toContain('At least 10 characters');
      expect(json).not.toContain('One uppercase letter');
    });

    it('never shows whitespace error when password contains spaces on login (Decision 0029)', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const emailInput = activeComponent!.root.findByProps({ testID: 'login-email-input' });
      const passwordInput = activeComponent!.root.findByProps({ testID: 'login-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'login-submit-button' });

      await act(async () => {
        emailInput.props.onChangeText('user@example.com');
        passwordInput.props.onChangeText('has space in password');
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).not.toContain("Passwords can't contain spaces.");
      expect(submitBtn.props.disabled).toBe(false);
    });

    it('redirects to /home when status is signedIn and does not redirect while loading (Scenario K & Decision 0031)', async () => {
      // 1. Loading status: does not redirect
      await act(async () => {
        useAuthStore.setState({ status: 'loading', user: null, accessToken: null });
      });
      mockRouter.replace.mockClear();

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      expect(mockRouter.replace).not.toHaveBeenCalledWith('/home');

      // 2. Signed-in status: redirects to /home
      await act(async () => {
        useAuthStore.setState({
          status: 'signedIn',
          user: { id: 'usr_already_in', email: 'already@example.com' },
          accessToken: 'valid-token',
        });
      });

      await act(async () => {
        activeComponent?.update(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
    });

    it('normal successful login navigates to /home exactly once without duplicate calls', async () => {
      await act(async () => {
        useAuthStore.setState({ status: 'signedOut', user: null, accessToken: null });
      });
      mockRouter.replace.mockClear();

      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          data: {
            accessToken: 'mock-access',
            refreshToken: 'mock-refresh',
            user: { id: 'usr_login_ok', email: 'ok@example.com' },
          },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const emailInput = activeComponent!.root.findByProps({ testID: 'login-email-input' });
      const passwordInput = activeComponent!.root.findByProps({ testID: 'login-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'login-submit-button' });

      await act(async () => {
        emailInput.props.onChangeText('ok@example.com');
        passwordInput.props.onChangeText('ValidPassword123');
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      const replaceCalls = mockRouter.replace.mock.calls.filter((c: any) => c[0] === '/home');
      expect(replaceCalls.length).toBe(1);
    });
  });

  describe('3. SignUpScreen (/signup)', () => {
    it('handles password rules checklist visibility, focus, blur, and dynamic rules evaluation (Decision 0027)', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <SignUpScreen />
          </ThemeProvider>
        );
      });

      // 1. Hidden before focus when password field is empty
      let jsonInitial = JSON.stringify(activeComponent!.toJSON());
      expect(jsonInitial).toContain('Create your account');
      expect(jsonInitial).not.toContain('password-rules-checklist');

      const emailInput = activeComponent!.root.findByProps({ testID: 'signup-email-input' });
      const passwordInput = activeComponent!.root.findByProps({ testID: 'signup-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'signup-submit-button' });

      // 2. Appears on focus
      await act(async () => {
        passwordInput.props.onFocus();
      });
      let json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('password-rules-checklist');
      expect(json).toContain('At least 10 characters');
      expect(json).toContain('One uppercase letter');
      expect(json).toContain('One lowercase letter');
      expect(json).toContain('One number');
      expect(json).toContain('One symbol (like ! ? # $)');

      // 3. Stays on blur
      await act(async () => {
        passwordInput.props.onBlur();
      });
      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('password-rules-checklist');

      // 4. Fill email
      await act(async () => {
        emailInput.props.onChangeText('newuser@example.com');
      });

      // 5. Test each rule ticking dynamically
      // Password: only lowercase
      await act(async () => {
        passwordInput.props.onChangeText('short');
      });
      let lengthRule = activeComponent!.root.findByProps({ testID: 'signup-rule-length' });
      let lowerRule = activeComponent!.root.findByProps({ testID: 'signup-rule-lowercase' });
      expect(lengthRule.findByProps({ name: 'radio_button_unchecked' })).toBeDefined();
      expect(lowerRule.findByProps({ name: 'check_circle' })).toBeDefined();
      expect(submitBtn.props.disabled).toBe(true);

      // Add uppercase
      await act(async () => {
        passwordInput.props.onChangeText('shortUPPER');
      });
      let upperRule = activeComponent!.root.findByProps({ testID: 'signup-rule-uppercase' });
      expect(upperRule.findByProps({ name: 'check_circle' })).toBeDefined();
      expect(submitBtn.props.disabled).toBe(true);

      // Add number
      await act(async () => {
        passwordInput.props.onChangeText('shortUPPER123');
      });
      let numberRule = activeComponent!.root.findByProps({ testID: 'signup-rule-number' });
      expect(numberRule.findByProps({ name: 'check_circle' })).toBeDefined();
      expect(submitBtn.props.disabled).toBe(true);

      // Add symbol to satisfy all 5 rules
      await act(async () => {
        passwordInput.props.onChangeText(VALID_TEST_PASSWORD);
      });
      lengthRule = activeComponent!.root.findByProps({ testID: 'signup-rule-length' });
      let symbolRule = activeComponent!.root.findByProps({ testID: 'signup-rule-symbol' });
      expect(lengthRule.findByProps({ name: 'check_circle' })).toBeDefined();
      expect(symbolRule.findByProps({ name: 'check_circle' })).toBeDefined();

      // Submit button is now enabled
      expect(submitBtn.props.disabled).toBe(false);
    });

    it('submits signup and neutrally routes to /check-email with context=signup', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          data: { message: 'Check your email' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <SignUpScreen />
          </ThemeProvider>
        );
      });

      const emailInput = activeComponent!.root.findByProps({ testID: 'signup-email-input' });
      const passwordInput = activeComponent!.root.findByProps({ testID: 'signup-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'signup-submit-button' });

      await act(async () => {
        emailInput.props.onChangeText('newuser@example.com');
        passwordInput.props.onChangeText(VALID_TEST_PASSWORD);
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/signup'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ email: 'newuser@example.com', password: VALID_TEST_PASSWORD }),
        })
      );

      expect(mockRouter.push).toHaveBeenCalledWith({
        pathname: '/check-email',
        params: { context: 'signup' },
      });
      expect(usePendingEmailStore.getState().email).toBe('newuser@example.com');
    });

    it('enforces password max length 128: shows inline error and disables submit when length > 128 (Decision A)', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <SignUpScreen />
          </ThemeProvider>
        );
      });

      const emailInput = activeComponent!.root.findByProps({ testID: 'signup-email-input' });
      const passwordInput = activeComponent!.root.findByProps({ testID: 'signup-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'signup-submit-button' });

      await act(async () => {
        emailInput.props.onChangeText('user@example.com');
        passwordInput.props.onChangeText('A1!' + 'a'.repeat(125));
      });

      expect(submitBtn.props.disabled).toBe(false);

      await act(async () => {
        passwordInput.props.onChangeText('A1!' + 'a'.repeat(126));
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Password cannot exceed 128 characters.');
      expect(submitBtn.props.disabled).toBe(true);
    });

    it('shows inline error "Passwords can\'t contain spaces." and disables submit when password has whitespace (Decision 0029)', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <SignUpScreen />
          </ThemeProvider>
        );
      });

      const emailInput = activeComponent!.root.findByProps({ testID: 'signup-email-input' });
      const passwordInput = activeComponent!.root.findByProps({ testID: 'signup-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'signup-submit-button' });

      await act(async () => {
        emailInput.props.onChangeText('user@example.com');
        passwordInput.props.onChangeText('Valid Pass 123!');
      });

      let json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain("Passwords can't contain spaces.");
      expect(submitBtn.props.disabled).toBe(true);

      // When space is removed, error clears and submit enables
      await act(async () => {
        passwordInput.props.onChangeText('ValidPass123!');
      });

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).not.toContain("Passwords can't contain spaces.");
      expect(submitBtn.props.disabled).toBe(false);
    });

    it('handles 500/503/network/timeout failures on signup: stays on /signup and shows Alert', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ error: { code: 'INTERNAL', message: 'Internal server error' } }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <SignUpScreen />
          </ThemeProvider>
        );
      });

      const emailInput = activeComponent!.root.findByProps({ testID: 'signup-email-input' });
      const passwordInput = activeComponent!.root.findByProps({ testID: 'signup-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'signup-submit-button' });

      await act(async () => {
        emailInput.props.onChangeText('newuser@example.com');
        passwordInput.props.onChangeText(VALID_TEST_PASSWORD);
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      expect(mockRouter.push).not.toHaveBeenCalled();
      let json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('An unexpected error occurred. Please try again later.');

      // Network error
      mockFetch.mockRejectedValueOnce(new TypeError('Network request failed'));
      await act(async () => {
        submitBtn.props.onPress();
      });
      expect(mockRouter.push).not.toHaveBeenCalled();
      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Unable to connect to server');

      // Timeout error
      const timeoutErr = new Error('Request timed out');
      timeoutErr.name = 'AbortError';
      mockFetch.mockRejectedValueOnce(timeoutErr);
      await act(async () => {
        submitBtn.props.onPress();
      });
      expect(mockRouter.push).not.toHaveBeenCalled();
      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Request timed out');
    });

    it('handles 429 cooldown lifecycle: auto-clears message and enables button after cooldown without input', async () => {
      jest.useFakeTimers();

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ 'Content-Type': 'application/json', 'Retry-After': '3' }),
        json: async () => ({
          error: { code: 'RATE_LIMITED', message: 'Too many requests' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <SignUpScreen />
          </ThemeProvider>
        );
      });

      const emailInput = activeComponent!.root.findByProps({ testID: 'signup-email-input' });
      const passwordInput = activeComponent!.root.findByProps({ testID: 'signup-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'signup-submit-button' });

      await act(async () => {
        emailInput.props.onChangeText('cooldown-signup@example.com');
        passwordInput.props.onChangeText(VALID_TEST_PASSWORD);
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      // 1. After 429 with retry-after 3: wait message is visible and button is disabled
      let json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Too many requests. Please wait 3 seconds before trying again.');
      expect(json).toContain('Try again in 3s');
      expect(submitBtn.props.disabled).toBe(true);

      // 2. Advance timers past 3 seconds without input event or focus: message is gone and button is enabled
      for (let i = 0; i < 4; i++) {
        act(() => {
          jest.advanceTimersByTime(1000);
        });
      }

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).not.toContain('Too many requests');
      expect(json).toContain('Create account');
      expect(submitBtn.props.disabled).toBe(false);

      // 3. Another kind of error (500) is NOT removed when timers advance
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ error: { code: 'INTERNAL', message: 'Internal server error' } }),
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('An unexpected error occurred. Please try again later.');

      for (let i = 0; i < 5; i++) {
        act(() => {
          jest.advanceTimersByTime(1000);
        });
      }

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('An unexpected error occurred. Please try again later.');

      // 4. A second 429 shows the message and countdown again
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ 'Content-Type': 'application/json', 'Retry-After': '3' }),
        json: async () => ({
          error: { code: 'RATE_LIMITED', message: 'Too many requests' },
        }),
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Too many requests. Please wait 3 seconds before trying again.');
      expect(json).toContain('Try again in 3s');
      expect(submitBtn.props.disabled).toBe(true);

      jest.useRealTimers();
    });
  });

  describe('4. CheckEmailScreen (/check-email)', () => {
    it('displays 24-hour expiration copy for signup context', async () => {
      setPendingEmail('signup@example.com');
      mockSearchParams = { context: 'signup' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CheckEmailScreen />
          </ThemeProvider>
        );
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Check your email');
      expect(json).toContain('signup@example.com');
      expect(json).toContain('24 hours');
    });

    it('displays 24-hour verification copy for verify context', async () => {
      setPendingEmail('verify@example.com');
      mockSearchParams = { context: 'verify' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CheckEmailScreen />
          </ThemeProvider>
        );
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('verify@example.com');
      expect(json).toContain('24 hours');
      expect(json).toContain('complete email verification');
    });

    it('no longer renders the "Open email app" button (Decision 0026)', async () => {
      setPendingEmail('user@example.com');
      mockSearchParams = { context: 'signup' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CheckEmailScreen />
          </ThemeProvider>
        );
      });

      const openEmailBtns = activeComponent!.root.findAllByProps({ testID: 'check-email-open-app-button' });
      expect(openEmailBtns.length).toBe(0);
      expect(Linking.openURL).not.toHaveBeenCalled();
    });

    it('resends link by calling POST /auth/magic-link (never signup)', async () => {
      setPendingEmail('resend@example.com');
      mockSearchParams = { context: 'signup' };
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          data: { message: 'Check your email' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CheckEmailScreen />
          </ThemeProvider>
        );
      });

      const checkScroll = activeComponent!.root.findByType(ScrollView);
      expect(StyleSheet.flatten(checkScroll.props.contentContainerStyle).paddingHorizontal).toBe(16);
      const checkEmpty = activeComponent!.root.findByType(EmptyState);
      expect(StyleSheet.flatten(checkEmpty.props.style).paddingHorizontal).toBe(0);

      const resendBtn = activeComponent!.root.findByProps({ testID: 'check-email-resend-button' });
      expect(resendBtn.props.fullWidth).toBe(true);
      await act(async () => {
        resendBtn.props.onPress();
      });

      // Strict requirement: Resend NEVER calls /signup
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/magic-link'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ email: 'resend@example.com' }),
        })
      );

      const jsonAfter = JSON.stringify(activeComponent!.toJSON());
      expect(jsonAfter).toContain('A new link has been sent to resend@example.com.');
    });

    it('displays generic copy, hides Resend button, and shows "Back to sign in" when email store is empty (Decision B)', async () => {
      clearPendingEmail();
      mockSearchParams = { context: 'signup' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CheckEmailScreen />
          </ThemeProvider>
        );
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('We sent you a link. Open it on this device to continue.');
      expect(json).toContain('Back to sign in');

      // Resend button must be hidden when store is empty
      const resendBtns = activeComponent!.root.findAllByProps({ testID: 'check-email-resend-button' });
      expect(resendBtns.length).toBe(0);

      // Open email app button is no longer rendered (Decision 0026)
      const openEmailBtns = activeComponent!.root.findAllByProps({ testID: 'check-email-open-app-button' });
      expect(openEmailBtns.length).toBe(0);
    });

    it('displays 30-minute copy for reset context and resends via POST /auth/password-reset/request', async () => {
      setPendingEmail('reset@example.com');
      mockSearchParams = { context: 'reset' };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          data: { message: 'Check your email' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CheckEmailScreen />
          </ThemeProvider>
        );
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('We sent a password reset link to reset@example.com.');
      expect(json).toContain('The link works for 30 minutes.');

      const checkScroll = activeComponent!.root.findByType(ScrollView);
      expect(StyleSheet.flatten(checkScroll.props.contentContainerStyle).paddingHorizontal).toBe(16);
      const checkEmpty = activeComponent!.root.findByType(EmptyState);
      expect(StyleSheet.flatten(checkEmpty.props.style).paddingHorizontal).toBe(0);

      const resendBtn = activeComponent!.root.findByProps({ testID: 'check-email-resend-button' });
      expect(resendBtn.props.fullWidth).toBe(true);
      await act(async () => {
        resendBtn.props.onPress();
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/password-reset/request'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ email: 'reset@example.com' }),
        })
      );
    });

    it('handles 500/503/network/timeout errors on resend: displays error feedback and never starts cooldown', async () => {
      setPendingEmail('resend@example.com');
      mockSearchParams = { context: 'signup' };
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ error: { code: 'INTERNAL', message: 'Internal server error' } }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CheckEmailScreen />
          </ThemeProvider>
        );
      });

      const checkScroll = activeComponent!.root.findByType(ScrollView);
      expect(StyleSheet.flatten(checkScroll.props.contentContainerStyle).paddingHorizontal).toBe(16);
      const checkEmpty = activeComponent!.root.findByType(EmptyState);
      expect(StyleSheet.flatten(checkEmpty.props.style).paddingHorizontal).toBe(0);

      const resendBtn = activeComponent!.root.findByProps({ testID: 'check-email-resend-button' });
      expect(resendBtn.props.fullWidth).toBe(true);
      await act(async () => {
        resendBtn.props.onPress();
      });

      let json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('An unexpected error occurred. Please try again later.');
      expect(json).not.toContain('Resend link in');
      expect(resendBtn.props.disabled).toBe(false);

      // Network error
      mockFetch.mockRejectedValueOnce(new TypeError('Network request failed'));
      await act(async () => {
        resendBtn.props.onPress();
      });

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Unable to connect to server');
      expect(json).not.toContain('Resend link in');
      expect(resendBtn.props.disabled).toBe(false);

      // Timeout error
      const timeoutErr = new Error('Request timed out');
      timeoutErr.name = 'AbortError';
      mockFetch.mockRejectedValueOnce(timeoutErr);
      await act(async () => {
        resendBtn.props.onPress();
      });

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Request timed out');
      expect(json).not.toContain('Resend link in');
      expect(resendBtn.props.disabled).toBe(false);
    });

    it('handles 429 cooldown lifecycle: auto-clears message and enables button after cooldown without input', async () => {
      jest.useFakeTimers();
      setPendingEmail('check-cooldown@example.com');
      mockSearchParams = { context: 'signup' };

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ 'Content-Type': 'application/json', 'Retry-After': '3' }),
        json: async () => ({
          error: { code: 'RATE_LIMITED', message: 'Too many requests' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CheckEmailScreen />
          </ThemeProvider>
        );
      });

      const resendBtn = activeComponent!.root.findByProps({ testID: 'check-email-resend-button' });

      await act(async () => {
        resendBtn.props.onPress();
      });

      // 1. After 429 with retry-after 3: wait message is visible and button is disabled
      let json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Too many requests. Please wait 3 seconds before requesting another link.');
      expect(json).toContain('Resend link in 3s');
      expect(resendBtn.props.disabled).toBe(true);

      // 2. Advance timers past 3 seconds without input event or focus: message is gone and button is enabled
      for (let i = 0; i < 4; i++) {
        act(() => {
          jest.advanceTimersByTime(1000);
        });
      }

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).not.toContain('Too many requests');
      expect(json).toContain('Resend link');
      expect(resendBtn.props.disabled).toBe(false);

      // 3. Another kind of error (500) is NOT removed when timers advance
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ error: { code: 'INTERNAL', message: 'Internal server error' } }),
      });

      await act(async () => {
        resendBtn.props.onPress();
      });

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('An unexpected error occurred. Please try again later.');

      for (let i = 0; i < 5; i++) {
        act(() => {
          jest.advanceTimersByTime(1000);
        });
      }

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('An unexpected error occurred. Please try again later.');

      // 4. A second 429 shows the message and countdown again
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ 'Content-Type': 'application/json', 'Retry-After': '3' }),
        json: async () => ({
          error: { code: 'RATE_LIMITED', message: 'Too many requests' },
        }),
      });

      await act(async () => {
        resendBtn.props.onPress();
      });

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Too many requests. Please wait 3 seconds before requesting another link.');
      expect(json).toContain('Resend link in 3s');
      expect(resendBtn.props.disabled).toBe(true);

      jest.useRealTimers();
    });
  });

  describe('5. VerifyEmailNeededScreen (/verify-email-needed)', () => {
    it('renders Option A warning alert, prefilled email, and magic link action', async () => {
      mockSearchParams = { email: 'unverified@example.com' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <VerifyEmailNeededScreen />
          </ThemeProvider>
        );
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Please verify your email before logging in');
      expect(json).toContain('unverified@example.com');
      expect(json).toContain('Email me a sign-in link');
      expect(json).toContain('Back to log in');
    });

    it('sends magic link and routes to /check-email?context=verify', async () => {
      mockSearchParams = { email: 'unverified@example.com' };
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          data: { message: 'Check your email' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <VerifyEmailNeededScreen />
          </ThemeProvider>
        );
      });

      const sendBtn = activeComponent!.root.findByProps({ testID: 'verify-email-magic-button' });
      await act(async () => {
        sendBtn.props.onPress();
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/magic-link'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ email: 'unverified@example.com' }),
        })
      );

      expect(mockRouter.push).toHaveBeenCalledWith({
        pathname: '/check-email',
        params: { context: 'verify' },
      });
      expect(usePendingEmailStore.getState().email).toBe('unverified@example.com');
    });

    it('handles 500/503/network/timeout failures: shows Alert and stays on /verify-email-needed', async () => {
      mockSearchParams = { email: 'unverified@example.com' };
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ error: { code: 'INTERNAL', message: 'Internal server error' } }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <VerifyEmailNeededScreen />
          </ThemeProvider>
        );
      });

      const sendBtn = activeComponent!.root.findByProps({ testID: 'verify-email-magic-button' });
      await act(async () => {
        sendBtn.props.onPress();
      });

      expect(mockRouter.push).not.toHaveBeenCalled();
      let json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('An unexpected error occurred. Please try again later.');

      // Network error
      mockFetch.mockRejectedValueOnce(new TypeError('Network request failed'));
      await act(async () => {
        sendBtn.props.onPress();
      });
      expect(mockRouter.push).not.toHaveBeenCalled();
      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Unable to connect to server');

      // Timeout error
      const timeoutErr = new Error('Request timed out');
      timeoutErr.name = 'AbortError';
      mockFetch.mockRejectedValueOnce(timeoutErr);
      await act(async () => {
        sendBtn.props.onPress();
      });
      expect(mockRouter.push).not.toHaveBeenCalled();
      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Request timed out');
    });

    it('handles 429 cooldown lifecycle: auto-clears message and enables button after cooldown without input', async () => {
      jest.useFakeTimers();
      setPendingEmail('verify-cooldown@example.com');
      mockSearchParams = { email: 'verify-cooldown@example.com' };

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ 'Content-Type': 'application/json', 'Retry-After': '3' }),
        json: async () => ({
          error: { code: 'RATE_LIMITED', message: 'Too many requests' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <VerifyEmailNeededScreen />
          </ThemeProvider>
        );
      });

      const sendBtn = activeComponent!.root.findByProps({ testID: 'verify-email-magic-button' });

      await act(async () => {
        sendBtn.props.onPress();
      });

      // 1. After 429 with retry-after 3: wait message is visible and button is disabled
      let json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Too many requests. Please wait 3 seconds before trying again.');
      expect(json).toContain('Try again in 3s');
      expect(sendBtn.props.disabled).toBe(true);

      // 2. Advance timers past 3 seconds without input event or focus: message is gone and button is enabled
      for (let i = 0; i < 4; i++) {
        act(() => {
          jest.advanceTimersByTime(1000);
        });
      }

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).not.toContain('Too many requests');
      expect(json).toContain('Email me a sign-in link');
      expect(sendBtn.props.disabled).toBe(false);

      // 3. Another kind of error (500) is NOT removed when timers advance
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ error: { code: 'INTERNAL', message: 'Internal server error' } }),
      });

      await act(async () => {
        sendBtn.props.onPress();
      });

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('An unexpected error occurred. Please try again later.');

      for (let i = 0; i < 5; i++) {
        act(() => {
          jest.advanceTimersByTime(1000);
        });
      }

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('An unexpected error occurred. Please try again later.');

      // 4. A second 429 shows the message and countdown again
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ 'Content-Type': 'application/json', 'Retry-After': '3' }),
        json: async () => ({
          error: { code: 'RATE_LIMITED', message: 'Too many requests' },
        }),
      });

      await act(async () => {
        sendBtn.props.onPress();
      });

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Too many requests. Please wait 3 seconds before trying again.');
      expect(json).toContain('Try again in 3s');
      expect(sendBtn.props.disabled).toBe(true);

      jest.useRealTimers();
    });
  });

  describe('6. HomeScreen (/home)', () => {
    beforeEach(async () => {
      await act(async () => {
        useAuthStore.setState({
          status: 'signedIn',
          user: { id: 'usr_staff_456', email: 'staff@example.com' },
          accessToken: 'valid_access_token',
        });
      });
    });

    it('renders Option A signed-in placeholder with user email and ID', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <SettingsScreen />
          </ThemeProvider>
        );
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('staff@example.com');
      expect(json).toContain('usr_staff_456');
      expect(json).toContain('Active session');
      expect(json).toContain('Sign out');
      expect(json).toContain('Sign out everywhere');
    });

    it('triggers logout, wipes local session, and redirects to /login', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ data: { message: 'Logged out' } }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <SettingsScreen />
          </ThemeProvider>
        );
      });

      const signOutBtn = activeComponent!.root.findByProps({ testID: 'home-logout-button' });
      await act(async () => {
        signOutBtn.props.onPress();
      });

      expect(useAuthStore.getState().status).toBe('signedOut');
      expect(useAuthStore.getState().user).toBeNull();
      expect(mockRouter.replace).toHaveBeenCalledWith('/login');
    });

    it('triggers logout-all, wipes local session, and redirects to /login', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ data: { message: 'Logged out of all sessions' } }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <SettingsScreen />
          </ThemeProvider>
        );
      });

      const signOutAllBtn = activeComponent!.root.findByProps({ testID: 'home-logout-all-button' });
      await act(async () => {
        signOutAllBtn.props.onPress();
      });

      expect(useAuthStore.getState().status).toBe('signedOut');
      expect(useAuthStore.getState().user).toBeNull();
      expect(mockRouter.replace).toHaveBeenCalledWith('/login');
    });
  });

  describe('7. MagicScreen (/magic)', () => {
    it('renders InvalidLink component with "Back to sign in" when token is missing, empty, or invalid format (Decision 0031 & Scenario G)', async () => {
      // 1. Missing token
      mockSearchParams = {};
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });
      expect(mockFetch).not.toHaveBeenCalled();
      let json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('This link is no longer valid');
      const invalidLinkComp = activeComponent!.root.findByType(InvalidLink);
      const invalidInnerEmpty = invalidLinkComp.findByType(EmptyState);
      expect(StyleSheet.flatten(invalidInnerEmpty.props.style).paddingHorizontal).toBe(0);
      const actionBtn = activeComponent!.root.findByProps({ testID: 'magic-invalid-link-action-button' });
      expect(actionBtn.props.fullWidth).toBe(true);
      await act(async () => {
        actionBtn.props.onPress();
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/login');

      // 2. Empty token
      jest.clearAllMocks();
      await act(async () => {
        clearMagicAttempt();
      });
      mockSearchParams = { token: '' };
      await act(async () => {
        activeComponent?.unmount();
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });
      expect(mockFetch).not.toHaveBeenCalled();
      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('This link is no longer valid');

      // 3. Invalid characters
      jest.clearAllMocks();
      await act(async () => {
        clearMagicAttempt();
      });
      mockSearchParams = { token: 'invalid!token@123' };
      await act(async () => {
        activeComponent?.unmount();
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });
      expect(mockFetch).not.toHaveBeenCalled();
      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('This link is no longer valid');
    });

    it('waits for session bootstrap: displays loading state and never redeems token while status is loading (Decision 0031)', async () => {
      await act(async () => {
        clearMagicAttempt();
        useAuthStore.setState({ status: 'loading', user: null, accessToken: null });
      });
      mockSearchParams = { token: 'valid-test-token_12345' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      expect(mockFetch).not.toHaveBeenCalled();
      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Signing you in');
    });

    it('strips token from route immediately, redeems via POST /auth/magic-link/verify, and navigates to /home', async () => {
      mockSearchParams = { token: 'valid-test-token_12345' };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          data: {
            accessToken: 'mock-access-token',
            refreshToken: 'mock-refresh-token',
            user: { id: 'usr_new_999', email: 'magicuser@example.com' },
          },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      // Token stripped from route immediately via setParams
      expect(mockRouter.setParams).toHaveBeenCalledWith({ token: undefined });

      // Verify API called
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/magic-link/verify'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ token: 'valid-test-token_12345' }),
        })
      );

      // Session established and navigated to /home
      expect(useAuthStore.getState().status).toBe('signedIn');
      expect(useAuthStore.getState().user).toEqual({ id: 'usr_new_999', email: 'magicuser@example.com' });
      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
    });

    it('handles 410 TOKEN_USED: renders InvalidLink component with "Back to sign in"', async () => {
      mockSearchParams = { token: 'expired-or-used-token' };

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 410,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          error: { code: 'TOKEN_USED', message: 'This link is no longer valid' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('This link is no longer valid');
      expect(json).toContain('This sign-in link has expired or has already been used.');

      const loginBtn = activeComponent!.root.findByProps({ testID: 'magic-invalid-link-action-button' });
      await act(async () => {
        loginBtn.props.onPress();
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/login');
    });

    it('handles server errors: shows error alert and retry button', async () => {
      mockSearchParams = { token: 'valid-token-for-retry' };

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 503,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          error: { code: 'INTERNAL', message: 'Service temporarily unavailable' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      let json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Service busy');
      expect(json).toContain('Service temporarily unavailable. Please try again.');

      const retryBtn = activeComponent!.root.findByProps({ testID: 'magic-retry-button' });
      expect(retryBtn).toBeDefined();

      // Retry succeeding
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          data: {
            accessToken: 'mock-access-token-retry',
            refreshToken: 'mock-refresh-token-retry',
            user: { id: 'usr_retry_1', email: 'retry@example.com' },
          },
        }),
      });

      await act(async () => {
        retryBtn.props.onPress();
      });

      expect(useAuthStore.getState().status).toBe('signedIn');
      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
    });

    it('calls verify exactly once, even after a re-render and after router.replace removes the token', async () => {
      mockSearchParams = { token: 'valid-test-token-once-only' };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          data: {
            accessToken: 'mock-access-token-once',
            refreshToken: 'mock-refresh-token-once',
            user: { id: 'usr_once', email: 'once@example.com' },
          },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      // Token stripped from route params
      mockSearchParams = {};
      await act(async () => {
        activeComponent?.update(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockRouter.setParams).toHaveBeenCalledWith({ token: undefined });
      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
    });

    it('displays "You\'re already signed in" notice and does not redeem token when status is signedIn (Scenario C & Decision 0031)', async () => {
      mockSearchParams = { token: 'valid-test-token-diff-user' };

      await act(async () => {
        useAuthStore.setState({
          status: 'signedIn',
          user: { id: 'old_signed_in_user', email: 'old@example.com' },
          accessToken: 'old-access-token',
        });
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      // Server is NOT called to preserve the unconsumed one-time token
      expect(mockFetch).not.toHaveBeenCalled();

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain("You're already signed in");
      expect(json).toContain('Sign out first if this link is for a different account.');

      const homeBtn = activeComponent!.root.findByProps({ testID: 'magic-already-signed-in-action-button' });
      await act(async () => {
        homeBtn.props.onPress();
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
      expect(useAuthStore.getState().user?.id).toBe('old_signed_in_user');
    });

    it('clears query cache before setSession when previous user in store has a different id', async () => {
      mockSearchParams = { token: 'valid-test-token-diff-user' };
      useAuthStore.setState({
        status: 'signedOut',
        user: { id: 'old_user_id', email: 'old@example.com' },
        accessToken: null,
      });

      const clearQuerySpy = jest.spyOn(queryClientModule, 'clearQueryClient');
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          data: {
            accessToken: 'new-access-token',
            refreshToken: 'new-refresh-token',
            user: { id: 'new_different_user', email: 'new@example.com' },
          },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      expect(clearQuerySpy).toHaveBeenCalledTimes(1);
      expect(useAuthStore.getState().user?.id).toBe('new_different_user');
      clearQuerySpy.mockRestore();
    });

    it('handles 429 RATE_LIMITED: displays rate limit alert with retry action', async () => {
      mockSearchParams = { token: 'valid-test-token-429' };

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ 'Content-Type': 'application/json', 'retry-after': '60' }),
        json: async () => ({
          error: { code: 'RATE_LIMITED', message: 'Too many requests' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Too many requests');
      expect(json).toContain('Please wait 1 minute before trying again.');
      expect(activeComponent!.root.findByProps({ testID: 'magic-retry-button' })).toBeDefined();
    });

    it('handles 500 server error: displays server error alert with retry action', async () => {
      mockSearchParams = { token: 'valid-test-token-500' };

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          error: { code: 'INTERNAL', message: 'Internal server error' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Server error');
      expect(json).toContain('An unexpected server error occurred. Please try again.');
      expect(activeComponent!.root.findByProps({ testID: 'magic-retry-button' })).toBeDefined();
    });

    it('handles network failure: displays connection failed alert with retry action', async () => {
      mockSearchParams = { token: 'valid-test-token-network' };

      mockFetch.mockRejectedValueOnce(new TypeError('Network request failed'));

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Connection failed');
      expect(json).toContain('Unable to connect to server. Please check your internet connection.');
      expect(activeComponent!.root.findByProps({ testID: 'magic-retry-button' })).toBeDefined();
    });

    it('never outputs the token to logger or console during redemption (Decision D)', async () => {
      const secretToken = 'secret-token-never-logged-xyz987';
      mockSearchParams = { token: secretToken };

      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          data: {
            accessToken: 'mock-access',
            refreshToken: 'mock-refresh',
            user: { id: 'usr_secret', email: 'secret@example.com' },
          },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      const allMessages = [...logSpy.mock.calls.flat(), ...warnSpy.mock.calls.flat(), ...errorSpy.mock.calls.flat()].map(
        (arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))
      );

      const hasLeakedToken = allMessages.some((m) => m && m.includes(secretToken));
      expect(hasLeakedToken).toBe(false);

      logSpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    });

    it('handles remount after router.replace without token: valid token redeems and goes to /home without redirecting to /login', async () => {
      mockSearchParams = { token: 'valid-remount-token-123' };

      let resolveVerify: (val: any) => void;
      const verifyPromise = new Promise((resolve) => {
        resolveVerify = resolve;
      });
      mockFetch.mockReturnValueOnce(verifyPromise);

      // 1. Initial mount with token
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      // 2. Unmount and mount fresh instance with NO token param (simulating router.replace remount while in flight)
      await act(async () => {
        activeComponent?.unmount();
      });
      mockSearchParams = {};
      mockRouter.replace.mockClear();

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      // Must NOT redirect to /login while attempt is active
      expect(mockRouter.replace).not.toHaveBeenCalledWith('/login');

      // 3. Network response completes
      await act(async () => {
        resolveVerify!({
          ok: true,
          status: 200,
          headers: new Headers({ 'Content-Type': 'application/json' }),
          json: async () => ({
            data: {
              accessToken: 'token-acc',
              refreshToken: 'token-ref',
              user: { id: 'usr-remount', email: 'remount@example.com' },
            },
          }),
        });
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
    });

    it('handles remount after router.replace without token: 410 displays invalid-link state and does not redirect to /login', async () => {
      mockSearchParams = { token: 'used-remount-token-410' };

      let resolveVerify: (val: any) => void;
      const verifyPromise = new Promise((resolve) => {
        resolveVerify = resolve;
      });
      mockFetch.mockReturnValueOnce(verifyPromise);

      // 1. Initial mount with token
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      // 2. Unmount and mount fresh instance with NO token param
      await act(async () => {
        activeComponent?.unmount();
      });
      mockSearchParams = {};
      mockRouter.replace.mockClear();

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      expect(mockRouter.replace).not.toHaveBeenCalledWith('/login');

      // 3. Server responds with 410 TOKEN_USED
      await act(async () => {
        resolveVerify!({
          ok: false,
          status: 410,
          headers: new Headers({ 'Content-Type': 'application/json' }),
          json: async () => ({
            error: { code: 'TOKEN_USED', message: 'Link already used' },
          }),
        });
      });

      expect(mockRouter.replace).not.toHaveBeenCalledWith('/login');
      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('This link is no longer valid');
    });

    it('signed-in user opening magic link sees already-signed-in state and token is never burned (Scenario C & Decision 0031)', async () => {
      await act(async () => {
        useAuthStore.setState({
          status: 'signedIn',
          user: { id: 'usr-logged-in', email: 'loggedin@example.com' },
          accessToken: 'existing-access-token',
        });
      });

      mockSearchParams = { token: 'used-token-while-signed-in' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      expect(mockFetch).not.toHaveBeenCalled();
      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain("You're already signed in");
      expect(json).toContain('Sign out first if this link is for a different account.');
      // Existing session stays untouched
      expect(useAuthStore.getState().status).toBe('signedIn');
      expect(useAuthStore.getState().user).toEqual({ id: 'usr-logged-in', email: 'loggedin@example.com' });
    });

    it('starts a new attempt when a different token arrives later', async () => {
      mockSearchParams = { token: 'first-token-aaa' };
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 410,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ error: { code: 'TOKEN_USED', message: 'Used' } }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      // New token arrives
      mockSearchParams = { token: 'second-token-bbb' };
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          data: {
            accessToken: 'token-b',
            refreshToken: 'refresh-b',
            user: { id: 'usr-b', email: 'b@example.com' },
          },
        }),
      });

      await act(async () => {
        activeComponent?.update(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(mockFetch).toHaveBeenLastCalledWith(
        expect.stringContaining('/api/v1/auth/magic-link/verify'),
        expect.objectContaining({
          body: JSON.stringify({ token: 'second-token-bbb' }),
        })
      );
    });

    it('clears pendingEmailStore upon successful magic link redemption', async () => {
      setPendingEmail('pending@example.com');
      expect(getPendingEmail()).toBe('pending@example.com');

      mockSearchParams = { token: 'valid-token-clears-email' };
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          data: {
            accessToken: 'acc',
            refreshToken: 'ref',
            user: { id: 'usr-email-clear', email: 'clear@example.com' },
          },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      expect(getPendingEmail()).toBe('');
    });
  });

  describe('8. ResetScreen (/reset)', () => {
    it('renders request reset form when no token param is provided', async () => {
      mockSearchParams = {};

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Reset your password');
      expect(json).toContain('Send reset link');
    });

    it('submits request reset form: calls POST /auth/password-reset/request, stores email in memory, and navigates to /check-email?context=reset', async () => {
      mockSearchParams = {};
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ data: { message: 'Check your email' } }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      const emailInput = activeComponent!.root.findByProps({ testID: 'reset-request-email-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'reset-request-submit-button' });

      await act(async () => {
        emailInput.props.onChangeText('resetuser@example.com');
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/password-reset/request'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ email: 'resetuser@example.com' }),
        })
      );

      expect(usePendingEmailStore.getState().email).toBe('resetuser@example.com');
      expect(mockRouter.push).toHaveBeenCalledWith({
        pathname: '/check-email',
        params: { context: 'reset' },
      });
    });

    it('handles 429 cooldown lifecycle on request flow: auto-clears message and enables button after cooldown without input', async () => {
      jest.useFakeTimers();
      mockSearchParams = {};

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ 'Content-Type': 'application/json', 'Retry-After': '3' }),
        json: async () => ({
          error: { code: 'RATE_LIMITED', message: 'Too many requests' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      const emailInput = activeComponent!.root.findByProps({ testID: 'reset-request-email-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'reset-request-submit-button' });

      await act(async () => {
        emailInput.props.onChangeText('reset-cooldown@example.com');
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      // 1. After 429 with retry-after 3: wait message is visible and button is disabled
      let json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Too many requests. Please wait 3 seconds before trying again.');
      expect(json).toContain('Try again in 3s');
      expect(submitBtn.props.disabled).toBe(true);

      // 2. Advance timers past 3 seconds without input event or focus: message is gone and button is enabled
      for (let i = 0; i < 4; i++) {
        act(() => {
          jest.advanceTimersByTime(1000);
        });
      }

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).not.toContain('Too many requests');
      expect(json).toContain('Send reset link');
      expect(submitBtn.props.disabled).toBe(false);

      // 3. Another kind of error (500) is NOT removed when timers advance
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ error: { code: 'INTERNAL', message: 'Internal server error' } }),
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('An unexpected error occurred. Please try again later.');

      for (let i = 0; i < 5; i++) {
        act(() => {
          jest.advanceTimersByTime(1000);
        });
      }

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('An unexpected error occurred. Please try again later.');

      // 4. A second 429 shows the message and countdown again
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ 'Content-Type': 'application/json', 'Retry-After': '3' }),
        json: async () => ({
          error: { code: 'RATE_LIMITED', message: 'Too many requests' },
        }),
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Too many requests. Please wait 3 seconds before trying again.');
      expect(json).toContain('Try again in 3s');
      expect(submitBtn.props.disabled).toBe(true);

      jest.useRealTimers();
    });

    it('renders InvalidLink component when token param is invalid format or array', async () => {
      mockSearchParams = { token: 'invalid!token@chars' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('This link is no longer valid');
      expect(json).toContain('The password reset link is invalid or malformed.');

      // Action button switches to request form
      const requestNewBtn = activeComponent!.root.findByProps({ testID: 'reset-invalid-link-action-button' });
      await act(async () => {
        requestNewBtn.props.onPress();
      });

      const jsonAfter = JSON.stringify(activeComponent!.toJSON());
      expect(jsonAfter).toContain('Reset your password');
    });

    it('renders InvalidLink component when token param is an empty string (token=) and makes no network call (Decision 0031 & Scenario G)', async () => {
      mockSearchParams = { token: '' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      expect(mockFetch).not.toHaveBeenCalled();
      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('This link is no longer valid');
      expect(json).toContain('The password reset link is invalid or malformed.');
    });

    it('strips token from route immediately and displays confirm new password form', async () => {
      mockSearchParams = { token: 'valid-reset-token-abc_123' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      // Strips token from route immediately via setParams
      expect(mockRouter.setParams).toHaveBeenCalledWith({ token: undefined });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Choose a new password');
      expect(json).toContain('Save new password');
    });

    it('enforces 5-rule password checklist, focus visibility, blur persistence, and matching on reset confirm (Decision 0027)', async () => {
      mockSearchParams = { token: 'valid-reset-token-abc_123' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      const passwordInput = activeComponent!.root.findByProps({ testID: 'reset-password-input' });
      const confirmInput = activeComponent!.root.findByProps({ testID: 'reset-confirm-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'reset-submit-button' });

      // 1. Checklist is hidden before focus when field is empty
      let json = JSON.stringify(activeComponent!.toJSON());
      expect(json).not.toContain('password-rules-checklist');

      // 2. Appears on focus
      await act(async () => {
        passwordInput.props.onFocus();
      });
      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('password-rules-checklist');
      expect(json).toContain('At least 10 characters');
      expect(json).toContain('One uppercase letter');
      expect(json).toContain('One lowercase letter');
      expect(json).toContain('One number');
      expect(json).toContain('One symbol (like ! ? # $)');

      // 3. Stays on blur
      await act(async () => {
        passwordInput.props.onBlur();
      });
      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('password-rules-checklist');

      // 4. Short password (<10 chars)
      await act(async () => {
        passwordInput.props.onChangeText('Short1!');
        confirmInput.props.onChangeText('Short1!');
      });
      expect(submitBtn.props.disabled).toBe(true);

      // 5. Missing symbol blocks submit even if length >= 10 and passwords match
      await act(async () => {
        passwordInput.props.onChangeText('NoSymbolPass123');
        confirmInput.props.onChangeText('NoSymbolPass123');
      });
      expect(submitBtn.props.disabled).toBe(true);

      // 6. Passwords do not match
      await act(async () => {
        passwordInput.props.onChangeText(VALID_TEST_PASSWORD);
        confirmInput.props.onChangeText('DifferentPassword123!');
      });
      expect(submitBtn.props.disabled).toBe(true);
      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Passwords do not match.');

      // 7. Exceeds 128 chars (129 chars)
      await act(async () => {
        const longPass = 'p'.repeat(129);
        passwordInput.props.onChangeText(longPass);
        confirmInput.props.onChangeText(longPass);
      });
      expect(submitBtn.props.disabled).toBe(true);
      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Password cannot exceed 128 characters.');

      // 8. Valid 5-rules matching password enables submit
      await act(async () => {
        passwordInput.props.onChangeText(VALID_TEST_PASSWORD);
        confirmInput.props.onChangeText(VALID_TEST_PASSWORD);
      });
      expect(submitBtn.props.disabled).toBe(false);
    });

    it('shows inline error "Passwords can\'t contain spaces." and disables submit when password has whitespace (Decision 0029)', async () => {
      mockSearchParams = { token: 'valid-reset-token-abc_123' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      const passwordInput = activeComponent!.root.findByProps({ testID: 'reset-password-input' });
      const confirmInput = activeComponent!.root.findByProps({ testID: 'reset-confirm-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'reset-submit-button' });

      await act(async () => {
        passwordInput.props.onChangeText('Valid Pass 123!');
        confirmInput.props.onChangeText('Valid Pass 123!');
      });

      let json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain("Passwords can't contain spaces.");
      expect(submitBtn.props.disabled).toBe(true);

      // When space is removed, error clears and submit enables
      await act(async () => {
        passwordInput.props.onChangeText(VALID_TEST_PASSWORD);
        confirmInput.props.onChangeText(VALID_TEST_PASSWORD);
      });

      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).not.toContain("Passwords can't contain spaces.");
      expect(submitBtn.props.disabled).toBe(false);
    });

    it('submits confirm form: calls POST /auth/password-reset/confirm with { token, password }, wipes local session, and redirects to /login with notice', async () => {
      mockSearchParams = { token: 'valid-reset-token-abc_123' };

      // Set pre-existing session in auth store to verify wipe
      await act(async () => {
        useAuthStore.setState({
          status: 'signedIn',
          user: { id: 'usr_old', email: 'old@example.com' },
          accessToken: 'old-access-token',
        });
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      const passwordInput = activeComponent!.root.findByProps({ testID: 'reset-password-input' });
      const confirmInput = activeComponent!.root.findByProps({ testID: 'reset-confirm-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'reset-submit-button' });

      await act(async () => {
        passwordInput.props.onChangeText(VALID_TEST_PASSWORD);
        confirmInput.props.onChangeText(VALID_TEST_PASSWORD);
      });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ data: { message: 'Password has been reset' } }),
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/password-reset/confirm'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ token: 'valid-reset-token-abc_123', password: VALID_TEST_PASSWORD }),
        })
      );

      // Session wiped locally (PRD & API contract §4.1 Rule 3: reset does not log in)
      expect(useAuthStore.getState().status).toBe('signedOut');
      expect(useAuthStore.getState().user).toBeNull();
      expect(mockRouter.replace).toHaveBeenCalledWith({
        pathname: '/login',
        params: { notice: 'password_reset' },
      });
    });

    it('handles 410 TOKEN_USED on confirm: renders InvalidLink component with "Request a new reset link"', async () => {
      mockSearchParams = { token: 'already-used-token' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      const passwordInput = activeComponent!.root.findByProps({ testID: 'reset-password-input' });
      const confirmInput = activeComponent!.root.findByProps({ testID: 'reset-confirm-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'reset-submit-button' });

      await act(async () => {
        passwordInput.props.onChangeText(VALID_TEST_PASSWORD);
        confirmInput.props.onChangeText(VALID_TEST_PASSWORD);
      });

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 410,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          error: { code: 'TOKEN_USED', message: 'This link is no longer valid' },
        }),
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('This link is no longer valid');
      expect(json).toContain('This password reset link has expired or has already been used.');

      // Click "Request a new reset link"
      const actionBtn = activeComponent!.root.findByProps({ testID: 'reset-invalid-link-action-button' });
      await act(async () => {
        actionBtn.props.onPress();
      });

      const jsonAfter = JSON.stringify(activeComponent!.toJSON());
      expect(jsonAfter).toContain('Reset your password');
    });

    it('handles 400 on confirm: retains the confirm form and typed password values', async () => {
      mockSearchParams = { token: 'valid-reset-token-abc_123' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      const passwordInput = activeComponent!.root.findByProps({ testID: 'reset-password-input' });
      const confirmInput = activeComponent!.root.findByProps({ testID: 'reset-confirm-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'reset-submit-button' });

      await act(async () => {
        passwordInput.props.onChangeText('PasswordKept123!');
        confirmInput.props.onChangeText('PasswordKept123!');
      });

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 400,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          error: { code: 'VALIDATION_ERROR', message: 'Password is too common or disallowed.' },
        }),
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      // Retains confirm form, shows error message, and retains input text
      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Choose a new password');
      expect(json).toContain('Password is too common or disallowed.');
      expect(passwordInput.props.value).toBe('PasswordKept123!');
      expect(confirmInput.props.value).toBe('PasswordKept123!');
    });

    it('handles 429 RATE_LIMITED on confirm: displays rate limit alert and starts countdown', async () => {
      mockSearchParams = { token: 'valid-reset-token-abc_123' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      const passwordInput = activeComponent!.root.findByProps({ testID: 'reset-password-input' });
      const confirmInput = activeComponent!.root.findByProps({ testID: 'reset-confirm-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'reset-submit-button' });

      await act(async () => {
        passwordInput.props.onChangeText(VALID_TEST_PASSWORD);
        confirmInput.props.onChangeText(VALID_TEST_PASSWORD);
      });

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ 'Content-Type': 'application/json', 'retry-after': '60' }),
        json: async () => ({
          error: { code: 'RATE_LIMITED', message: 'Rate limit exceeded' },
        }),
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Too many attempts. Please wait a moment before trying again.');
    });

    it('handles 503 on confirm: displays server wake/busy alert', async () => {
      mockSearchParams = { token: 'valid-reset-token-abc_123' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      const passwordInput = activeComponent!.root.findByProps({ testID: 'reset-password-input' });
      const confirmInput = activeComponent!.root.findByProps({ testID: 'reset-confirm-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'reset-submit-button' });

      await act(async () => {
        passwordInput.props.onChangeText(VALID_TEST_PASSWORD);
        confirmInput.props.onChangeText(VALID_TEST_PASSWORD);
      });

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 503,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          error: { code: 'INTERNAL', message: 'Service Unavailable' },
        }),
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Service temporarily unavailable. Please try again.');
    });

    it('handles 500 server error on confirm: displays server error alert', async () => {
      mockSearchParams = { token: 'valid-reset-token-abc_123' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      const passwordInput = activeComponent!.root.findByProps({ testID: 'reset-password-input' });
      const confirmInput = activeComponent!.root.findByProps({ testID: 'reset-confirm-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'reset-submit-button' });

      await act(async () => {
        passwordInput.props.onChangeText(VALID_TEST_PASSWORD);
        confirmInput.props.onChangeText(VALID_TEST_PASSWORD);
      });

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          error: { code: 'INTERNAL', message: 'Internal server error occurred' },
        }),
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('An unexpected error occurred. Please try again.');
    });

    it('handles network failure on confirm: displays connection error alert', async () => {
      mockSearchParams = { token: 'valid-reset-token-abc_123' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      const passwordInput = activeComponent!.root.findByProps({ testID: 'reset-password-input' });
      const confirmInput = activeComponent!.root.findByProps({ testID: 'reset-confirm-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'reset-submit-button' });

      await act(async () => {
        passwordInput.props.onChangeText(VALID_TEST_PASSWORD);
        confirmInput.props.onChangeText(VALID_TEST_PASSWORD);
      });

      mockFetch.mockRejectedValueOnce(new TypeError('Network request failed'));

      await act(async () => {
        submitBtn.props.onPress();
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Unable to connect to server. Please check your internet connection.');
    });

    it('prevents double submission: sends exactly one request when submit is pressed rapidly', async () => {
      mockSearchParams = { token: 'valid-reset-token-abc_123' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      const passwordInput = activeComponent!.root.findByProps({ testID: 'reset-password-input' });
      const confirmInput = activeComponent!.root.findByProps({ testID: 'reset-confirm-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'reset-submit-button' });

      await act(async () => {
        passwordInput.props.onChangeText(VALID_TEST_PASSWORD);
        confirmInput.props.onChangeText(VALID_TEST_PASSWORD);
      });

      let resolvePromise: (value: any) => void;
      const pendingPromise = new Promise((resolve) => {
        resolvePromise = resolve;
      });

      mockFetch.mockReturnValueOnce(pendingPromise);

      await act(async () => {
        submitBtn.props.onPress();
      });

      // Press again while the request is in flight
      const submitBtnInFlight = activeComponent!.root.findByProps({ testID: 'reset-submit-button' });
      expect(submitBtnInFlight.props.disabled).toBe(true);
      await act(async () => {
        submitBtnInFlight.props.onPress();
      });

      await act(async () => {
        resolvePromise!({
          ok: true,
          status: 200,
          headers: new Headers({ 'Content-Type': 'application/json' }),
          json: async () => ({ data: { message: 'Password has been reset' } }),
        });
      });

      // Exactly 1 confirm call (plus 1 pre-flight check call on mount = 2 total)
      const confirmCalls = mockFetch.mock.calls.filter((call) =>
        typeof call[0] === 'string' && call[0].includes('/api/v1/auth/password-reset/confirm')
      );
      expect(confirmCalls.length).toBe(1);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('handles remount after router.replace without token: displays confirm form, stays on screen, and submits with captured token', async () => {
      mockSearchParams = { token: 'valid-reset-token-for-remount' };

      // 1. Initial mount with token
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      // 2. Unmount and mount fresh instance with NO token param
      await act(async () => {
        activeComponent?.unmount();
      });
      mockSearchParams = {};

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      // Must remain in confirm mode ("Choose a new password"), NOT flip to request mode!
      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Choose a new password');
      expect(json).not.toContain('Reset your password');

      // Submit new password
      const passwordInput = activeComponent!.root.findByProps({ testID: 'reset-password-input' });
      const confirmInput = activeComponent!.root.findByProps({ testID: 'reset-confirm-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'reset-submit-button' });

      await act(async () => {
        passwordInput.props.onChangeText('BrandNewPassword123!');
        confirmInput.props.onChangeText('BrandNewPassword123!');
      });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ data: { message: 'Password reset successful' } }),
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/password-reset/confirm'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            token: 'valid-reset-token-for-remount',
            password: 'BrandNewPassword123!',
          }),
        })
      );
    });

    it('starts a new attempt when a different reset token arrives later', async () => {
      mockSearchParams = { token: 'first-token-111' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      // Different token arrives
      mockSearchParams = { token: 'second-token-222' };

      await act(async () => {
        activeComponent?.update(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      const passwordInput = activeComponent!.root.findByProps({ testID: 'reset-password-input' });
      const confirmInput = activeComponent!.root.findByProps({ testID: 'reset-confirm-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'reset-submit-button' });

      await act(async () => {
        passwordInput.props.onChangeText('BrandNewPassword123!');
        confirmInput.props.onChangeText('BrandNewPassword123!');
      });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ data: { message: 'Password reset successful' } }),
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/password-reset/confirm'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            token: 'second-token-222',
            password: 'BrandNewPassword123!',
          }),
        })
      );
    });

    it('pre-flight check returns 200: validates token and renders "Choose a new password" form (Decision 0026)', async () => {
      mockSearchParams = { token: 'valid-check-token-123' };
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ data: { valid: true } }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/password-reset/check'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ token: 'valid-check-token-123' }),
        })
      );

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Choose a new password');
      expect(json).toContain('Save new password');
    });

    it('pre-flight check returns 410: shows InvalidLink immediately and form is never rendered (Decision 0026)', async () => {
      mockSearchParams = { token: 'expired-or-used-token-410' };
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 410,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          error: { code: 'TOKEN_USED', message: 'This link is no longer valid' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/password-reset/check'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ token: 'expired-or-used-token-410' }),
        })
      );

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('This link is no longer valid');
      expect(json).toContain('This password reset link has expired or has already been used.');
      // The password form is never rendered
      expect(json).not.toContain('Choose a new password');
      expect(json).not.toContain('Save new password');
      const passwordInputs = activeComponent!.root.findAllByProps({ testID: 'reset-password-input' });
      expect(passwordInputs.length).toBe(0);
    });

    it('pre-flight check fails with network error: falls back to showing confirm form (Decision 0026)', async () => {
      mockSearchParams = { token: 'offline-check-token' };
      mockFetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/password-reset/check'),
        expect.anything()
      );

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Choose a new password');
      expect(json).toContain('Save new password');
      const submitBtn = activeComponent!.root.findByProps({ testID: 'reset-submit-button' });
      expect(submitBtn).toBeDefined();
    });

    it('pre-flight check fails with 404 (older server): falls back to showing confirm form (Decision 0026)', async () => {
      mockSearchParams = { token: 'old-server-token' };
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 404,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({
          error: { code: 'NOT_FOUND', message: 'Not found' },
        }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/password-reset/check'),
        expect.anything()
      );

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Choose a new password');
      expect(json).toContain('Save new password');
    });

    it('screen remounts during or after check: does not call check again (Decision 0026)', async () => {
      mockSearchParams = { token: 'remount-token-check-123' };
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ data: { valid: true } }),
      });

      // 1. Initial mount
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);

      // 2. Unmount component
      await act(async () => {
        activeComponent?.unmount();
        activeComponent = undefined;
      });

      // 3. Remount screen without token param (simulating post-strip route)
      mockSearchParams = {};
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      // Assert check route was NOT called again on remount
      expect(mockFetch).toHaveBeenCalledTimes(1);
      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Choose a new password');
    });

    it('new token arriving calls check again for the new token (Decision 0026)', async () => {
      mockSearchParams = { token: 'first-check-token-aaa' };
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ data: { valid: true } }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/password-reset/check'),
        expect.objectContaining({
          body: JSON.stringify({ token: 'first-check-token-aaa' }),
        })
      );
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Unmount and remount with a brand new token
      await act(async () => {
        activeComponent?.unmount();
        activeComponent = undefined;
      });

      mockSearchParams = { token: 'second-check-token-bbb' };
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ data: { valid: true } }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      // Must have called check again with second token
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(mockFetch).toHaveBeenLastCalledWith(
        expect.stringContaining('/api/v1/auth/password-reset/check'),
        expect.objectContaining({
          body: JSON.stringify({ token: 'second-check-token-bbb' }),
        })
      );
    });

    it('renders single back control across auth screens without duplicate in-screen headers (Decision 0027 & 0028)', async () => {
      // Login: root screen, NO TopAppBar and NO back arrow
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });
      let topAppBars = activeComponent!.root.findAllByType(TopAppBar);
      expect(topAppBars).toHaveLength(0);

      // Signup: in-screen TopAppBar has onNav (back arrow), but NO title ("Rota" text removed)
      await act(async () => {
        activeComponent?.unmount();
        activeComponent = renderer.create(
          <ThemeProvider>
            <SignUpScreen />
          </ThemeProvider>
        );
      });
      topAppBars = activeComponent!.root.findAllByType(TopAppBar);
      expect(topAppBars).toHaveLength(1);
      expect(topAppBars[0].props.title).toBeUndefined();
      expect(topAppBars[0].props.onNav).toBeDefined();
      let json = JSON.stringify(activeComponent!.toJSON());
      expect(json).not.toContain('"Rota"');

      // CheckEmail: in-screen TopAppBar has onNav (back arrow), but NO title ("Rota" text removed)
      await act(async () => {
        activeComponent?.unmount();
        activeComponent = renderer.create(
          <ThemeProvider>
            <CheckEmailScreen />
          </ThemeProvider>
        );
      });
      topAppBars = activeComponent!.root.findAllByType(TopAppBar);
      expect(topAppBars).toHaveLength(1);
      expect(topAppBars[0].props.title).toBeUndefined();
      expect(topAppBars[0].props.onNav).toBeDefined();
      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).not.toContain('"Rota"');

      // VerifyEmailNeeded: in-screen TopAppBar has onNav (back arrow), but NO title ("Rota" text removed)
      await act(async () => {
        activeComponent?.unmount();
        activeComponent = renderer.create(
          <ThemeProvider>
            <VerifyEmailNeededScreen />
          </ThemeProvider>
        );
      });
      topAppBars = activeComponent!.root.findAllByType(TopAppBar);
      expect(topAppBars).toHaveLength(1);
      expect(topAppBars[0].props.title).toBeUndefined();
      expect(topAppBars[0].props.onNav).toBeDefined();
      json = JSON.stringify(activeComponent!.toJSON());
      expect(json).not.toContain('"Rota"');

      // Reset: in-screen TopAppBar with arrow only (Decision 0028)
      await act(async () => {
        activeComponent?.unmount();
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });
      topAppBars = activeComponent!.root.findAllByType(TopAppBar);
      expect(topAppBars).toHaveLength(1);
      expect(topAppBars[0].props.title).toBeUndefined();
      expect(topAppBars[0].props.onNav).toBeDefined();

      // Magic: in-screen TopAppBar with arrow only (Decision 0028)
      await act(async () => {
        activeComponent?.unmount();
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });
      topAppBars = activeComponent!.root.findAllByType(TopAppBar);
      expect(topAppBars).toHaveLength(1);
      expect(topAppBars[0].props.title).toBeUndefined();
      expect(topAppBars[0].props.onNav).toBeDefined();
    });

    it('reset back control falls back to /login when there is no history (Decision 0028)', async () => {
      // 1. With navigation history -> router.back()
      mockRouter.canGoBack.mockReturnValue(true);
      mockRouter.back.mockClear();
      mockRouter.replace.mockClear();

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <ResetScreen />
          </ThemeProvider>
        );
      });

      const topAppBars = activeComponent!.root.findAllByType(TopAppBar);
      expect(topAppBars).toHaveLength(1);
      const backButton = topAppBars[0].findByProps({ testID: 'top-app-bar-back-button' });
      expect(backButton).toBeDefined();

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).not.toContain('"Password Reset"');
      expect(json).not.toContain('"Rota"');

      await act(async () => {
        topAppBars[0].props.onNav!();
      });
      expect(mockRouter.back).toHaveBeenCalled();
      expect(mockRouter.replace).not.toHaveBeenCalled();

      // 2. Without navigation history (cold start from emailed link) -> router.replace('/login')
      mockRouter.canGoBack.mockReturnValue(false);
      mockRouter.back.mockClear();
      mockRouter.replace.mockClear();

      await act(async () => {
        topAppBars[0].props.onNav!();
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/login');
      expect(mockRouter.back).not.toHaveBeenCalled();

      // 3. Without navigation history and signedIn -> router.replace('/home') (Decision 0031)
      await act(async () => {
        useAuthStore.setState({
          status: 'signedIn',
          user: { id: 'usr_signed_in', email: 'user@example.com' },
          accessToken: 'token',
        });
      });
      mockRouter.replace.mockClear();

      await act(async () => {
        topAppBars[0].props.onNav!();
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
    });

    it('magic back control falls back to /login when there is no history (Decision 0028 & 0031)', async () => {
      await act(async () => {
        clearMagicAttempt();
        useAuthStore.setState({ status: 'signedOut', user: null, accessToken: null });
      });

      // 1. With navigation history -> router.back()
      mockSearchParams = { token: 'sample-magic-token-xyz' };
      mockRouter.canGoBack.mockReturnValue(true);

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 410,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ error: { code: 'TOKEN_USED', message: 'Used' } }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <MagicScreen />
          </ThemeProvider>
        );
      });

      const topAppBars = activeComponent!.root.findAllByType(TopAppBar);
      expect(topAppBars).toHaveLength(1);
      const backButton = topAppBars[0].findByProps({ testID: 'top-app-bar-back-button' });
      expect(backButton).toBeDefined();

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).not.toContain('"Magic Link"');
      expect(json).not.toContain('"Rota"');

      mockRouter.back.mockClear();
      mockRouter.replace.mockClear();

      await act(async () => {
        topAppBars[0].props.onNav!();
      });
      expect(mockRouter.back).toHaveBeenCalled();
      expect(mockRouter.replace).not.toHaveBeenCalled();

      // 2. Without navigation history (cold start from emailed link) -> router.replace('/login')
      mockRouter.canGoBack.mockReturnValue(false);
      mockRouter.back.mockClear();
      mockRouter.replace.mockClear();

      await act(async () => {
        topAppBars[0].props.onNav!();
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/login');
      expect(mockRouter.back).not.toHaveBeenCalled();

      // 3. Without navigation history and signedIn -> router.replace('/home') (Decision 0031)
      await act(async () => {
        useAuthStore.setState({
          status: 'signedIn',
          user: { id: 'usr_signed_in_magic', email: 'magicuser@example.com' },
          accessToken: 'token',
        });
      });
      mockRouter.replace.mockClear();

      await act(async () => {
        topAppBars[0].props.onNav!();
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
    });
  });

  describe('9. NotFoundScreen (+not-found)', () => {
    it('redirects unknown path cleanly to "/" root gate without crashing (Scenario H & Decision 0031)', async () => {
      mockRouter.replace.mockClear();

      await act(async () => {
        activeComponent = renderer.create(<NotFoundScreen />);
      });

      expect(mockRouter.replace).toHaveBeenCalledWith('/');
    });
  });
});
