/**
 * ROTA — Phase 16b: Invite Preview, Accept, Pending Invite Storage & Gate Tests
 * Covers:
 * - Pending invite persistence in expo-secure-store (never AsyncStorage) & 7-day expiry
 * - Clear conditions (accept, 410 after /me refetch, "Not now", Settings logout/logout-all, >7 days)
 * - Preserve conditions ("Sign out and switch account", 429/503/network, 403 EMAIL_NOT_VERIFIED, 401)
 * - Deep link validation (missing/malformed quiet redirects, immediate param stripping, cold start & warm replacement)
 * - Signed-out preview ("You're invited", Role badge, "Create account", "Sign in", "Not now", 410/429/503/network)
 * - Prefilled & locked email on /signup and /login ("This invite is for this email address.")
 * - Root gate ordering (/invite before /create-team, /home, /login, /onboarding) & post-login / post-magic redirects
 * - Signed-in accept flow (autoAccept vs confirm "Join {teamName}?", double-tap lock, success toast on TeamScreen)
 * - Signed-in error states (410 /me refetch rule, 403 FORBIDDEN wrong account w/o leaks, 403 EMAIL_NOT_VERIFIED, 401 quiet, 429/503/network)
 * - Font scaling (>= 1.3), tap targets (>= 48dp), and copy constraints (no sentence starting with "I")
 */

import React from 'react';
import { BackHandler, Dimensions, StyleSheet, TextInput } from 'react-native';
import * as ReactNative from 'react-native';
import renderer, { act } from 'react-test-renderer';
import * as SecureStore from 'expo-secure-store';
import { ThemeProvider, darkColors, lightColors } from '../src/theme';
import { apiClient, ApiError } from '../src/lib/apiClient';
import { useAuthStore } from '../src/lib/authStore';
import { queryClient } from '../src/lib/queryClient';
import { clearMagicAttempt } from '../src/lib/magicAttemptStore';
import { clearPendingEmail, getPendingEmail } from '../src/lib/pendingEmailStore';
import { ROTA_ONBOARDING_SEEN_KEY } from '../src/lib/onboardingStore';
import { clearToast, useToastStore } from '../src/lib/toastStore';
import {
  PENDING_INVITE_MAX_AGE_MS,
  ROTA_PENDING_INVITE_KEY,
  hasActivePendingInvite,
  hydratePendingInvite,
  isPendingInviteExpired,
  savePendingInvite,
  setPendingInviteAutoAccept,
  setPendingInvitePreview,
  usePendingInviteStore,
} from '../src/lib/pendingInviteStore';
import { ME_QUERY_KEY, type MeData, type TeamMember } from '../src/lib/teams';
import { EmptyState } from '../src/components/feedback/EmptyState';
import { InvalidLink } from '../src/components/auth/InvalidLink';
import InviteScreen from '../src/app/invite';
import IndexScreen from '../src/app/index';
import SignUpScreen from '../src/app/signup';
import LoginScreen from '../src/app/login';
import MagicScreen from '../src/app/magic';
import CreateTeamScreen from '../src/app/create-team';
import SettingsScreen from '../src/app/home/settings';
import TeamScreen from '../src/app/home/team';
import RootLayout from '../src/app/_layout';
import { STATUS, StatusBadge } from '../src/components/rota/scheduling/StatusBadge';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => false),
  setParams: jest.fn((nextParams: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(nextParams)) {
      if (v === undefined) {
        delete mockSearchParams[k];
      } else {
        mockSearchParams[k] = v;
      }
    }
  }),
};

let mockSearchParams: Record<string, unknown> = {};
let mockPathname = '/invite';

jest.mock('expo-router', () => {
  const mockReact = jest.requireActual<typeof import('react')>('react');
  function MockStack({ children }: { children?: React.ReactNode }) {
    return children ?? null;
  }
  function MockScreen() {
    return null;
  }
  MockStack.Screen = MockScreen;

  function MockRedirect({ href }: { href: string }) {
    return mockReact.createElement('Redirect', { href });
  }

  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => mockSearchParams,
    usePathname: () => mockPathname,
    Stack: MockStack,
    Redirect: MockRedirect,
  };
});

jest.mock('expo-font', () => ({
  useFonts: () => [true, null],
}));

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn().mockResolvedValue(true),
  hideAsync: jest.fn().mockResolvedValue(true),
}));

jest.mock('expo-notifications', () => ({
  getLastNotificationResponseAsync: jest.fn().mockResolvedValue(null),
}));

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

const VALID_INVITE_TOKEN = 'inv_tok_43chars_abcdefghijklmnopqrstu012345';

function collectText(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  if (typeof node === 'object') {
    const rec = node as { children?: unknown[] };
    if (Array.isArray(rec.children)) {
      return rec.children.map(collectText).join(' ');
    }
  }
  return '';
}

function buildMe(
  userId: string,
  email: string,
  memberships: { teamId: string; teamName: string; role: 'OWNER' | 'MANAGER' | 'STAFF' }[],
): MeData {
  return {
    user: {
      id: userId,
      email,
      emailVerifiedAt: '2026-11-30T10:00:00.000Z',
      createdAt: '2026-11-30T10:00:00.000Z',
    },
    memberships: memberships.map((m, idx) => ({
      id: `mem_${idx}_${userId}`,
      teamId: m.teamId,
      role: m.role,
      createdAt: '2026-11-30T12:00:00.000Z',
      team: {
        id: m.teamId,
        name: m.teamName,
        timeZone: 'Europe/London',
        status: 'ACTIVE',
        createdAt: '2026-11-30T12:00:00.000Z',
      },
    })),
  };
}

describe('Phase 16b: Accept Invite Flow (App Only)', () => {
  let activeComponent: renderer.ReactTestRenderer | undefined;
  const originalDefaultOptions = queryClient.getDefaultOptions();

  beforeAll(() => {
    process.env.EXPO_PUBLIC_API_URL = 'https://api.rota.test';
    queryClient.setDefaultOptions({
      ...originalDefaultOptions,
      queries: {
        ...originalDefaultOptions.queries,
        retry: false,
        gcTime: 0,
      },
      mutations: {
        ...originalDefaultOptions.mutations,
        retry: false,
        gcTime: 0,
      },
    });
  });

  afterAll(() => {
    queryClient.setDefaultOptions(originalDefaultOptions);
  });

  async function settle() {
    for (let i = 0; i < 4; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
    }
  }

  async function renderWithTheme(element: React.ReactElement) {
    await act(async () => {
      activeComponent = renderer.create(<ThemeProvider>{element}</ThemeProvider>);
    });
    await settle();
    return activeComponent!;
  }

  beforeEach(async () => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
    mockSecureStorage.clear();
    mockSearchParams = {};
    mockPathname = '/invite';
    queryClient.clear();
    clearMagicAttempt();
    clearPendingEmail();
    clearToast();

    await act(async () => {
      usePendingInviteStore.setState({
        token: null,
        preview: null,
        savedAt: null,
        autoAccept: false,
        hydrated: false,
      });
      useAuthStore.setState({
        status: 'signedOut',
        user: null,
        accessToken: null,
        activeTeamId: null,
      });
    });

    Dimensions.set({
      window: { width: 360, height: 800, scale: 1, fontScale: 1 },
      screen: { width: 360, height: 800, scale: 1, fontScale: 1 },
    });
    jest.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({
      width: 360,
      height: 800,
      scale: 1,
      fontScale: 1,
    });
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation(() => ({
      remove: jest.fn(),
    }));
  });

  afterEach(async () => {
    if (activeComponent) {
      await act(async () => {
        activeComponent?.unmount();
      });
      activeComponent = undefined;
    }
    queryClient.clear();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('1. Pending Invite Store, SecureStore & 7-Day Expiry', () => {
    it('persists invite payload in expo-secure-store and hydrates it accurately', async () => {
      const now = 1_700_000_000_000;
      await savePendingInvite(VALID_INVITE_TOKEN, now);
      await setPendingInvitePreview({
        email: 'staff@example.com',
        role: 'STAFF',
        teamName: 'Harbour Street Cafe',
      });
      await setPendingInviteAutoAccept(true);

      expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
        ROTA_PENDING_INVITE_KEY,
        expect.any(String),
      );
      expect(mockSecureStorage.has(ROTA_PENDING_INVITE_KEY)).toBe(true);

      // Simulate cold restart by resetting Zustand in-memory state
      usePendingInviteStore.setState({
        token: null,
        preview: null,
        savedAt: null,
        autoAccept: false,
        hydrated: false,
      });

      await hydratePendingInvite(now + 1000);
      const state = usePendingInviteStore.getState();
      expect(state.hydrated).toBe(true);
      expect(state.token).toBe(VALID_INVITE_TOKEN);
      expect(state.preview).toEqual({
        email: 'staff@example.com',
        role: 'STAFF',
        teamName: 'Harbour Street Cafe',
      });
      expect(state.autoAccept).toBe(true);
      expect(hasActivePendingInvite(now + 1000)).toBe(true);
    });

    it('clears pending invite older than 7 days during hydrate', async () => {
      const savedAt = 1_700_000_000_000;
      await savePendingInvite(VALID_INVITE_TOKEN, savedAt);

      expect(isPendingInviteExpired(savedAt, savedAt + PENDING_INVITE_MAX_AGE_MS)).toBe(false);
      expect(isPendingInviteExpired(savedAt, savedAt + PENDING_INVITE_MAX_AGE_MS + 1)).toBe(true);

      // Reset Zustand memory and hydrate after 7 days + 1ms
      usePendingInviteStore.setState({
        token: null,
        preview: null,
        savedAt: null,
        autoAccept: false,
        hydrated: false,
      });

      await hydratePendingInvite(savedAt + PENDING_INVITE_MAX_AGE_MS + 1);
      expect(usePendingInviteStore.getState().token).toBeNull();
      expect(mockSecureStorage.has(ROTA_PENDING_INVITE_KEY)).toBe(false);
      expect(hasActivePendingInvite(savedAt + PENDING_INVITE_MAX_AGE_MS + 1)).toBe(false);
    });

    it('fails safely if SecureStore contains corrupted JSON or invalid token shape', async () => {
      mockSecureStorage.set(ROTA_PENDING_INVITE_KEY, '{corrupted');
      await hydratePendingInvite();
      expect(usePendingInviteStore.getState().token).toBeNull();
      expect(usePendingInviteStore.getState().hydrated).toBe(true);
      expect(mockSecureStorage.has(ROTA_PENDING_INVITE_KEY)).toBe(false);
    });

    it('clears pending invite on Settings Sign out and Sign out everywhere, but keeps it when preservePendingInvite is true', async () => {
      await savePendingInvite(VALID_INVITE_TOKEN);
      useAuthStore.setState({
        status: 'signedIn',
        user: { id: 'u_1', email: 'wrong@example.com' },
        accessToken: 'acc_1',
      });
      jest.spyOn(apiClient, 'get').mockResolvedValue(
        buildMe('u_1', 'wrong@example.com', [{ teamId: 't_1', teamName: 'Alpha', role: 'STAFF' }]),
      );
      jest.spyOn(apiClient, 'post').mockResolvedValue({ message: 'Logged out' });

      // Preserve when explicitly switching accounts
      await useAuthStore.getState().logout({ preservePendingInvite: true });
      expect(usePendingInviteStore.getState().token).toBe(VALID_INVITE_TOKEN);
      expect(mockSecureStorage.has(ROTA_PENDING_INVITE_KEY)).toBe(true);

      // Clear on Settings "Sign out"
      await act(async () => {
        useAuthStore.setState({
          status: 'signedIn',
          user: { id: 'u_1', email: 'wrong@example.com' },
          accessToken: 'acc_1',
        });
      });
      await renderWithTheme(<SettingsScreen />);
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'home-logout-button' }).props.onPress();
      });
      expect(usePendingInviteStore.getState().token).toBeNull();
      expect(mockSecureStorage.has(ROTA_PENDING_INVITE_KEY)).toBe(false);

      // Clear on Settings "Sign out everywhere"
      await act(async () => {
        activeComponent?.unmount();
        await savePendingInvite(VALID_INVITE_TOKEN);
        useAuthStore.setState({
          status: 'signedIn',
          user: { id: 'u_1', email: 'wrong@example.com' },
          accessToken: 'acc_1',
        });
      });
      await renderWithTheme(<SettingsScreen />);
      await act(async () => {
        await activeComponent!.root
          .findByProps({ testID: 'home-logout-all-button' })
          .props.onPress();
      });
      expect(usePendingInviteStore.getState().token).toBeNull();
      expect(mockSecureStorage.has(ROTA_PENDING_INVITE_KEY)).toBe(false);
    });
  });

  describe('2. Deep Link Param Validation, Privacy & Signed-Out Preview', () => {
    it('routes missing or malformed tokens quietly without calling the server', async () => {
      const postSpy = jest.spyOn(apiClient, 'post');

      // 1. Missing token while signed out -> /login
      mockSearchParams = {};
      await renderWithTheme(<InviteScreen />);
      expect(postSpy).not.toHaveBeenCalled();
      expect(mockRouter.replace).toHaveBeenCalledWith('/login');

      // 2. Malformed token while signed in -> strips param & routes /home quietly
      jest.clearAllMocks();
      await act(async () => {
        activeComponent?.unmount();
        useAuthStore.setState({
          status: 'signedIn',
          user: { id: 'u_1', email: 'u1@example.com' },
          accessToken: 'acc_1',
        });
      });
      mockSearchParams = { token: 'bad!token$value' };
      await renderWithTheme(<InviteScreen />);
      expect(mockRouter.setParams).toHaveBeenCalledWith({ token: undefined });
      expect(postSpy).not.toHaveBeenCalled();
      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
    });

    it('keeps /invite accessible in RootLayout while signed out', async () => {
      mockPathname = '/invite';
      useAuthStore.setState({ status: 'signedOut', user: null, accessToken: null });
      await renderWithTheme(<RootLayout />);
      expect(mockRouter.replace).not.toHaveBeenCalledWith('/login');
    });

    it('strips token from route params, never logs or renders token, and displays signed-out preview with large touch targets', async () => {
      const logSpy = jest.spyOn(console, 'log');
      const warnSpy = jest.spyOn(console, 'warn');
      const errSpy = jest.spyOn(console, 'error');

      const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
        email: 'newstaff@example.com',
        role: 'STAFF',
        teamName: 'Harbour Street Cafe',
      });

      mockSearchParams = { token: VALID_INVITE_TOKEN };
      await renderWithTheme(<InviteScreen />);

      expect(mockRouter.setParams).toHaveBeenCalledWith({ token: undefined });
      expect(postSpy).toHaveBeenCalledWith(
        '/api/v1/invites/preview',
        { token: VALID_INVITE_TOKEN },
        { skipAuth: true },
      );

      const rendered = collectText(activeComponent!.toJSON());
      expect(rendered).toContain("You're invited");
      expect(rendered).toContain('Join Harbour Street Cafe as Staff.');
      expect(rendered).toContain('Invite for newstaff@example.com');
      expect(rendered).toContain('Create account');
      expect(rendered).toContain('Sign in');
      expect(rendered).toContain('Not now');
      expect(rendered).not.toContain(VALID_INVITE_TOKEN);
      expect(mockSecureStorage.has(ROTA_PENDING_INVITE_KEY)).toBe(true);

      // Copy sentence rule: no sentence starts with first-person "I"
      const sentences = [
        "You're invited",
        'Join Harbour Street Cafe as Staff.',
        'Invite for newstaff@example.com',
        'Create account',
        'Sign in',
        'Not now',
      ];
      for (const s of sentences) {
        expect(/^I(\s|['’])/.test(s)).toBe(false);
      }

      // Check 48dp+ touch target size (size="large" buttons use 56dp height on inner Pressable)
      for (const id of [
        'invite-create-account-button',
        'invite-sign-in-button',
        'invite-not-now-button',
      ]) {
        const wrapper = activeComponent!.root.findByProps({ testID: id });
        const pressable = wrapper.findByProps({ accessibilityRole: 'button' });
        const flat = StyleSheet.flatten(
          typeof pressable.props.style === 'function'
            ? pressable.props.style({ pressed: false })
            : pressable.props.style,
        );
        expect(flat.height).toBeGreaterThanOrEqual(48);
      }

      // Token never logged
      const allLogs = [
        ...logSpy.mock.calls.flat(),
        ...warnSpy.mock.calls.flat(),
        ...errSpy.mock.calls.flat(),
      ]
        .map((v) => JSON.stringify(v))
        .join(' ');
      expect(allLogs).not.toContain(VALID_INVITE_TOKEN);
    });

    it('survives large Android font scaling (>= 1.3) cleanly', async () => {
      jest.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({
        width: 360,
        height: 800,
        scale: 1,
        fontScale: 1.5,
      });
      await savePendingInvite(VALID_INVITE_TOKEN);
      await setPendingInvitePreview({
        email: 'very.long.invited.person@harbourstreetcafe.example.com',
        role: 'MANAGER',
        teamName: 'Harbour Street Cafe Extended Waterfront Kitchen',
      });

      await renderWithTheme(<InviteScreen />);
      const rendered = collectText(activeComponent!.toJSON());
      expect(rendered).toContain(
        'Join Harbour Street Cafe Extended Waterfront Kitchen as Manager.',
      );
      expect(rendered).toContain('Invite for very.long.invited.person@harbourstreetcafe.example.com');
    });

    it('sets autoAccept and routes to /signup or /login, and clears on "Not now"', async () => {
      jest.spyOn(apiClient, 'post').mockResolvedValue({
        email: 'newstaff@example.com',
        role: 'STAFF',
        teamName: 'Harbour Street Cafe',
      });
      mockSearchParams = { token: VALID_INVITE_TOKEN };
      await renderWithTheme(<InviteScreen />);

      // 1. Tap Create account -> autoAccept persisted & routes to /signup
      await act(async () => {
        await activeComponent!.root
          .findByProps({ testID: 'invite-create-account-button' })
          .props.onPress();
      });
      expect(usePendingInviteStore.getState().autoAccept).toBe(true);
      expect(mockRouter.push).toHaveBeenCalledWith('/signup');

      // 2. Tap Sign in -> autoAccept persisted & routes to /login
      await act(async () => {
        await setPendingInviteAutoAccept(false);
      });
      await act(async () => {
        await activeComponent!.root
          .findByProps({ testID: 'invite-sign-in-button' })
          .props.onPress();
      });
      expect(usePendingInviteStore.getState().autoAccept).toBe(true);
      expect(mockRouter.push).toHaveBeenCalledWith('/login');

      // 3. Tap Not now -> clears pending invite & routes cleanly
      mockSecureStorage.set(ROTA_ONBOARDING_SEEN_KEY, 'true');
      await act(async () => {
        await activeComponent!.root
          .findByProps({ testID: 'invite-not-now-button' })
          .props.onPress();
      });
      expect(usePendingInviteStore.getState().token).toBeNull();
      expect(mockSecureStorage.has(ROTA_PENDING_INVITE_KEY)).toBe(false);
      expect(mockRouter.replace).toHaveBeenCalledWith('/login');
    });

    it('handles signed-out preview errors: 410 clears invite; 429/503/network preserve invite and retry', async () => {
      mockSearchParams = { token: VALID_INVITE_TOKEN };
      const postSpy = jest
        .spyOn(apiClient, 'post')
        .mockRejectedValueOnce(
          new ApiError({
            code: 'RATE_LIMITED',
            status: 429,
            message: 'Too many requests',
            retryAfter: 30,
          }),
        )
        .mockRejectedValueOnce(
          new ApiError({
            code: 'INTERNAL',
            status: 503,
            message: 'Service temporarily unavailable',
          }),
        )
        .mockRejectedValueOnce(new Error('Network offline'))
        .mockRejectedValueOnce(
          new ApiError({
            code: 'TOKEN_USED',
            status: 410,
            message: 'This link is no longer valid',
          }),
        );

      jest.useFakeTimers();
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <InviteScreen />
          </ThemeProvider>,
        );
      });
      for (let i = 0; i < 6; i++) {
        await act(async () => {
          await Promise.resolve();
        });
      }

      // 429 preserves pending invite & disables Retry during cooldown
      expect(usePendingInviteStore.getState().token).toBe(VALID_INVITE_TOKEN);
      expect(collectText(activeComponent!.toJSON())).toContain('Please wait 30 seconds');
      expect(
        activeComponent!.root.findByProps({ testID: 'invite-retry-button' }).props.disabled,
      ).toBe(true);

      // Advance 30s -> Retry enables -> hits 503
      for (let i = 0; i < 30; i++) {
        await act(async () => {
          jest.advanceTimersByTime(1000);
        });
      }
      expect(
        activeComponent!.root.findByProps({ testID: 'invite-retry-button' }).props.disabled,
      ).toBe(false);

      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'invite-retry-button' }).props.onPress();
        await Promise.resolve();
      });
      expect(usePendingInviteStore.getState().token).toBe(VALID_INVITE_TOKEN);
      expect(collectText(activeComponent!.toJSON())).toContain('Service temporarily unavailable');

      // Retry -> hits Network offline -> still preserves pending invite
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'invite-retry-button' }).props.onPress();
        await Promise.resolve();
      });
      expect(usePendingInviteStore.getState().token).toBe(VALID_INVITE_TOKEN);
      expect(collectText(activeComponent!.toJSON())).toContain('Unable to connect to server');

      // Retry -> hits 410 TOKEN_USED -> clears invite & renders dead-link screen
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'invite-retry-button' }).props.onPress();
        await Promise.resolve();
      });
      expect(postSpy).toHaveBeenCalledTimes(4);
      expect(usePendingInviteStore.getState().token).toBeNull();
      const signedOut410Text = collectText(activeComponent!.toJSON());
      expect(signedOut410Text).toContain('This link is no longer valid');
      expect(signedOut410Text).toContain(
        'This invite may have expired or been cancelled. Ask the team Owner to send you a new one.',
      );
      expect(signedOut410Text).toContain('Continue');
      const invalidComp = activeComponent!.root.findByType(InvalidLink);
      expect(StyleSheet.flatten(invalidComp.findByType(EmptyState).props.style).paddingHorizontal).toBe(0);
      expect(
        activeComponent!.root.findByProps({ testID: 'invite-invalid-link-action-button' }).props
          .fullWidth,
      ).toBe(true);
      expect(
        activeComponent!.root.findByProps({ testID: 'invite-invalid-link-action-button' }).props
          .children,
      ).toBe('Continue');
      expect(
        activeComponent!.root.findAllByProps({ testID: 'invite-invalid-link-secondary-button' }),
      ).toHaveLength(0);

      await act(async () => {
        activeComponent!.root
          .findByProps({ testID: 'invite-invalid-link-action-button' })
          .props.onPress();
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/login');
    });
  });

  describe('3. Auth Gate Ordering & Locked Email on Signup / Login', () => {
    it('routes signedOut and signedIn users with a pending invite to /invite before /create-team, /home, /login, or /onboarding', async () => {
      await savePendingInvite(VALID_INVITE_TOKEN);

      // 1. Signed out + onboarding unseen -> /invite (NOT /onboarding)
      jest.useFakeTimers();
      mockSecureStorage.delete(ROTA_ONBOARDING_SEEN_KEY);
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <IndexScreen />
          </ThemeProvider>,
        );
      });
      await act(async () => {
        await Promise.resolve();
      });
      act(() => {
        jest.advanceTimersByTime(600);
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/invite');

      // 2. Signed in with 0 teams -> /invite (NOT /create-team)
      jest.clearAllMocks();
      queryClient.setQueryData(
        ME_QUERY_KEY,
        buildMe('u_new', 'newstaff@example.com', []),
      );
      await act(async () => {
        activeComponent?.unmount();
        useAuthStore.setState({
          status: 'signedIn',
          user: { id: 'u_new', email: 'newstaff@example.com' },
          accessToken: 'acc_1',
        });
        activeComponent = renderer.create(
          <ThemeProvider>
            <IndexScreen />
          </ThemeProvider>,
        );
      });
      await act(async () => {
        await Promise.resolve();
      });
      act(() => {
        jest.advanceTimersByTime(600);
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/invite');
    });

    it('redirects /create-team away to /invite when a pending invite exists', async () => {
      await savePendingInvite(VALID_INVITE_TOKEN);
      useAuthStore.setState({
        status: 'signedIn',
        user: { id: 'u_new', email: 'newstaff@example.com' },
        accessToken: 'acc_1',
      });
      jest.spyOn(apiClient, 'get').mockResolvedValue(
        buildMe('u_new', 'newstaff@example.com', []),
      );

      await renderWithTheme(<CreateTeamScreen />);
      expect(mockRouter.replace).toHaveBeenCalledWith('/invite');
    });

    it('prefills and locks email on SignUpScreen and LoginScreen when pending invite preview exists', async () => {
      await savePendingInvite(VALID_INVITE_TOKEN);
      await setPendingInvitePreview({
        email: 'invited@example.com',
        role: 'STAFF',
        teamName: 'Harbour Street Cafe',
      });

      // 1. SignUpScreen
      await renderWithTheme(<SignUpScreen />);
      const signupEmail = activeComponent!.root.findByProps({ testID: 'signup-email-input' });
      expect(signupEmail.props.value).toBe('invited@example.com');
      expect(signupEmail.props.readOnly).toBe(true);
      expect(signupEmail.findByType(TextInput).props.editable).toBe(false);
      expect(collectText(activeComponent!.toJSON())).toContain(
        'This invite is for this email address.',
      );

      // Editing attempt cannot change locked email
      await act(async () => {
        signupEmail.props.onChangeText('attacker@example.com');
      });
      expect(
        activeComponent!.root.findByProps({ testID: 'signup-email-input' }).props.value,
      ).toBe('invited@example.com');

      const signupPass = activeComponent!.root.findByProps({ testID: 'signup-password-input' });
      const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
        message: 'Check your email',
      });
      await act(async () => {
        signupPass.props.onChangeText('ValidPassword123!');
      });
      await act(async () => {
        await activeComponent!.root
          .findByProps({ testID: 'signup-submit-button' })
          .props.onPress();
      });
      expect(postSpy).toHaveBeenCalledWith('/api/v1/auth/signup', {
        email: 'invited@example.com',
        password: 'ValidPassword123!',
      });

      // 2. LoginScreen
      await act(async () => {
        activeComponent?.unmount();
      });
      jest.clearAllMocks();
      await renderWithTheme(<LoginScreen />);
      const loginEmail = activeComponent!.root.findByProps({ testID: 'login-email-input' });
      expect(loginEmail.props.value).toBe('invited@example.com');
      expect(loginEmail.props.readOnly).toBe(true);
      expect(loginEmail.findByType(TextInput).props.editable).toBe(false);
      expect(collectText(activeComponent!.toJSON())).toContain(
        'This invite is for this email address.',
      );

      await act(async () => {
        loginEmail.props.onChangeText('attacker@example.com');
      });
      expect(
        activeComponent!.root.findByProps({ testID: 'login-email-input' }).props.value,
      ).toBe('invited@example.com');
    });
  });

  describe('4. End-to-End Signed-In Accept, Confirm, Toast & All Accept Errors', () => {
    it('completes magic verification after cold restart -> autoAccepts -> lands on TeamScreen with toast', async () => {
      // Simulate closed app killed while user went to email app: only SecureStore holds pending invite
      await savePendingInvite(VALID_INVITE_TOKEN);
      await setPendingInvitePreview({
        email: 'newstaff@example.com',
        role: 'STAFF',
        teamName: 'Harbour Street Cafe',
      });
      await setPendingInviteAutoAccept(true);

      usePendingInviteStore.setState({
        token: null,
        preview: null,
        savedAt: null,
        autoAccept: false,
        hydrated: false,
      });

      const magicToken = 'magic_verify_token_12345';
      mockSearchParams = { token: magicToken };

      jest.spyOn(apiClient, 'post').mockImplementation(async (endpoint: string) => {
        if (endpoint === '/api/v1/auth/magic-link/verify') {
          return {
            accessToken: 'acc_new',
            refreshToken: 'ref_new',
            user: { id: 'u_new', email: 'newstaff@example.com' },
          };
        }
        if (endpoint === '/api/v1/invites/accept') {
          return {
            membership: {
              id: 'mem_new',
              teamId: 'team_harbour',
              userId: 'u_new',
              role: 'STAFF',
              createdAt: '2026-12-01T00:00:00.000Z',
            },
            team: { id: 'team_harbour', name: 'Harbour Street Cafe' },
          };
        }
        throw new Error(`Unexpected POST ${endpoint}`);
      });

      // Step A: MagicScreen verifies email, hydrates pending invite from SecureStore, and routes to /invite
      await renderWithTheme(<MagicScreen />);
      expect(mockRouter.replace).toHaveBeenCalledWith('/invite');

      // Step B: InviteScreen auto-accepts, clears pending invite, sets activeTeamId, refetches /me, sets toast -> /home
      const meResponse = buildMe('u_new', 'newstaff@example.com', [
        { teamId: 'team_harbour', teamName: 'Harbour Street Cafe', role: 'STAFF' },
      ]);
      const membersResponse: TeamMember[] = [
        {
          id: 'mem_new',
          userId: 'u_new',
          role: 'STAFF',
          createdAt: '2026-12-01T00:00:00.000Z',
          user: { id: 'u_new', email: 'newstaff@example.com' },
        },
      ];
      const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint: string) => {
        if (endpoint === '/api/v1/me') return meResponse;
        if (endpoint === '/api/v1/teams/team_harbour/members') return membersResponse;
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      mockRouter.replace.mockClear();
      mockSearchParams = {};
      await act(async () => {
        activeComponent?.unmount();
      });
      await renderWithTheme(<InviteScreen />);

      expect(getSpy).toHaveBeenCalledWith('/api/v1/me');
      expect(usePendingInviteStore.getState().token).toBeNull();
      expect(mockSecureStorage.has(ROTA_PENDING_INVITE_KEY)).toBe(false);
      expect(useAuthStore.getState().activeTeamId).toBe('team_harbour');
      expect(useToastStore.getState().message).toBe('You joined Harbour Street Cafe.');
      expect(mockRouter.replace).toHaveBeenCalledWith('/home');

      // Step C: TeamScreen displays "You joined Harbour Street Cafe." snackbar
      await act(async () => {
        activeComponent?.unmount();
      });
      await renderWithTheme(<TeamScreen />);
      const snackbar = activeComponent!.root.findByProps({ testID: 'team-snackbar' });
      expect(snackbar.props.message).toBe('You joined Harbour Street Cafe.');
      expect(collectText(activeComponent!.toJSON())).toContain('You joined Harbour Street Cafe.');
    });

    it('redirects LoginScreen to /invite when a pending invite exists', async () => {
      await savePendingInvite(VALID_INVITE_TOKEN);
      await setPendingInvitePreview({
        email: 'existing@example.com',
        role: 'MANAGER',
        teamName: 'Harbour Street Cafe',
      });
      await setPendingInviteAutoAccept(true);

      jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
        accessToken: 'acc_existing',
        refreshToken: 'ref_existing',
        user: { id: 'u_ex', email: 'existing@example.com' },
      });

      await renderWithTheme(<LoginScreen />);
      await act(async () => {
        activeComponent!.root
          .findByProps({ testID: 'login-password-input' })
          .props.onChangeText('ValidPassword1!');
      });
      await act(async () => {
        await activeComponent!.root
          .findByProps({ testID: 'login-submit-button' })
          .props.onPress();
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/invite');
    });

    it('asks confirmation "Join {teamName}?" when already signed in (autoAccept=false) and guards against double taps', async () => {
      useAuthStore.setState({
        status: 'signedIn',
        user: { id: 'u_ex', email: 'existing@example.com' },
        accessToken: 'acc_ex',
      });
      mockSearchParams = { token: VALID_INVITE_TOKEN };

      let resolveAccept!: (v: unknown) => void;
      const postSpy = jest.spyOn(apiClient, 'post').mockImplementation((endpoint: string) => {
        if (endpoint === '/api/v1/invites/preview') {
          return Promise.resolve({
            email: 'existing@example.com',
            role: 'MANAGER',
            teamName: 'Harbour Street Cafe',
          });
        }
        if (endpoint === '/api/v1/invites/accept') {
          return new Promise((resolve) => {
            resolveAccept = resolve;
          });
        }
        throw new Error(`Unexpected POST ${endpoint}`);
      });

      await renderWithTheme(<InviteScreen />);
      const text = collectText(activeComponent!.toJSON());
      expect(text).toContain('Join Harbour Street Cafe?');
      expect(text).toContain('Join Harbour Street Cafe as Manager.');

      const joinBtn = activeComponent!.root.findByProps({ testID: 'invite-accept-button' });
      // Rapid double-tap sends only ONE accept request
      await act(async () => {
        joinBtn.props.onPress();
        joinBtn.props.onPress();
      });

      const acceptCalls = postSpy.mock.calls.filter(
        ([ep]) => ep === '/api/v1/invites/accept',
      );
      expect(acceptCalls).toHaveLength(1);

      jest.spyOn(apiClient, 'get').mockResolvedValue(
        buildMe('u_ex', 'existing@example.com', [
          { teamId: 'team_harbour', teamName: 'Harbour Street Cafe', role: 'MANAGER' },
        ]),
      );

      await act(async () => {
        resolveAccept({
          membership: {
            id: 'm_1',
            teamId: 'team_harbour',
            userId: 'u_ex',
            role: 'MANAGER',
            createdAt: '2026-12-01T00:00:00.000Z',
          },
          team: { id: 'team_harbour', name: 'Harbour Street Cafe' },
        });
      });
      await settle();

      expect(usePendingInviteStore.getState().token).toBeNull();
      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
    });

    it('enforces 410 refetch check: fetches /api/v1/me BEFORE clearing pending invite and routes cleanly', async () => {
      await savePendingInvite(VALID_INVITE_TOKEN);
      await setPendingInviteAutoAccept(true);
      useAuthStore.setState({
        status: 'signedIn',
        user: { id: 'u_ex', email: 'existing@example.com' },
        accessToken: 'acc_ex',
      });

      jest.spyOn(apiClient, 'post').mockRejectedValueOnce(
        new ApiError({
          code: 'TOKEN_USED',
          status: 410,
          message: 'This link is no longer valid',
        }),
      );

      let resolveMe!: (v: MeData) => void;
      const getSpy = jest.spyOn(apiClient, 'get').mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveMe = resolve;
          }),
      );

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <InviteScreen />
          </ThemeProvider>,
        );
      });
      await act(async () => {
        await Promise.resolve();
      });

      // While /me refetch is still in flight, pending invite MUST NOT be cleared yet
      expect(getSpy).toHaveBeenCalledWith('/api/v1/me');
      expect(usePendingInviteStore.getState().token).toBe(VALID_INVITE_TOKEN);

      // Once /me resolves with 0 teams -> pending invite clears and CTA routes to /start
      await act(async () => {
        resolveMe(buildMe('u_ex', 'existing@example.com', []));
      });
      await settle();

      expect(usePendingInviteStore.getState().token).toBeNull();
      expect(mockSecureStorage.has(ROTA_PENDING_INVITE_KEY)).toBe(false);
      const signedIn410NoTeamText = collectText(activeComponent!.toJSON());
      expect(signedIn410NoTeamText).toContain('This link is no longer valid');
      expect(signedIn410NoTeamText).toContain(
        'This invite may have expired or been cancelled. Ask the team Owner to send you a new one.',
      );
      const invalidComp = activeComponent!.root.findByType(InvalidLink);
      expect(StyleSheet.flatten(invalidComp.findByType(EmptyState).props.style).paddingHorizontal).toBe(0);
      expect(
        activeComponent!.root.findByProps({ testID: 'invite-invalid-link-action-button' }).props
          .fullWidth,
      ).toBe(true);
      expect(
        activeComponent!.root.findByProps({ testID: 'invite-invalid-link-action-button' }).props
          .children,
      ).toBe('Continue');
      expect(
        activeComponent!.root.findAllByProps({ testID: 'invite-invalid-link-secondary-button' }),
      ).toHaveLength(0);

      await act(async () => {
        activeComponent!.root
          .findByProps({ testID: 'invite-invalid-link-action-button' })
          .props.onPress();
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/start');
    });

    it('renders dead-link screen with "Continue" button routing to /home on 410 when signed in with a team', async () => {
      await savePendingInvite(VALID_INVITE_TOKEN);
      await setPendingInviteAutoAccept(true);
      useAuthStore.setState({
        status: 'signedIn',
        user: { id: 'u_ex', email: 'existing@example.com' },
        accessToken: 'acc_ex',
      });

      jest.spyOn(apiClient, 'post').mockRejectedValueOnce(
        new ApiError({
          code: 'TOKEN_USED',
          status: 410,
          message: 'This link is no longer valid',
        }),
      );
      const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValueOnce(
        buildMe('u_ex', 'existing@example.com', [
          { teamId: 'team_harbour', teamName: 'Harbour Street Cafe', role: 'STAFF' },
        ]),
      );

      await renderWithTheme(<InviteScreen />);

      expect(getSpy).toHaveBeenCalledWith('/api/v1/me');
      expect(usePendingInviteStore.getState().token).toBeNull();
      const signedIn410TeamText = collectText(activeComponent!.toJSON());
      expect(signedIn410TeamText).toContain('This link is no longer valid');
      expect(signedIn410TeamText).toContain(
        'This invite may have expired or been cancelled. Ask the team Owner to send you a new one.',
      );
      const invalidComp = activeComponent!.root.findByType(InvalidLink);
      expect(StyleSheet.flatten(invalidComp.findByType(EmptyState).props.style).paddingHorizontal).toBe(0);
      expect(
        activeComponent!.root.findByProps({ testID: 'invite-invalid-link-action-button' }).props
          .fullWidth,
      ).toBe(true);
      expect(
        activeComponent!.root.findByProps({ testID: 'invite-invalid-link-action-button' }).props
          .children,
      ).toBe('Continue');
      expect(
        activeComponent!.root.findAllByProps({ testID: 'invite-invalid-link-secondary-button' }),
      ).toHaveLength(0);

      await act(async () => {
        activeComponent!.root
          .findByProps({ testID: 'invite-invalid-link-action-button' })
          .props.onPress();
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
    });

    it('shows fixed-copy 403 FORBIDDEN wrong-account screen with no leaks and preserves invite on switch account', async () => {
      await savePendingInvite(VALID_INVITE_TOKEN);
      await setPendingInvitePreview({
        email: 'right.person@example.com',
        role: 'STAFF',
        teamName: 'Secret Team Name',
      });
      useAuthStore.setState({
        status: 'signedIn',
        user: { id: 'u_wrong', email: 'wrong.person@example.com' },
        accessToken: 'acc_wrong',
      });

      jest.spyOn(apiClient, 'post').mockImplementation(async (endpoint: string) => {
        if (endpoint === '/api/v1/invites/accept') {
          throw new ApiError({
            code: 'FORBIDDEN',
            status: 403,
            message: 'This invite was sent to a different email address.',
          });
        }
        if (endpoint === '/api/v1/auth/logout') {
          return { message: 'Logged out' };
        }
        throw new Error(`Unexpected POST ${endpoint}`);
      });

      await renderWithTheme(<InviteScreen />);
      await act(async () => {
        await activeComponent!.root
          .findByProps({ testID: 'invite-accept-button' })
          .props.onPress();
      });

      // Fixed copy with zero invited email or teamName leak
      const wrongAccountText = collectText(activeComponent!.toJSON());
      expect(wrongAccountText).toContain('Wrong account');
      expect(wrongAccountText).toContain('This invite was sent to a different email address.');
      expect(wrongAccountText).not.toContain('right.person@example.com');
      expect(wrongAccountText).not.toContain('Secret Team Name');
      expect(usePendingInviteStore.getState().token).toBe(VALID_INVITE_TOKEN);

      // Tap "Sign out and switch account" -> signs out WITHOUT clearing pending invite -> shows signed-out preview
      await act(async () => {
        await activeComponent!.root
          .findByProps({ testID: 'invite-wrong-account-action-button' })
          .props.onPress();
      });
      await settle();

      expect(useAuthStore.getState().status).toBe('signedOut');
      expect(usePendingInviteStore.getState().token).toBe(VALID_INVITE_TOKEN);
      expect(mockSecureStorage.has(ROTA_PENDING_INVITE_KEY)).toBe(true);
      expect(collectText(activeComponent!.toJSON())).toContain("You're invited");
      expect(collectText(activeComponent!.toJSON())).toContain('Invite for right.person@example.com');
    });

    it('routes 403 EMAIL_NOT_VERIFIED to /verify-email-needed and keeps pending invite', async () => {
      await savePendingInvite(VALID_INVITE_TOKEN);
      await setPendingInviteAutoAccept(true);
      useAuthStore.setState({
        status: 'signedIn',
        user: { id: 'u_unv', email: 'unverified@example.com' },
        accessToken: 'acc_unv',
      });

      jest.spyOn(apiClient, 'post').mockRejectedValueOnce(
        new ApiError({
          code: 'EMAIL_NOT_VERIFIED',
          status: 403,
          message: 'Please verify your email',
        }),
      );

      await renderWithTheme(<InviteScreen />);
      expect(usePendingInviteStore.getState().token).toBe(VALID_INVITE_TOKEN);
      expect(getPendingEmail()).toBe('unverified@example.com');
      expect(mockRouter.replace).toHaveBeenCalledWith('/verify-email-needed');
    });

    it('handles 401 quietly and preserves pending invite on 429 / 503 / network for retry', async () => {
      await savePendingInvite(VALID_INVITE_TOKEN);
      await setPendingInvitePreview({
        email: 'staff@example.com',
        role: 'STAFF',
        teamName: 'Harbour Street Cafe',
      });
      useAuthStore.setState({
        status: 'signedIn',
        user: { id: 'u_staff', email: 'staff@example.com' },
        accessToken: 'acc_staff',
      });

      const postSpy = jest
        .spyOn(apiClient, 'post')
        .mockRejectedValueOnce(
          new ApiError({
            code: 'UNAUTHENTICATED',
            status: 401,
            message: 'Unauthorized',
          }),
        )
        .mockRejectedValueOnce(
          new ApiError({
            code: 'INTERNAL',
            status: 503,
            message: 'Service temporarily unavailable',
          }),
        )
        .mockRejectedValueOnce(new Error('Network offline'));

      await renderWithTheme(<InviteScreen />);

      // 1. 401 is quiet (no error alert, keeps pending invite)
      await act(async () => {
        await activeComponent!.root
          .findByProps({ testID: 'invite-accept-button' })
          .props.onPress();
      });
      expect(usePendingInviteStore.getState().token).toBe(VALID_INVITE_TOKEN);
      expect(
        activeComponent!.root.findAllByProps({ testID: 'invite-error-alert' }),
      ).toHaveLength(0);

      // 2. 503 shows error and keeps pending invite
      await act(async () => {
        await activeComponent!.root
          .findByProps({ testID: 'invite-accept-button' })
          .props.onPress();
      });
      expect(usePendingInviteStore.getState().token).toBe(VALID_INVITE_TOKEN);
      expect(collectText(activeComponent!.toJSON())).toContain('Service temporarily unavailable');

      // 3. Network error keeps pending invite and allows retry
      await act(async () => {
        await activeComponent!.root
          .findByProps({ testID: 'invite-accept-button' })
          .props.onPress();
      });
      expect(postSpy).toHaveBeenCalledTimes(3);
      expect(usePendingInviteStore.getState().token).toBe(VALID_INVITE_TOKEN);
      expect(collectText(activeComponent!.toJSON())).toContain('Unable to connect to server');
    });
  });

  describe('5. Role & "You" Badge Colors', () => {
    it('gives Owner (purple), Manager (blue), Staff (grey), and You (cyan) distinct colors without changing icons', async () => {
      expect(STATUS.owner.icon).toBe('verified_user');
      expect(STATUS.manager.icon).toBe('shield_person');
      expect(STATUS.staff.icon).toBe('badge');
      expect(STATUS.mine.icon).toBe('person');
      expect(STATUS.manager.bgKey).toBe('roleManagerBg');
      expect(STATUS.manager.fgKey).toBe('roleManagerFg');

      for (const [mode, colors] of [
        ['light', lightColors],
        ['dark', darkColors],
      ] as const) {
        await act(async () => {
          activeComponent = renderer.create(
            <ThemeProvider initialMode={mode}>
              <>
                <StatusBadge testID="badge-owner" status="owner" />
                <StatusBadge testID="badge-manager" status="manager" />
                <StatusBadge testID="badge-staff" status="staff" />
                <StatusBadge testID="badge-you" status="mine" label="You" />
              </>
            </ThemeProvider>,
          );
        });

        const ownerBadge = activeComponent!.root.findByProps({
          testID: 'badge-owner',
          accessibilityRole: 'text',
        });
        const ownerStyle = StyleSheet.flatten(ownerBadge.props.style);
        const managerBadge = activeComponent!.root.findByProps({
          testID: 'badge-manager',
          accessibilityRole: 'text',
        });
        const managerStyle = StyleSheet.flatten(managerBadge.props.style);
        const staffBadge = activeComponent!.root.findByProps({
          testID: 'badge-staff',
          accessibilityRole: 'text',
        });
        const staffStyle = StyleSheet.flatten(staffBadge.props.style);
        const youBadge = activeComponent!.root.findByProps({
          testID: 'badge-you',
          accessibilityRole: 'text',
        });
        const youStyle = StyleSheet.flatten(youBadge.props.style);

        expect(ownerStyle.backgroundColor).toBe(colors.roleOwnerBg);
        expect(managerStyle.backgroundColor).toBe(colors.roleManagerBg);
        expect(colors.roleManagerBg).toBe(colors.managerContainer);
        expect(staffStyle.backgroundColor).toBe(colors.roleStaffBg);
        expect(youStyle.backgroundColor).toBe(colors.shiftMineBg);
        expect(managerBadge.findByProps({ children: 'Manager' }).props.style.color).toBe(
          colors.roleManagerFg,
        );
        expect(colors.roleManagerFg).toBe(colors.onManagerContainer);

        // Verify all four badge backgrounds are pairwise distinct in light mode and dark mode
        expect(
          new Set([
            ownerStyle.backgroundColor,
            managerStyle.backgroundColor,
            staffStyle.backgroundColor,
            youStyle.backgroundColor,
          ]).size,
        ).toBe(4);

        await act(async () => {
          activeComponent?.unmount();
        });
        activeComponent = undefined;
      }
    });
  });
});
