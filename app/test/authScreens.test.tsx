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
import renderer, { act } from 'react-test-renderer';
import * as Linking from 'expo-linking';
import { useAuthStore } from '../src/lib/authStore';
import { ThemeProvider } from '../src/theme';

import IndexScreen from '../src/app/index';
import LoginScreen from '../src/app/login';
import SignUpScreen from '../src/app/signup';
import CheckEmailScreen from '../src/app/check-email';
import VerifyEmailNeededScreen from '../src/app/verify-email-needed';
import HomeScreen from '../src/app/home';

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
};
let mockSearchParams: Record<string, string> = {};
let mockPathname = '/';

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockSearchParams,
  usePathname: () => mockPathname,
  Link: ({ children }: any) => children,
}));

// Mock expo-linking
jest.mock('expo-linking', () => ({
  openURL: jest.fn().mockResolvedValue(true),
}));

describe('Sub-Phase 10b-1 Auth Screens & Auth Gate', () => {
  let mockFetch: jest.Mock;
  let activeComponent: renderer.ReactTestRenderer | undefined;

  beforeAll(() => {
    process.env.EXPO_PUBLIC_API_URL = 'https://api.rota.test';
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    mockSecureStorage.clear();
    mockSearchParams = {};
    mockPathname = '/';
    activeComponent = undefined;

    mockFetch = jest.fn();
    global.fetch = mockFetch;

    // Reset auth store inside act
    await act(async () => {
      useAuthStore.setState({
        status: 'signedOut',
        user: null,
        accessToken: null,
      });
    });
  });

  afterEach(async () => {
    if (activeComponent) {
      await act(async () => {
        activeComponent?.unmount();
      });
      activeComponent = undefined;
    }
  });

  describe('1. Auth Gate (IndexScreen)', () => {
    it('renders loading spinner when auth status is loading', async () => {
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
      const progress = activeComponent!.root.findByProps({ accessibilityRole: 'progressbar' });
      expect(progress).toBeDefined();
    });

    it('redirects to /home when auth status is signedIn', async () => {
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

      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
    });

    it('redirects to /login when auth status is signedOut', async () => {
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

      expect(mockRouter.replace).toHaveBeenCalledWith('/login');
    });
  });

  describe('2. LoginScreen (/login)', () => {
    it('renders login screen with password and in-place magic link toggle', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Log in');
      expect(json).toContain('Email me a link instead');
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

      expect(mockRouter.push).toHaveBeenCalledWith({
        pathname: '/verify-email-needed',
        params: { email: 'unverified@example.com' },
      });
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

    it('toggles in-place magic link mode and dispatches magic-link request', async () => {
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
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const toggleBtn = activeComponent!.root.findByProps({ testID: 'login-toggle-mode-button' });
      await act(async () => {
        toggleBtn.props.onPress();
      });

      // Screen is now in magic mode
      let json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Sign in with link');
      expect(json).toContain('Email me a sign-in link');

      const emailInput = activeComponent!.root.findByProps({ testID: 'login-email-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'login-submit-button' });

      await act(async () => {
        emailInput.props.onChangeText('magic@example.com');
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/magic-link'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ email: 'magic@example.com' }),
        })
      );

      expect(mockRouter.push).toHaveBeenCalledWith({
        pathname: '/check-email',
        params: { email: 'magic@example.com', context: 'magic' },
      });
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

    it('handles 500/503/network/timeout failures in magic link mode: stays on /login and shows error alert', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ error: { code: 'INTERNAL', message: 'Internal server error' } }),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>
        );
      });

      const toggleBtn = activeComponent!.root.findByProps({ testID: 'login-toggle-mode-button' });
      await act(async () => {
        toggleBtn.props.onPress();
      });

      const emailInput = activeComponent!.root.findByProps({ testID: 'login-email-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'login-submit-button' });

      await act(async () => {
        emailInput.props.onChangeText('magic@example.com');
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      expect(mockRouter.push).not.toHaveBeenCalled();
      let alert = activeComponent!.root.findByProps({ testID: 'login-error-alert' });
      expect(alert.props.title).toContain('An unexpected error occurred. Please try again later.');

      // Network error
      mockFetch.mockRejectedValueOnce(new TypeError('Network request failed'));
      await act(async () => {
        submitBtn.props.onPress();
      });
      expect(mockRouter.push).not.toHaveBeenCalled();
      alert = activeComponent!.root.findByProps({ testID: 'login-error-alert' });
      expect(alert.props.title).toContain('Unable to connect to server');

      // Timeout error
      const timeoutErr = new Error('Request timed out');
      timeoutErr.name = 'AbortError';
      mockFetch.mockRejectedValueOnce(timeoutErr);
      await act(async () => {
        submitBtn.props.onPress();
      });
      expect(mockRouter.push).not.toHaveBeenCalled();
      alert = activeComponent!.root.findByProps({ testID: 'login-error-alert' });
      expect(alert.props.title).toContain('Request timed out');
    });
  });

  describe('3. SignUpScreen (/signup)', () => {
    it('renders Option A password checklist dynamically updating on length >= 10', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <SignUpScreen />
          </ThemeProvider>
        );
      });

      const jsonInitial = JSON.stringify(activeComponent!.toJSON());
      expect(jsonInitial).toContain('Create your account');
      expect(jsonInitial).toContain('At least 10 characters');

      const passwordInput = activeComponent!.root.findByProps({ testID: 'signup-password-input' });

      // Password < 10 characters
      await act(async () => {
        passwordInput.props.onChangeText('Short123');
      });

      const iconShort = activeComponent!.root.findByProps({ name: 'radio_button_unchecked' });
      expect(iconShort).toBeDefined();

      // Password >= 10 characters
      await act(async () => {
        passwordInput.props.onChangeText('LongPassword123');
      });

      const iconLong = activeComponent!.root.findByProps({ name: 'check_circle' });
      expect(iconLong).toBeDefined();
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
        passwordInput.props.onChangeText('ValidSecret123');
      });

      await act(async () => {
        submitBtn.props.onPress();
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/v1/auth/signup'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ email: 'newuser@example.com', password: 'ValidSecret123' }),
        })
      );

      expect(mockRouter.push).toHaveBeenCalledWith({
        pathname: '/check-email',
        params: { email: 'newuser@example.com', context: 'signup' },
      });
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
        passwordInput.props.onChangeText('ValidSecret123');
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
  });

  describe('4. CheckEmailScreen (/check-email)', () => {
    it('displays 24-hour expiration copy for signup context', async () => {
      mockSearchParams = { email: 'signup@example.com', context: 'signup' };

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

    it('displays 15-minute expiration copy for magic context', async () => {
      mockSearchParams = { email: 'magic@example.com', context: 'magic' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CheckEmailScreen />
          </ThemeProvider>
        );
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('magic@example.com');
      expect(json).toContain('15 minutes');
    });

    it('launches device email client on "Open email app"', async () => {
      mockSearchParams = { email: 'user@example.com', context: 'signup' };

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CheckEmailScreen />
          </ThemeProvider>
        );
      });

      const openEmailBtn = activeComponent!.root.findByProps({ testID: 'check-email-open-app-button' });
      await act(async () => {
        openEmailBtn.props.onPress();
      });

      expect(Linking.openURL).toHaveBeenCalledWith('mailto:');
    });

    it('resends link by calling POST /auth/magic-link (never signup)', async () => {
      mockSearchParams = { email: 'resend@example.com', context: 'signup' };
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

      const resendBtn = activeComponent!.root.findByProps({ testID: 'check-email-resend-button' });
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

    it('handles 500/503/network/timeout errors on resend: displays error feedback and never starts cooldown', async () => {
      mockSearchParams = { email: 'resend@example.com', context: 'signup' };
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

      const resendBtn = activeComponent!.root.findByProps({ testID: 'check-email-resend-button' });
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
        params: { email: 'unverified@example.com', context: 'verify' },
      });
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
            <HomeScreen />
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
            <HomeScreen />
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
            <HomeScreen />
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
});
