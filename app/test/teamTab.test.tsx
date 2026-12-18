/**
 * ROTA — Phase 15: Team Tab, Roster, Invites, Tabs & Settings Tests
 * Covers:
 * - Milestone 2 tab bar (Team + Settings only), /home redirect to /home/team, sign-in/create-team -> /home
 * - Team tab roster order (Owner, Manager, Staff, createdAt), role badges, "You" tag, loading/error/refresh
 * - Owner-only Invite member button and Pending invites section (Manager/Staff never call invite endpoints)
 * - InviteSheet validation, double-tap submit lock, email trimming/lowercasing, success toast wrapping
 * - All invite errors: 400, 409 (pending vs none), 429 Retry-After, 503, network failure, 404, 401, 403
 * - Cancel invite dialog: Keep invite, Cancel invite DELETE + toast, silent 404
 * - Settings Sign out / Sign out everywhere clearing query cache including teamQueryKeys (multi-user isolation)
 */

import React from 'react';
import { RefreshControl, StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { ThemeProvider } from '../src/theme';
import { useAuthStore } from '../src/lib/authStore';
import { useRemovedNoticeStore } from '../src/lib/removedNoticeStore';
import { queryClient } from '../src/lib/queryClient';
import { apiClient, ApiError } from '../src/lib/apiClient';
import {
  ME_QUERY_KEY,
  teamQueryKeys,
  type MeData,
  type PendingInvite,
  type TeamMember,
  type TeamRole,
} from '../src/lib/teams';
import HomeIndexRedirect from '../src/app/home/index';
import HomeTabsLayout, { HomeTabBar, HOME_TABS } from '../src/app/home/_layout';
import TeamScreen from '../src/app/home/team';
import SettingsScreen from '../src/app/home/settings';
import LoginScreen from '../src/app/login';
import CreateTeamScreen from '../src/app/create-team';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
};

jest.mock('expo-router', () => {
  const mockReact = jest.requireActual<typeof import('react')>('react');
  const MockTabs = ({
    tabBar,
    children,
  }: {
    tabBar?: (props: { state: { index: number; routes: { name: string }[] } }) => React.ReactNode;
    children?: React.ReactNode;
  }) => {
    const state = { index: 0, routes: [{ name: 'schedule' }, { name: 'team' }, { name: 'activity' }, { name: 'settings' }] };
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

  function MockRedirect({ href }: { href: string }) {
    return mockReact.createElement('Redirect', { href });
  }

  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => ({}),
    usePathname: () => '/home/team',
    Redirect: MockRedirect,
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

function buildMe(
  userId: string,
  email: string,
  teamId: string,
  teamName: string,
  role: TeamRole,
): MeData {
  return {
    user: {
      id: userId,
      email,
      emailVerifiedAt: '2026-11-24T12:00:00.000Z',
      createdAt: '2026-11-24T12:00:00.000Z',
    },
    memberships: [
      {
        id: `mem_${userId}`,
        teamId,
        role,
        createdAt: '2026-11-24T14:00:00.000Z',
        team: {
          id: teamId,
          name: teamName,
          timeZone: 'Europe/London',
          status: 'ACTIVE',
          createdAt: '2026-11-24T14:00:00.000Z',
        },
      },
    ],
  };
}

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

function findTextOrder(tree: unknown, texts: string[]): number[] {
  const rendered = collectText(tree);
  return texts.map((t) => rendered.indexOf(t));
}

describe('Phase 15: Team Tab, Roster, Invites, Tabs & Settings', () => {
  let activeComponent: renderer.ReactTestRenderer | undefined;
  const originalDefaultOptions = queryClient.getDefaultOptions();

  beforeAll(() => {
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

  const sampleMembers: TeamMember[] = [
    {
      id: 'm_staff_late',
      userId: 'u_staff_2',
      role: 'STAFF',
      createdAt: '2026-11-24T15:00:00.000Z',
      user: { id: 'u_staff_2', email: 'zara.staff@example.com' },
    },
    {
      id: 'm_mgr',
      userId: 'u_mgr_1',
      role: 'MANAGER',
      createdAt: '2026-11-24T14:30:00.000Z',
      user: { id: 'u_mgr_1', email: 'maya.manager@example.com' },
    },
    {
      id: 'm_staff_early',
      userId: 'u_staff_1',
      role: 'STAFF',
      createdAt: '2026-11-24T14:15:00.000Z',
      user: { id: 'u_staff_1', email: 'alex.staff@example.com' },
    },
    {
      id: 'm_owner',
      userId: 'u_owner_1',
      role: 'OWNER',
      createdAt: '2026-11-24T14:00:00.000Z',
      user: { id: 'u_owner_1', email: 'olivia.owner@example.com' },
    },
  ];

  const sampleInvites: PendingInvite[] = [
    {
      id: 'inv_1',
      teamId: 'team_harbour',
      email: 'pending.one@example.com',
      role: 'STAFF',
      expiresAt: '2026-12-03T12:00:00.000Z',
      createdAt: '2026-11-26T12:00:00.000Z',
    },
  ];

  async function settle() {
    for (let i = 0; i < 4; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
      });
    }
  }

  async function renderWithTheme(node: React.ReactElement) {
    await act(async () => {
      activeComponent = renderer.create(<ThemeProvider>{node}</ThemeProvider>);
    });
    await settle();
    return activeComponent!;
  }

  beforeEach(async () => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
    mockSecureStorage.clear();
    queryClient.clear();
    useRemovedNoticeStore.getState().resetAll();

    await act(async () => {
      useAuthStore.setState({
        status: 'signedIn',
        user: { id: 'u_owner_1', email: 'olivia.owner@example.com' },
        accessToken: 'valid_access_token',
        activeTeamId: 'team_harbour',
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
    queryClient.clear();
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('1. Tabs, Redirects, and Post-Auth Landing', () => {
    it('shows shipped Schedule, Team, Activity and Settings tabs (Decision 0052)', async () => {
      expect(HOME_TABS.map((t) => t.label)).toEqual(['Schedule', 'Team', 'Activity', 'Settings']);

      const mockNavigate = jest.fn();
      await renderWithTheme(
        <HomeTabBar
          state={{ index: 0, routes: [{ name: 'team' }, { name: 'settings' }] }}
          navigation={{ navigate: mockNavigate }}
        />,
      );

      const json = collectText(activeComponent!.toJSON());
      expect(json).toContain('Team');
      expect(json).toContain('Settings');
      expect(json).toContain('Schedule');
      expect(json).toContain('Activity');

      const settingsTab = activeComponent!.root.findByProps({ testID: 'nav-tab-settings' });
      await act(async () => {
        settingsTab.props.onPress();
      });
      expect(mockNavigate).toHaveBeenCalledWith('settings');
    });

    it('declares home routes in Schedule, Team, Activity, Settings order', async () => {
      jest.spyOn(apiClient, 'get').mockResolvedValue(
        buildMe('u_owner_1', 'olivia.owner@example.com', 'team_harbour', 'Harbour Bistro', 'OWNER'),
      );
      await renderWithTheme(<HomeTabsLayout />);
      const screens = activeComponent!.root.findAll((node) => String(node.type) === 'TabsScreen');
      expect(screens.map((node) => node.props.name)).toEqual([
        'index', 'schedule', 'team', 'activity', 'settings',
      ]);
    });

    it('redirects /home index immediately to the Team tab (/home/team)', async () => {
      await renderWithTheme(<HomeIndexRedirect />);
      const redirectEl = activeComponent!.root.findByType('Redirect' as unknown as React.ComponentType<{ href: string }>);
      expect(redirectEl.props.href).toBe('/home/schedule');
    });

    it('shows Splash only on cold start and shows plain spinner without Splash during sign-in while still routing teamless users to /start', async () => {
      jest.spyOn(apiClient, 'get').mockImplementation(() => new Promise(() => {}));

      // Cold start -> Splash holds while /me resolves
      await act(async () => {
        useAuthStore.setState({
          activeTeamId: null,
          needsFirstRunCheck: true,
          firstRunCheckSource: 'cold_start',
          firstRunSkippedUserId: null,
        });
      });
      await renderWithTheme(<HomeTabsLayout />);
      expect(activeComponent!.root.findByProps({ testID: 'home-loading-splash' })).toBeDefined();
      expect(activeComponent!.root.findAllByProps({ testID: 'home-loading-spinner' })).toHaveLength(0);

      await act(async () => {
        activeComponent?.unmount();
        queryClient.clear();
        mockRouter.replace.mockClear();
      });

      // Sign-in transition (login, verification link, magic link) -> plain spinner, never Splash
      await act(async () => {
        await useAuthStore.getState().setSession({
          accessToken: 'acc_signin',
          refreshToken: 'ref_signin',
          user: { id: 'u_owner_1', email: 'olivia.owner@example.com' },
        });
      });
      await renderWithTheme(<HomeTabsLayout />);
      expect(activeComponent!.root.findByProps({ testID: 'home-loading-spinner' })).toBeDefined();
      expect(activeComponent!.root.findAllByProps({ testID: 'home-loading-splash' })).toHaveLength(0);

      // Clean settle with teamless /me -> routes cleanly to /start
      await act(async () => {
        activeComponent?.unmount();
        queryClient.clear();
        mockRouter.replace.mockClear();
      });
      jest.spyOn(apiClient, 'get').mockResolvedValue({
        user: { id: 'u_owner_1', email: 'olivia.owner@example.com', emailVerifiedAt: '2026-12-01T00:00:00.000Z', createdAt: '' },
        memberships: [],
      });
      await act(async () => {
        await useAuthStore.getState().setSession({
          accessToken: 'acc_teamless',
          refreshToken: 'ref_teamless',
          user: { id: 'u_owner_1', email: 'olivia.owner@example.com' },
        });
      });
      await renderWithTheme(<HomeTabsLayout />);
      expect(mockRouter.replace).toHaveBeenCalledWith('/start');
    });

    it('routes /home tabs container to /start when first-run check is pending, keeps tabs when skipped, and sets activeTeamId when memberships exist', async () => {
      useAuthStore.setState({
        activeTeamId: null,
        needsFirstRunCheck: true,
        firstRunSkippedUserId: null,
      });
      jest.spyOn(apiClient, 'get').mockResolvedValue({
        user: { id: 'u_owner_1', email: 'olivia.owner@example.com', emailVerifiedAt: null, createdAt: '' },
        memberships: [],
      });
      await renderWithTheme(<HomeTabsLayout />);
      expect(mockRouter.replace).toHaveBeenCalledWith('/start');

      await act(async () => {
        activeComponent?.unmount();
        queryClient.clear();
        mockRouter.replace.mockClear();
        useAuthStore.setState({
          activeTeamId: null,
          needsFirstRunCheck: false,
          firstRunSkippedUserId: 'u_owner_1',
        });
      });

      await renderWithTheme(<HomeTabsLayout />);
      expect(mockRouter.replace).not.toHaveBeenCalled();
      expect(activeComponent!.root.findByProps({ testID: 'home-tab-bar' })).toBeDefined();

      await act(async () => {
        activeComponent?.unmount();
        queryClient.clear();
        useAuthStore.setState({ activeTeamId: null });
      });

      jest.spyOn(apiClient, 'get').mockResolvedValue(
        buildMe('u_owner_1', 'olivia.owner@example.com', 'team_harbour', 'Harbour Bistro', 'OWNER'),
      );
      await renderWithTheme(<HomeTabsLayout />);
      expect(useAuthStore.getState().activeTeamId).toBe('team_harbour');
      expect(activeComponent!.root.findByProps({ testID: 'home-tab-bar' })).toBeDefined();
    });

    it('lands on /home (Team tab container) after sign-in and after create-team', async () => {
      jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
        accessToken: 'acc_1',
        refreshToken: 'ref_1',
        user: { id: 'u_owner_1', email: 'olivia.owner@example.com' },
      });

      await act(async () => {
        useAuthStore.setState({ status: 'signedOut', user: null, accessToken: null });
      });

      await renderWithTheme(<LoginScreen />);
      const emailField = activeComponent!.root.findByProps({ testID: 'login-email-input' });
      const passField = activeComponent!.root.findByProps({ testID: 'login-password-input' });
      const submitBtn = activeComponent!.root.findByProps({ testID: 'login-submit-button' });

      await act(async () => {
        emailField.props.onChangeText('olivia.owner@example.com');
        passField.props.onChangeText('ValidPassword1!');
      });
      await act(async () => {
        await submitBtn.props.onPress();
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/home');

      jest.clearAllMocks();
      await act(async () => {
        activeComponent?.unmount();
        useAuthStore.setState({
          status: 'signedIn',
          user: { id: 'u_owner_1', email: 'olivia.owner@example.com' },
          accessToken: 'acc_1',
        });
      });

      jest.spyOn(apiClient, 'get').mockResolvedValue({
        user: { id: 'u_owner_1', email: 'olivia.owner@example.com', emailVerifiedAt: null, createdAt: '' },
        memberships: [],
      });
      jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
        id: 'team_new',
        name: 'Harbour Cafe',
        timeZone: 'Europe/London',
        status: 'ACTIVE',
        role: 'OWNER',
        createdAt: '2026-11-26T12:00:00.000Z',
      });

      await renderWithTheme(<CreateTeamScreen />);
      const nameInput = activeComponent!.root.findByProps({ label: 'Team name' });
      await act(async () => {
        nameInput.props.onChangeText('Harbour Cafe');
      });
      const createBtn = activeComponent!.root.findByProps({ testID: 'create-team-submit-button' });
      await act(async () => {
        await createBtn.props.onPress();
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
    });
  });

  describe('2. Team Roster, Ordering, Role Badges, Pull-to-Refresh & States', () => {
    it('renders team name, sorted Members (Owner, Manager, Staff, then createdAt), role badges, and "You" tag', async () => {
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint: string) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_mgr_1', 'maya.manager@example.com', 'team_harbour', 'Harbour Bistro', 'MANAGER');
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return sampleMembers;
        }
        throw new Error(`Unexpected endpoint: ${endpoint}`);
      });

      await act(async () => {
        useAuthStore.setState({
          user: { id: 'u_mgr_1', email: 'maya.manager@example.com' },
        });
      });

      await renderWithTheme(<TeamScreen />);

      const tree = activeComponent!.toJSON()!;
      const json = collectText(tree);
      expect(json).toContain('Harbour Bistro');
      expect(json).toContain('Members');
      expect(json).toContain('Owner');
      expect(json).toContain('Manager');
      expect(json).toContain('Staff');

      // Verify sorting: Owner -> Manager -> early Staff -> late Staff
      const positions = findTextOrder(tree, [
        'olivia.owner@example.com',
        'maya.manager@example.com',
        'alex.staff@example.com',
        'zara.staff@example.com',
      ]);
      expect(positions[0]).toBeGreaterThan(-1);
      expect(positions[0]).toBeLessThan(positions[1]);
      expect(positions[1]).toBeLessThan(positions[2]);
      expect(positions[2]).toBeLessThan(positions[3]);

      // Verify "You" tag appears on Manager's own row and not on others
      expect(activeComponent!.root.findAllByProps({ testID: 'member-you-tag-u_mgr_1' }).length).toBeGreaterThan(0);
      expect(activeComponent!.root.findAllByProps({ testID: 'member-you-tag-u_owner_1' })).toHaveLength(0);
    });

    it('renders error state with working Retry button and supports pull-to-refresh', async () => {
      let shouldFail = true;
      const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint: string) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_owner_1', 'olivia.owner@example.com', 'team_harbour', 'Harbour Bistro', 'OWNER');
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          if (shouldFail) {
            throw new Error('Network unreachable');
          }
          return sampleMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/invites') {
          return [];
        }
        throw new Error(`Unexpected endpoint: ${endpoint}`);
      });

      await renderWithTheme(<TeamScreen />);
      const teamErr = activeComponent!.root.findByProps({ testID: 'team-error-state' });
      expect(teamErr).toBeDefined();
      expect(StyleSheet.flatten(teamErr.props.style).paddingHorizontal).toBe(0);

      shouldFail = false;
      const retryBtn = activeComponent!.root.findByProps({ testID: 'team-retry-button' });
      expect(retryBtn.props.fullWidth).toBe(true);
      await act(async () => {
        await retryBtn.props.onPress();
      });
      await settle();
      expect(collectText(activeComponent!.toJSON())).toContain('olivia.owner@example.com');

      const callsBeforeRefresh = getSpy.mock.calls.length;
      const refreshControl = activeComponent!.root.findByType(RefreshControl);
      await act(async () => {
        await refreshControl.props.onRefresh();
      });
      expect(getSpy.mock.calls.length).toBeGreaterThan(callsBeforeRefresh);
    });
  });

  describe('3. Owner-Only Invite Controls vs Manager/Staff Isolation', () => {
    it('shows Invite member and Pending invites for Owner, including "No pending invites." empty state', async () => {
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint: string) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_owner_1', 'olivia.owner@example.com', 'team_harbour', 'Harbour Bistro', 'OWNER');
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return sampleMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/invites') {
          return [];
        }
        throw new Error(`Unexpected endpoint: ${endpoint}`);
      });

      await renderWithTheme(<TeamScreen />);

      expect(activeComponent!.root.findByProps({ testID: 'team-invite-member-button' })).toBeDefined();
      expect(activeComponent!.root.findByProps({ testID: 'pending-invites-section' })).toBeDefined();
      expect(collectText(activeComponent!.toJSON())).toContain('No pending invites.');
    });

    it('hides Invite member and Pending invites for Manager and Staff, and never calls invite routes', async () => {
      for (const role of ['MANAGER', 'STAFF'] as const) {
        const userId = role === 'MANAGER' ? 'u_mgr_1' : 'u_staff_1';
        const email = role === 'MANAGER' ? 'maya.manager@example.com' : 'alex.staff@example.com';

        await act(async () => {
          useAuthStore.setState({ user: { id: userId, email } });
          queryClient.clear();
        });

        const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint: string) => {
          if (endpoint === '/api/v1/me') {
            return buildMe(userId, email, 'team_harbour', 'Harbour Bistro', role);
          }
          if (endpoint === '/api/v1/teams/team_harbour/members') {
            return sampleMembers;
          }
          throw new Error(`Unexpected invite/other call for ${role}: ${endpoint}`);
        });

        await renderWithTheme(<TeamScreen />);

        expect(activeComponent!.root.findAllByProps({ testID: 'team-invite-member-button' })).toHaveLength(0);
        expect(activeComponent!.root.findAllByProps({ testID: 'pending-invites-section' })).toHaveLength(0);
        const calledEndpoints = getSpy.mock.calls.map((c) => c[0]);
        expect(calledEndpoints.some((e) => String(e).includes('/invites'))).toBe(false);

        await act(async () => {
          activeComponent?.unmount();
        });
        activeComponent = undefined;
        jest.restoreAllMocks();
      }
    });

    it('vertically centers the pending invite role pill against the two-line invite row', async () => {
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint: string) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_owner_1', 'olivia.owner@example.com', 'team_harbour', 'Harbour Bistro', 'OWNER');
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return sampleMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/invites') {
          return sampleInvites;
        }
        throw new Error(`Unexpected endpoint: ${endpoint}`);
      });

      await renderWithTheme(<TeamScreen />);

      const listItemNodes = activeComponent!.root.findAllByProps({
        testID: `pending-invite-listitem-${sampleInvites[0].id}`,
      });
      const listItemHost = listItemNodes.find((node) => typeof node.type === 'string');
      expect(listItemHost).toBeDefined();
      const rowStyle = StyleSheet.flatten(listItemHost!.props.style);
      expect(rowStyle.flexDirection).toBe('row');
      expect(rowStyle.alignItems).toBe('center');

      const trailingNodes = activeComponent!.root.findAllByProps({
        testID: `pending-invite-listitem-${sampleInvites[0].id}-trailing`,
      });
      const trailingWrap = trailingNodes.find((node) => typeof node.type === 'string');
      expect(trailingWrap).toBeDefined();
      const trailingStyle = StyleSheet.flatten(trailingWrap!.props.style);
      expect(trailingStyle.alignItems).toBe('center');
      expect(trailingStyle.justifyContent).toBe('center');
      expect(trailingStyle.alignSelf).toBeUndefined();

      const badge = activeComponent!.root.findByProps({
        testID: `pending-invite-role-badge-${sampleInvites[0].id}`,
      });
      expect(badge).toBeDefined();
    });
  });

  describe('4. Invite Sheet Flow, Double-Tap Lock, and All Error Cases', () => {
    async function openOwnerInviteSheet(invitesList: PendingInvite[] = sampleInvites) {
      let currentInvites = [...invitesList];
      const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint: string) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_owner_1', 'olivia.owner@example.com', 'team_harbour', 'Harbour Bistro', 'OWNER');
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return sampleMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/invites') {
          return currentInvites;
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await renderWithTheme(<TeamScreen />);
      const inviteBtn = activeComponent!.root.findByProps({ testID: 'team-invite-member-button' });
      await act(async () => {
        inviteBtn.props.onPress();
      });

      return {
        getSpy,
        setInvites: (next: PendingInvite[]) => {
          currentInvites = next;
        },
      };
    }

    it('validates email, prevents double-tap duplicate submits, trims/lowercases, closes sheet, refetches, and shows wrapping toast', async () => {
      const { getSpy, setInvites } = await openOwnerInviteSheet([]);

      const sendBtn = activeComponent!.root.findByProps({ testID: 'invite-send-button' });
      expect(sendBtn.props.disabled).toBe(true);

      const emailInput = activeComponent!.root.findByProps({ testID: 'invite-email-input' });
      await act(async () => {
        emailInput.props.onChangeText('not-an-email');
      });
      expect(activeComponent!.root.findByProps({ testID: 'invite-send-button' }).props.disabled).toBe(false);

      const postSpy = jest.spyOn(apiClient, 'post');
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'invite-send-button' }).props.onPress();
      });
      expect(collectText(activeComponent!.toJSON())).toContain('Enter a valid email address.');
      expect(postSpy).not.toHaveBeenCalled();

      // Switch role to Manager and enter padded mixed-case email
      const managerSegment = activeComponent!.root.findByProps({ testID: 'invite-role-manager' });
      await act(async () => {
        managerSegment.props.onPress();
        activeComponent!.root
          .findByProps({ testID: 'invite-email-input' })
          .props.onChangeText('  Very.Long.NewHire.Address@Example.COM  ');
      });

      let resolvePost!: (val: PendingInvite) => void;
      postSpy.mockImplementationOnce(
        () =>
          new Promise<PendingInvite>((res) => {
            resolvePost = res;
          }),
      );

      const createdInvite: PendingInvite = {
        id: 'inv_new',
        teamId: 'team_harbour',
        email: 'very.long.newhire.address@example.com',
        role: 'MANAGER',
        expiresAt: '2026-12-03T12:00:00.000Z',
        createdAt: '2026-11-26T12:00:00.000Z',
      };
      setInvites([createdInvite]);

      // Double tap while in flight -> sends exactly ONE POST
      const invitesGetCountBefore = getSpy.mock.calls.filter((c) => c[0].includes('/invites')).length;
      const sendNow = activeComponent!.root.findByProps({ testID: 'invite-send-button' });
      await act(async () => {
        void sendNow.props.onPress();
        void sendNow.props.onPress();
      });
      expect(postSpy).toHaveBeenCalledTimes(1);
      expect(postSpy).toHaveBeenCalledWith('/api/v1/teams/team_harbour/invites', {
        email: 'very.long.newhire.address@example.com',
        role: 'MANAGER',
      });

      await act(async () => {
        resolvePost(createdInvite);
      });
      await settle();

      expect(activeComponent!.root.findByProps({ testID: 'invite-sheet' }).props.open).toBe(false);
      expect(activeComponent!.root.findAllByProps({ testID: 'invite-email-input' })).toHaveLength(0);
      expect(getSpy.mock.calls.filter((c) => c[0].includes('/invites')).length).toBeGreaterThan(invitesGetCountBefore);
      expect(collectText(activeComponent!.toJSON())).toContain(
        'Invite sent to very.long.newhire.address@example.com.',
      );
    });

    it('handles every error case in InviteSheet (400, 409 pending vs none, 429, 503, network, 404, 401, 403)', async () => {
      // 1. 400 -> server message
      await openOwnerInviteSheet(sampleInvites);
      const postSpy = jest.spyOn(apiClient, 'post').mockRejectedValueOnce(
        new ApiError({
          code: 'VALIDATION_ERROR',
          message: 'That email already belongs to a member of this team.',
          status: 400,
        }),
      );
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'invite-email-input' }).props.onChangeText('dup@example.com');
      });
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'invite-send-button' }).props.onPress();
      });
      expect(collectText(activeComponent!.toJSON())).toContain(
        'That email already belongs to a member of this team.',
      );

      // 2. 409 when pending invites exist -> long message
      postSpy.mockRejectedValueOnce(
        new ApiError({ code: 'SEAT_LIMIT_REACHED', message: 'Full', status: 409 }),
      );
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'invite-send-button' }).props.onPress();
      });
      expect(collectText(activeComponent!.toJSON())).toContain(
        'Your team is full. Cancel an invite or remove a member to make room.',
      );

      // 3. 429 -> Retry-After formatted message
      postSpy.mockRejectedValueOnce(
        new ApiError({ code: 'RATE_LIMITED', message: 'Too fast', status: 429, retryAfter: 120 }),
      );
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'invite-send-button' }).props.onPress();
      });
      expect(collectText(activeComponent!.toJSON())).toContain(
        'Too many invites. Try again in 2 minutes.',
      );

      // 4. 503 -> "Could not send the invite. Try again."
      postSpy.mockRejectedValueOnce(
        new ApiError({ code: 'INTERNAL', message: 'Redis down', status: 503 }),
      );
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'invite-send-button' }).props.onPress();
      });
      expect(collectText(activeComponent!.toJSON())).toContain(
        'Could not send the invite. Try again.',
      );

      // 5. Network failure -> internet connection copy
      postSpy.mockRejectedValueOnce(new TypeError('Network request failed'));
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'invite-send-button' }).props.onPress();
      });
      expect(collectText(activeComponent!.toJSON())).toContain(
        'Unable to connect to server. Please check your internet connection.',
      );

      // 6. 401 -> quiet return, no error shown
      postSpy.mockRejectedValueOnce(
        new ApiError({ code: 'UNAUTHENTICATED', message: 'Expired', status: 401 }),
      );
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'invite-send-button' }).props.onPress();
      });
      expect(activeComponent!.root.findAllByProps({ testID: 'invite-sheet-error' })).toHaveLength(0);

      // 7. 403 -> close sheet and refetch /me
      const getSpyFor403 = jest.spyOn(apiClient, 'get');
      const meCallsBefore403 = getSpyFor403.mock.calls.filter((c) => c[0] === '/api/v1/me').length;
      postSpy.mockRejectedValueOnce(
        new ApiError({ code: 'FORBIDDEN', message: 'Owner only', status: 403 }),
      );
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'invite-send-button' }).props.onPress();
      });
      await settle();
      expect(activeComponent!.root.findByProps({ testID: 'invite-sheet' }).props.open).toBe(false);
      expect(activeComponent!.root.findAllByProps({ testID: 'invite-email-input' })).toHaveLength(0);
      expect(getSpyFor403.mock.calls.filter((c) => c[0] === '/api/v1/me').length).toBeGreaterThan(meCallsBefore403);

      // 8. 409 when 0 pending invites -> short message
      await act(async () => {
        activeComponent?.unmount();
      });
      activeComponent = undefined;
      queryClient.clear();
      jest.restoreAllMocks();

      await openOwnerInviteSheet([]);
      const postZeroSpy = jest.spyOn(apiClient, 'post').mockRejectedValueOnce(
        new ApiError({ code: 'SEAT_LIMIT_REACHED', message: 'Full', status: 409 }),
      );
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'invite-email-input' }).props.onChangeText('full@example.com');
      });
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'invite-send-button' }).props.onPress();
      });
      expect(collectText(activeComponent!.toJSON())).toContain(
        'Your team is full. Remove a member to make room.',
      );
      expect(collectText(activeComponent!.toJSON())).not.toContain('Cancel an invite to make room.');

      // 9. 404 -> closes sheet, refetches /me, stays on Team tab showing teamless empty state when empty
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint: string) => {
        if (endpoint === '/api/v1/me') {
          return {
            user: { id: 'u_owner_1', email: 'olivia.owner@example.com', emailVerifiedAt: null, createdAt: '' },
            memberships: [],
          };
        }
        return [];
      });
      postZeroSpy.mockRejectedValueOnce(
        new ApiError({ code: 'NOT_FOUND', message: 'Team not found', status: 404 }),
      );
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'invite-send-button' }).props.onPress();
      });
      await settle();
      expect(activeComponent!.root.findAllByProps({ testID: 'invite-email-input' })).toHaveLength(0);
      expect(activeComponent!.root.findByProps({ testID: 'team-teamless-empty-state' })).toBeDefined();
      expect(mockRouter.replace).not.toHaveBeenCalledWith('/create-team');
    });
  });

  describe('5. Cancel Invite Confirmation, Silent 404, and Settings Cache Isolation', () => {
    it('supports Keep invite, Cancel invite DELETE + toast, and silent 404 refetch', async () => {
      let currentInvites = [...sampleInvites];
      const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint: string) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_owner_1', 'olivia.owner@example.com', 'team_harbour', 'Harbour Bistro', 'OWNER');
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return sampleMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/invites') {
          return currentInvites;
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      const deleteSpy = jest.spyOn(apiClient, 'delete').mockResolvedValue({ id: 'inv_1', revoked: true });

      await renderWithTheme(<TeamScreen />);

      // Open confirmation dialog
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'cancel-invite-inv_1' }).props.onPress();
      });
      const dlgJson = collectText(activeComponent!.toJSON());
      expect(dlgJson).toContain('Cancel invite?');
      expect(dlgJson).toContain('pending.one@example.com will no longer be able to join with this invite.');

      // Tap Keep invite -> closes without calling DELETE
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'cancel-invite-dialog-dismiss' }).props.onPress();
      });
      expect(deleteSpy).not.toHaveBeenCalled();
      expect(activeComponent!.root.findByProps({ testID: 'cancel-invite-dialog' }).props.open).toBe(false);
      expect(activeComponent!.root.findAllByProps({ testID: 'cancel-invite-dialog-confirm' })).toHaveLength(0);

      // Tap Cancel invite -> confirm -> DELETE once, refetches, shows "Invite cancelled."
      currentInvites = [];
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'cancel-invite-inv_1' }).props.onPress();
      });
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'cancel-invite-dialog-confirm' }).props.onPress();
      });
      await settle();
      expect(deleteSpy).toHaveBeenCalledTimes(1);
      expect(deleteSpy).toHaveBeenCalledWith('/api/v1/teams/team_harbour/invites/inv_1');
      expect(collectText(activeComponent!.toJSON())).toContain('Invite cancelled.');

      // Dismiss snackbar and test silent 404 on DELETE
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'team-snackbar-close' }).props.onPress();
      });
      currentInvites = [...sampleInvites];
      const refreshCtrl = activeComponent!.root.findByType(RefreshControl);
      await act(async () => {
        await refreshCtrl.props.onRefresh();
      });

      deleteSpy.mockRejectedValueOnce(
        new ApiError({ code: 'NOT_FOUND', message: 'Invite not found', status: 404 }),
      );
      currentInvites = [];
      const invitesCallsBefore404 = getSpy.mock.calls.filter((c) => c[0].includes('/invites')).length;

      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'cancel-invite-inv_1' }).props.onPress();
      });
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'cancel-invite-dialog-confirm' }).props.onPress();
      });
      await settle();
      expect(activeComponent!.root.findByProps({ testID: 'cancel-invite-dialog' }).props.open).toBe(false);
      expect(activeComponent!.root.findAllByProps({ testID: 'cancel-invite-dialog-confirm' })).toHaveLength(0);
      expect(activeComponent!.root.findAllByProps({ testID: 'team-snackbar' })).toHaveLength(0);
      expect(getSpy.mock.calls.filter((c) => c[0].includes('/invites')).length).toBeGreaterThan(
        invitesCallsBefore404,
      );
    });

    it('clears teamQueryKeys roster/invites on logout & logout-all so a second user never sees the first user roster', async () => {
      // User A views Team A roster & invites
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint: string) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_a', 'usera.owner@example.com', 'team_a', 'Team Alpha', 'OWNER');
        }
        if (endpoint === '/api/v1/teams/team_a/members') {
          return [
            {
              id: 'ma_1',
              userId: 'u_a',
              role: 'OWNER',
              createdAt: '2026-11-24T14:00:00.000Z',
              user: { id: 'u_a', email: 'secret.alpha.member@example.com' },
            },
          ];
        }
        if (endpoint === '/api/v1/teams/team_a/invites') {
          return [
            {
              id: 'inv_a1',
              teamId: 'team_a',
              email: 'secret.alpha.invite@example.com',
              role: 'STAFF',
              expiresAt: '2026-12-03T12:00:00.000Z',
              createdAt: '2026-11-26T12:00:00.000Z',
            },
          ];
        }
        throw new Error(`Unexpected endpoint for User A: ${endpoint}`);
      });

      await act(async () => {
        useAuthStore.setState({
          user: { id: 'u_a', email: 'usera.owner@example.com' },
          activeTeamId: 'team_a',
        });
      });

      await renderWithTheme(<TeamScreen />);
      expect(queryClient.getQueryData(teamQueryKeys.members('team_a'))).toBeDefined();
      expect(queryClient.getQueryData(teamQueryKeys.invites('team_a'))).toBeDefined();
      expect(queryClient.getQueryData(ME_QUERY_KEY)).toBeDefined();

      // Switch to Settings and tap Sign out
      await act(async () => {
        activeComponent?.unmount();
      });
      jest.spyOn(apiClient, 'post').mockResolvedValueOnce({ message: 'Logged out' });

      await renderWithTheme(<SettingsScreen />);
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'home-logout-button' }).props.onPress();
      });

      expect(useAuthStore.getState().status).toBe('signedOut');
      expect(queryClient.getQueryData(teamQueryKeys.members('team_a'))).toBeUndefined();
      expect(queryClient.getQueryData(teamQueryKeys.invites('team_a'))).toBeUndefined();
      expect(queryClient.getQueryData(ME_QUERY_KEY)).toBeUndefined();

      // User B signs in and views Team B -> never sees Team A's members or invites
      await act(async () => {
        activeComponent?.unmount();
        useAuthStore.setState({
          status: 'signedIn',
          user: { id: 'u_b', email: 'userb.owner@example.com' },
          accessToken: 'token_b',
          activeTeamId: null,
        });
      });

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint: string) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_b', 'userb.owner@example.com', 'team_b', 'Team Beta', 'OWNER');
        }
        if (endpoint === '/api/v1/teams/team_b/members') {
          return [
            {
              id: 'mb_1',
              userId: 'u_b',
              role: 'OWNER',
              createdAt: '2026-11-26T12:00:00.000Z',
              user: { id: 'u_b', email: 'userb.owner@example.com' },
            },
          ];
        }
        if (endpoint === '/api/v1/teams/team_b/invites') {
          return [];
        }
        throw new Error(`Unexpected endpoint for User B: ${endpoint}`);
      });

      await renderWithTheme(<TeamScreen />);
      const teamBJson = collectText(activeComponent!.toJSON());
      expect(teamBJson).toContain('Team Beta');
      expect(teamBJson).toContain('userb.owner@example.com');
      expect(teamBJson).not.toContain('secret.alpha.member@example.com');
      expect(teamBJson).not.toContain('secret.alpha.invite@example.com');

      // Also verify logout-all wipes Team B keys
      await act(async () => {
        activeComponent?.unmount();
      });
      jest.spyOn(apiClient, 'post').mockResolvedValueOnce({ message: 'Logged out of all sessions' });
      await renderWithTheme(<SettingsScreen />);
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'home-logout-all-button' }).props.onPress();
      });
      expect(queryClient.getQueryData(teamQueryKeys.members('team_b'))).toBeUndefined();
      expect(queryClient.getQueryData(teamQueryKeys.invites('team_b'))).toBeUndefined();
    });
  });
});
