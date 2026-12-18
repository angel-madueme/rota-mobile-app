/**
 * ROTA - Phase First-Run Choice, Your Invites, GradientBackground & Teamless Tabs Tests (Decision 0054)
 */

import React from 'react';
import { BackHandler, StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import * as SecureStore from 'expo-secure-store';
import { ThemeProvider, darkColors, lightColors } from '../src/theme';
import { apiClient, ApiError } from '../src/lib/apiClient';
import { useAuthStore } from '../src/lib/authStore';
import { secureStore } from '../src/lib/secureStore';
import { usePendingInviteStore } from '../src/lib/pendingInviteStore';
import { useRemovedNoticeStore } from '../src/lib/removedNoticeStore';
import { useToastStore } from '../src/lib/toastStore';
import { queryClient } from '../src/lib/queryClient';
import { parseInviteLinkInput } from '../src/lib/deepLinkParams';
import { ME_QUERY_KEY, teamQueryKeys, type MeData } from '../src/lib/teams';
import { GradientBackground } from '../src/components/layout/GradientBackground';
import { TopAppBar } from '../src/components/navigation/TopAppBar';
import { RemovedFromTeamDialog } from '../src/components/rota/people/RemovedFromTeamDialog';
import FirstRunChoiceScreen from '../src/app/start';
import YourInvitesScreen, { PASTE_CARD_FIELD_GAP } from '../src/app/invites';
import CreateTeamScreen from '../src/app/create-team';
import HomeTabsLayout, { HOME_TABS } from '../src/app/home/_layout';
import ScheduleScreen from '../src/app/home/schedule';
import TeamScreen from '../src/app/home/team';
import ActivityScreen from '../src/app/home/activity';
import SettingsScreen from '../src/app/home/settings';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => false),
};

let mockSearchParams: Record<string, string | string[] | undefined> = {};

jest.mock('expo-router', () => {
  const mockReact = jest.requireActual<typeof import('react')>('react');
  const MockTabs = ({
    tabBar,
    children,
  }: {
    tabBar?: (props: { state: { index: number; routes: { name: string }[] } }) => React.ReactNode;
    children?: React.ReactNode;
  }) => {
    const state = {
      index: 0,
      routes: [
        { name: 'schedule' },
        { name: 'team' },
        { name: 'activity' },
        { name: 'settings' },
      ],
    };
    return mockReact.createElement(
      mockReact.Fragment,
      null,
      children,
      tabBar ? tabBar({ state }) : null,
    );
  };
  function MockTabsScreen({ name }: { name: string }) {
    return mockReact.createElement('TabsScreen', { name });
  }
  MockTabs.Screen = MockTabsScreen;

  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => mockSearchParams,
    usePathname: () => '/home/team',
    useFocusEffect: jest.fn(),
    Tabs: MockTabs,
  };
});

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn().mockResolvedValue(true),
  hideAsync: jest.fn().mockResolvedValue(true),
}));

jest.mock('expo-notifications', () => ({
  getLastNotificationResponseAsync: jest.fn().mockResolvedValue(null),
}));

jest.mock('@shopify/flash-list', () => {
  const mockReact = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    FlashList: (props: {
      data?: unknown[];
      ListEmptyComponent?: React.ReactNode;
      ListFooterComponent?: React.ReactNode;
    }) =>
      mockReact.createElement(
        View,
        { testID: 'mock-flash-list' },
        props.ListEmptyComponent,
        props.ListFooterComponent,
      ),
  };
});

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

function collectText(node: unknown): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  if (typeof node === 'object' && 'children' in node) {
    return collectText((node as { children?: unknown }).children);
  }
  return '';
}

function buildEmptyMe(userId = 'u_new_1', email = 'alex@example.com'): MeData {
  return {
    user: {
      id: userId,
      email,
      emailVerifiedAt: '2026-12-10T10:00:00.000Z',
      createdAt: '2026-12-10T10:00:00.000Z',
    },
    memberships: [],
  };
}

describe('Phase First-Run Choice, Your Invites, GradientBackground & Teamless Tabs', () => {
  let activeComponent: renderer.ReactTestRenderer | undefined;

  async function settle() {
    for (let i = 0; i < 4; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
      });
    }
  }

  async function renderNode(element: React.ReactElement, mode: 'light' | 'dark' = 'light') {
    await act(async () => {
      activeComponent = renderer.create(
        <ThemeProvider initialMode={mode}>{element}</ThemeProvider>,
      );
    });
    await settle();
  }

  beforeEach(async () => {
    if (activeComponent) {
      await act(async () => {
        activeComponent?.unmount();
      });
      activeComponent = undefined;
    }

    jest.clearAllMocks();
    mockSecureStorage.clear();
    queryClient.clear();
    mockSearchParams = {};
    mockRouter.canGoBack.mockReturnValue(false);
    useRemovedNoticeStore.getState().resetAll();
    useToastStore.getState().clearToast();
    usePendingInviteStore.setState({
      token: null,
      preview: null,
      savedAt: null,
      autoAccept: false,
      hydrated: true,
    });
    useAuthStore.setState({
      status: 'signedIn',
      user: { id: 'u_new_1', email: 'alex@example.com' },
      accessToken: 'acc_123',
      activeTeamId: null,
      firstRunSkippedUserId: null,
      needsFirstRunCheck: false,
    });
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

  describe('1. GradientBackground & tokens', () => {
    it('uses light and dark entry wash tokens with 45% vertical gradient fade', async () => {
      await renderNode(<GradientBackground testID="wash-light" />, 'light');
      const lightGradient = activeComponent!.root.find(
        (node) => typeof node.props?.x1 === 'string' && Array.isArray(node.props?.gradient),
      );
      expect(lightGradient).toBeDefined();
      const lightStops = activeComponent!.root.findAll(
        (node) => typeof node.props?.offset === 'string' && typeof node.props?.stopColor === 'string',
      );
      expect(lightStops.map((s) => [s.props.offset, s.props.stopColor])).toEqual([
        ['0%', lightColors.entryWashStart],
        ['45%', lightColors.entryWashEnd],
        ['100%', lightColors.entryWashEnd],
      ]);

      await act(async () => {
        activeComponent?.unmount();
      });
      activeComponent = undefined;

      await renderNode(<GradientBackground testID="wash-dark" />, 'dark');
      const darkStops = activeComponent!.root.findAll(
        (node) => typeof node.props?.offset === 'string' && typeof node.props?.stopColor === 'string',
      );
      expect(darkStops.map((s) => [s.props.offset, s.props.stopColor])).toEqual([
        ['0%', darkColors.entryWashStart],
        ['45%', darkColors.entryWashEnd],
        ['100%', darkColors.entryWashEnd],
      ]);
    });
  });

  describe('2. First-run fork screen (/start)', () => {
    it('renders exact copy, single-tap cards, accessible Skip link, and gradient wash', async () => {
      jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
        if (url === '/api/v1/me') return buildEmptyMe();
        if (url === '/api/v1/invites/pending') return [];
        throw new Error(`Unexpected GET ${url}`);
      });

      await renderNode(<FirstRunChoiceScreen />);

      const screenText = collectText(activeComponent!.toJSON());
      expect(screenText).toContain('Welcome to Rota');
      expect(screenText).toContain('How would you like to start?');
      expect(screenText).toContain('Create a team');
      expect(screenText).toContain('Plan shifts and invite your staff.');
      expect(screenText).toContain('Join a team');
      expect(screenText).toContain('Accept an invite and see your shifts.');
      expect(screenText).toContain('Skip for now');
      expect(screenText).not.toContain('Continue');

      const subtitleText = activeComponent!.root.findByProps({ testID: 'first-run-subtitle' });
      expect(StyleSheet.flatten(subtitleText.props.style).color).toBe(
        lightColors.onPrimaryContainer,
      );

      const skipBtn = activeComponent!.root.findByProps({ testID: 'first-run-skip-button' });
      const skipText = activeComponent!.root.findByProps({ testID: 'first-run-skip-text' });
      const resolvedSkipStyle = StyleSheet.flatten(skipBtn.props.style({ pressed: false }));
      const resolvedSkipTextStyle = StyleSheet.flatten(skipText.props.style);
      expect(resolvedSkipStyle.minHeight).toBeGreaterThanOrEqual(48);
      expect(resolvedSkipTextStyle.color).toBe(lightColors.textPrimaryAccessible);

      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'first-run-create-team-card' }).props.onPress();
      });
      expect(mockRouter.push).toHaveBeenCalledWith('/create-team?from=start');

      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'first-run-join-team-card' }).props.onPress();
      });
      expect(mockRouter.push).toHaveBeenCalledWith('/invites?from=start');
    });

    it('shows singular and plural invite waiting counts and falls back silently on lookup error', async () => {
      jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
        if (url === '/api/v1/me') return buildEmptyMe();
        if (url === '/api/v1/invites/pending') {
          return [{ id: 'inv_1', teamName: 'Harbour Cafe', role: 'STAFF' }];
        }
        throw new Error(`Unexpected GET ${url}`);
      });

      await renderNode(<FirstRunChoiceScreen />);
      expect(
        activeComponent!.root.findByProps({ testID: 'first-run-join-team-subtitle' }).props.children,
      ).toBe('1 invite waiting for you.');

      await act(async () => {
        activeComponent?.unmount();
      });
      // Flush observer cleanup before clearing so detached queries cannot
      // schedule GC timers after they have been removed from the cache.
      queryClient.clear();
      activeComponent = undefined;

      jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
        if (url === '/api/v1/me') return buildEmptyMe();
        if (url === '/api/v1/invites/pending') {
          return [
            { id: 'inv_1', teamName: 'Harbour Cafe', role: 'STAFF' },
            { id: 'inv_2', teamName: 'North Bakery', role: 'MANAGER' },
          ];
        }
        throw new Error(`Unexpected GET ${url}`);
      });

      await renderNode(<FirstRunChoiceScreen />);
      expect(
        activeComponent!.root.findByProps({ testID: 'first-run-join-team-subtitle' }).props.children,
      ).toBe('2 invites waiting for you.');

      await act(async () => {
        activeComponent?.unmount();
      });
      queryClient.clear();
      activeComponent = undefined;

      jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
        if (url === '/api/v1/me') return buildEmptyMe();
        if (url === '/api/v1/invites/pending') {
          throw new ApiError({ code: 'INTERNAL', message: 'Boom', status: 500 });
        }
        throw new Error(`Unexpected GET ${url}`);
      });

      await renderNode(<FirstRunChoiceScreen />);
      expect(
        activeComponent!.root.findByProps({ testID: 'first-run-join-team-subtitle' }).props.children,
      ).toBe('Accept an invite and see your shifts.');
    });

    it('Skip for now remembers choice in session memory only (zero SecureStore writes), resets on cold bootstrap', async () => {
      jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
        if (url === '/api/v1/me') return buildEmptyMe();
        if (url === '/api/v1/invites/pending') return [];
        throw new Error(`Unexpected GET ${url}`);
      });

      await renderNode(<FirstRunChoiceScreen />);

      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'first-run-skip-button' }).props.onPress();
      });

      expect(useAuthStore.getState().firstRunSkippedUserId).toBe('u_new_1');
      expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
      expect(mockRouter.replace).toHaveBeenCalledWith('/home');

      await act(async () => {
        await secureStore.setRefreshToken('ref_tok');
        await secureStore.setUser({ id: 'u_new_1', email: 'alex@example.com' });
        await useAuthStore.getState().bootstrap();
      });

      expect(useAuthStore.getState().firstRunSkippedUserId).toBeNull();
      expect(useAuthStore.getState().needsFirstRunCheck).toBe(true);
    });
  });

  describe('3. Your invites screen (/invites) and paste invite code parsing', () => {
    it('parses https links, rota:// links, and raw invite tokens cleanly', () => {
      expect(parseInviteLinkInput('https://api.rota.app/l/invite?token=abc_DEF-123')).toEqual({
        status: 'valid',
        token: 'abc_DEF-123',
      });
      expect(parseInviteLinkInput('rota://invite?token=tok_XYZ_789')).toEqual({
        status: 'valid',
        token: 'tok_XYZ_789',
      });
      expect(parseInviteLinkInput('raw_token_001')).toEqual({
        status: 'valid',
        token: 'raw_token_001',
      });
      expect(parseInviteLinkInput('https://api.rota.app/l/invite')).toEqual({
        status: 'missing',
      });
      expect(parseInviteLinkInput('   ')).toEqual({ status: 'empty' });
    });

    it('renders empty state, accepts pending invite with double-tap guard, clears skip, and handles right close X', async () => {
      mockSearchParams = { from: 'start' };
      jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
        if (url === '/api/v1/invites/pending') return [];
        throw new Error(`Unexpected GET ${url}`);
      });

      await renderNode(<YourInvitesScreen />);

      expect(activeComponent!.root.findAllByType(TopAppBar)).toHaveLength(0);
      expect(activeComponent!.root.findByProps({ testID: 'gradient-background-svg' })).toBeDefined();

      const emptyText = collectText(activeComponent!.toJSON());
      expect(emptyText).toContain('Your invites');
      expect(emptyText).toContain('Accept an invite to join a team.');
      expect(emptyText).toContain('No invites yet');
      expect(emptyText).toContain('Invites sent to your email show up here. Ask your manager to send one.');

      const subtitleNode = activeComponent!.root.findByProps({ testID: 'your-invites-subtitle' });
      expect(StyleSheet.flatten(subtitleNode.props.style).color).toBe(lightColors.onPrimaryContainer);

      const emptyCircleStyle = StyleSheet.flatten(
        activeComponent!.root.findByProps({ testID: 'your-invites-empty-icon-circle' }).props.style,
      );
      expect(emptyCircleStyle.backgroundColor).toBe(lightColors.cardSurface);

      const closeBtn = activeComponent!.root.findByProps({ testID: 'your-invites-close-button' });
      expect(closeBtn.props.accessibilityLabel).toBe('Close');
      const closeRowStyle = StyleSheet.flatten(closeBtn.parent?.props.style);
      expect(closeRowStyle.flexDirection).toBe('row');
      expect(closeRowStyle.justifyContent).toBe('flex-end');
      const closeBtnStyle = StyleSheet.flatten(
        closeBtn.props.style({ pressed: false }),
      );
      expect(closeBtnStyle.width).toBe(48);
      expect(closeBtnStyle.height).toBe(48);
      expect(closeBtnStyle.backgroundColor).toBe(lightColors.cardSurface);
      expect(closeBtnStyle.borderColor).toBe(lightColors.outlineVariant);

      await act(async () => {
        closeBtn.props.onPress();
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/start');

      // Also verify caller return to /home/team and hardware back on Your invites
      await act(async () => {
        activeComponent?.unmount();
        mockRouter.replace.mockClear();
      });
      queryClient.clear();
      activeComponent = undefined;
      mockSearchParams = { from: 'team' };
      let invitesBackCb: (() => boolean) | undefined;
      const backSpy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_evt, cb) => {
        invitesBackCb = cb as () => boolean;
        return { remove: jest.fn() };
      });
      await renderNode(<YourInvitesScreen />);
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'your-invites-close-button' }).props.onPress();
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/home/team');
      mockRouter.replace.mockClear();
      await act(async () => {
        expect(invitesBackCb?.()).toBe(true);
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/home/team');
      backSpy.mockRestore();
      mockSearchParams = { from: 'start' };

      await act(async () => {
        activeComponent?.unmount();
        mockRouter.replace.mockClear();
        useAuthStore.setState({ firstRunSkippedUserId: 'u_new_1' });
      });
      queryClient.clear();
      activeComponent = undefined;

      jest.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
        if (url === '/api/v1/invites/pending') {
          return [{ id: 'inv_m1', teamName: 'Harbour Bistro', role: 'MANAGER' }];
        }
        if (url === '/api/v1/me') {
          return {
            user: buildEmptyMe().user,
            memberships: [
              {
                id: 'mem_1',
                teamId: 'team_harbour',
                role: 'MANAGER',
                createdAt: '2026-12-10T10:00:00.000Z',
                team: {
                  id: 'team_harbour',
                  name: 'Harbour Bistro',
                  timeZone: 'Europe/London',
                  status: 'ACTIVE',
                  createdAt: '2026-12-10T10:00:00.000Z',
                },
              },
            ],
          };
        }
        throw new Error(`Unexpected GET ${url}`);
      });

      let resolveAccept!: (val: unknown) => void;
      const postSpy = jest.spyOn(apiClient, 'post').mockImplementation(
        () =>
          new Promise((res) => {
            resolveAccept = res;
          }),
      );

      await renderNode(<YourInvitesScreen />);
      const rowText = collectText(activeComponent!.toJSON());
      expect(rowText).toContain('Harbour Bistro');
      expect(rowText).toContain('Manager');

      const acceptBtn = activeComponent!.root.findByProps({ testID: 'invite-row-accept-inv_m1' });
      await act(async () => {
        acceptBtn.props.onPress();
        acceptBtn.props.onPress();
      });
      expect(postSpy).toHaveBeenCalledTimes(1);
      expect(postSpy).toHaveBeenCalledWith('/api/v1/invites/inv_m1/accept', {});

      await act(async () => {
        resolveAccept({
          membership: {
            id: 'mem_1',
            teamId: 'team_harbour',
            userId: 'u_new_1',
            role: 'MANAGER',
            createdAt: '2026-12-10T10:00:00.000Z',
          },
          team: { id: 'team_harbour', name: 'Harbour Bistro' },
        });
      });

      expect(useAuthStore.getState().firstRunSkippedUserId).toBeNull();
      expect(useAuthStore.getState().activeTeamId).toBe('team_harbour');
      expect(useToastStore.getState().message).toBe('You joined Harbour Bistro.');
      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
    });

    it('handles paste invite code Continue (empty, invalid, raw code, wrapped/redirect links) and refreshes on 404/410 accept failures', async () => {
      const getSpy = jest.spyOn(apiClient, 'get').mockResolvedValue([
        { id: 'inv_old', teamName: 'Old Cafe', role: 'STAFF' },
      ]);
      const postSpy = jest
        .spyOn(apiClient, 'post')
        .mockRejectedValueOnce(
          new ApiError({ code: 'NOT_FOUND', message: 'Invite not found', status: 404 }),
        )
        .mockRejectedValueOnce(
          new ApiError({ code: 'TOKEN_USED', message: 'This link is no longer valid', status: 410 }),
        );

      await renderNode(<YourInvitesScreen />);

      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'invite-row-accept-inv_old' }).props.onPress();
      });
      await settle();

      expect(getSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(collectText(activeComponent!.root.findByProps({ testID: 'your-invites-snackbar' }).props.message)).toContain(
        'That invite is no longer available.',
      );

      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'invite-row-accept-inv_old' }).props.onPress();
      });
      await settle();

      expect(postSpy).toHaveBeenCalledTimes(2);
      expect(collectText(activeComponent!.root.findByProps({ testID: 'your-invites-snackbar' }).props.message)).toContain(
        'This invite link is no longer valid.',
      );

      const pasteCard = activeComponent!.root.findByProps({ testID: 'paste-invite-card' });
      const pasteCardStyle = StyleSheet.flatten(pasteCard.props.style);
      expect(PASTE_CARD_FIELD_GAP).toBe(20);
      expect(pasteCardStyle.gap).toBe(20);
      expect(pasteCardStyle.backgroundColor).toBe(lightColors.cardSurface);
      expect(pasteCardStyle.borderColor).toBe(lightColors.outlineVariant);
      expect(collectText(pasteCard)).toContain('Paste invite code');

      // Confirm no divider sibling or top-border divider sits above paste-invite-card,
      // and verify the order inside the card: Paste invite code label/input then Continue button.
      const cardHost = pasteCard.children[0] as renderer.ReactTestInstance;
      const scrollContentChildren = (pasteCard.parent?.children ?? []).filter(
        (child): child is renderer.ReactTestInstance => typeof child !== 'string',
      );
      const pasteCardIdx = scrollContentChildren.indexOf(pasteCard);
      expect(pasteCardIdx).toBeGreaterThan(0);
      const prevSibling = scrollContentChildren[pasteCardIdx - 1];
      const prevStyle = StyleSheet.flatten(prevSibling.props?.style);
      expect(prevStyle?.borderTopWidth).toBeUndefined();

      const cardItems = cardHost.children.filter(
        (child): child is renderer.ReactTestInstance => typeof child !== 'string',
      );
      expect(cardItems[0].findAllByProps({ testID: 'paste-invite-code-input' }).length).toBeGreaterThan(0);
      expect(cardItems[1].props.testID).toBe('paste-invite-continue-button');

      const input = activeComponent!.root.findByProps({ testID: 'paste-invite-code-input' });
      expect(input.props.onGradient).toBeUndefined();
      const continueBtn = activeComponent!.root.findByProps({ testID: 'paste-invite-continue-button' });
      expect(continueBtn.props.variant).toBe('tonal');
      expect(continueBtn.props.size).toBe('sheet');
      expect(continueBtn.props.fullWidth).toBe(true);

      // Empty submission shows empty-code error
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'paste-invite-continue-button' }).props.onPress();
      });
      expect(collectText(pasteCard)).toContain('Paste an invite code to continue.');

      // Invalid submission shows invalid-code error, then typing clears it
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'paste-invite-code-input' }).props.onChangeText('not a valid code');
      });
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'paste-invite-continue-button' }).props.onPress();
      });
      expect(collectText(pasteCard)).toContain('Enter a valid invite code.');

      // Raw invite code first-class path
      const rawCode = 'raw_invite_code_ABC-123';
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'paste-invite-code-input' }).props.onChangeText(rawCode);
      });
      expect(collectText(pasteCard)).not.toContain('Enter a valid invite code.');
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'paste-invite-continue-button' }).props.onPress();
      });
      expect(usePendingInviteStore.getState().token).toBe(rawCode);
      expect(mockRouter.push).toHaveBeenCalledWith('/invite');

      // Tolerant HTTPS link and real-world email pastes (Gmail wrapped line breaks + Google redirect)
      mockRouter.push.mockClear();
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'paste-invite-code-input' }).props.onChangeText(
          'https://api.rota.app/l/invite?token=pasted_tok_123',
        );
      });
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'paste-invite-continue-button' }).props.onPress();
      });
      expect(continueBtn).toBeDefined();
      expect(usePendingInviteStore.getState().token).toBe('pasted_tok_123');
      expect(mockRouter.push).toHaveBeenCalledWith('/invite');

      mockRouter.push.mockClear();
      const emailToken = 'lPB081qO_hBhWsMaKkoPa8fCtTgbJmUj5Sukx-cM7o0';
      const gmailWrapped =
        'https://rota-api-g0ec.onrender.com/l/in\r\n vite?token=lPB081qO_hBhWsMaKkoPa\r\n 8fCtTgbJmUj5Sukx-cM7o0.';
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'paste-invite-code-input' }).props.onChangeText(gmailWrapped);
      });
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'paste-invite-continue-button' }).props.onPress();
      });
      expect(usePendingInviteStore.getState().token).toBe(emailToken);
      expect(mockRouter.push).toHaveBeenCalledWith('/invite');

      mockRouter.push.mockClear();
      const googleRedirect = `https://www.google.com/url?q=${encodeURIComponent(`https://rota-api-g0ec.onrender.com/l/invite?token=${emailToken}`)}&sa=D`;
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'paste-invite-code-input' }).props.onChangeText(googleRedirect);
      });
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'paste-invite-continue-button' }).props.onPress();
      });
      expect(usePendingInviteStore.getState().token).toBe(emailToken);
      expect(mockRouter.push).toHaveBeenCalledWith('/invite');
    });
  });

  describe('4. Create team X return & teamless tabs', () => {
    it('returns to /home/team from Create team X when opened from Team tab, and supports hardware back', async () => {
      mockSearchParams = { from: 'team' };
      jest.spyOn(apiClient, 'get').mockResolvedValue(buildEmptyMe());

      let backHandlerCallback: (() => boolean) | undefined;
      jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_evt, cb) => {
        backHandlerCallback = cb as () => boolean;
        return { remove: jest.fn() };
      });

      await renderNode(<CreateTeamScreen />);

      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'create-team-close-button' }).props.onPress();
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/home/team');

      mockRouter.replace.mockClear();
      await act(async () => {
        expect(backHandlerCallback?.()).toBe(true);
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/home/team');
    });

    it('keeps Schedule, Team, Activity, Settings tab order and renders teamless empty states and Settings', async () => {
      expect(HOME_TABS.map((t) => t.label)).toEqual(['Schedule', 'Team', 'Activity', 'Settings']);
      queryClient.setQueryData(ME_QUERY_KEY, buildEmptyMe());

      await renderNode(<HomeTabsLayout />);
      expect(activeComponent!.root.findByProps({ testID: 'home-tab-bar' })).toBeDefined();

      for (const { ScreenComp, tabKey, testID, expectedTitle, expectedLine } of [
        {
          ScreenComp: ScheduleScreen,
          tabKey: 'schedule',
          testID: 'schedule-teamless-empty-state',
          expectedTitle: 'No schedule yet',
          expectedLine: 'Once you have a team, your shifts will show up here.',
        },
        {
          ScreenComp: TeamScreen,
          tabKey: 'team',
          testID: 'team-teamless-empty-state',
          expectedTitle: 'No team yet',
          expectedLine: 'Create a team or join one with an invite.',
        },
        {
          ScreenComp: ActivityScreen,
          tabKey: 'activity',
          testID: 'activity-teamless-empty-state',
          expectedTitle: 'No activity yet',
          expectedLine: 'Once you have a team, updates will show up here.',
        },
      ]) {
        await act(async () => {
          activeComponent?.unmount();
        });
        activeComponent = undefined;
        mockRouter.push.mockClear();

        await renderNode(<ScreenComp />);
        const wrapper = activeComponent!.root.findByProps({ testID: `${tabKey}-teamless-wrapper` });
        expect(StyleSheet.flatten(wrapper.props.style).paddingHorizontal).toBe(16);

        const empty = activeComponent!.root.findByProps({ testID });
        expect(StyleSheet.flatten(empty.props.style).paddingHorizontal).toBe(0);
        const emptyText = collectText(empty);
        expect(emptyText).toContain(expectedTitle);
        expect(emptyText).toContain(expectedLine);

        const createBtn = activeComponent!.root.findByProps({ testID: `${tabKey}-teamless-create-button` });
        const joinBtn = activeComponent!.root.findByProps({ testID: `${tabKey}-teamless-join-button` });
        expect(createBtn.props.size).toBe('large');
        expect(createBtn.props.fullWidth).toBe(true);
        expect(joinBtn.props.size).toBe('large');
        expect(joinBtn.props.fullWidth).toBe(true);

        await act(async () => {
          createBtn.props.onPress();
        });
        expect(mockRouter.push).toHaveBeenCalledWith(`/create-team?from=${tabKey}`);

        await act(async () => {
          joinBtn.props.onPress();
        });
        expect(mockRouter.push).toHaveBeenCalledWith(`/invites?from=${tabKey}`);
      }

      await act(async () => {
        activeComponent?.unmount();
      });
      activeComponent = undefined;
      await renderNode(<SettingsScreen />);
      expect(collectText(activeComponent!.toJSON())).toContain('alex@example.com');
      expect(activeComponent!.root.findByProps({ testID: 'home-logout-button' })).toBeDefined();
    });

    it('renders updated RemovedFromTeamDialog copy when last team is removed inside /home', async () => {
      useRemovedNoticeStore.getState().showNotice({
        removedTeamName: 'Harbour Bistro',
        nextTeamName: null,
      });

      await renderNode(<RemovedFromTeamDialog />);
      expect(collectText(activeComponent!.toJSON())).toContain(
        'You can create a team or join one with an invite.',
      );
      expect(queryClient.getQueryData(teamQueryKeys.userPendingInvites('u_new_1'))).toBeUndefined();
    });
  });
});
