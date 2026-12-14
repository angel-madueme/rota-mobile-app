/**
 * ROTA — Phase 18a: Team Switcher in Settings Tests
 * Covers:
 * - Settings active-team row: non-tappable (no chevron, no button role) with 1 team; tappable (>= 48dp, chevron-right, accessibilityLabel) with 2+ teams
 * - Modal BottomSheet "Switch team": lists all memberships with StatusBadge role pills and selected fill + "Current team" accessibilityLabel on active row (no check tick)
 * - Opens with fresh GET /api/v1/me refetch (staleTime: 0), showing cached teams immediately during background refresh and Skeleton when empty + loading
 * - Error handling: 401 UNAUTHENTICATED quiet; inline Alert with cached teams (keeping list usable); EmptyState + Retry when uncached
 * - Selecting another team calls resolveActiveMembership, updates authStore activeTeamId, closes sheet, stays on Settings, shows snackbar; tapping active team only closes sheet
 * - Cross-tab Team screen sync: Owner on Team A vs Staff on Team B permissions & data isolation, plus open sheets/dialogs closing across team switches
 * - Accessibility labels, >= 48dp targets, and fontScale >= 1.3 resilience
 */

import React from 'react';
import { PixelRatio, StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { ThemeProvider } from '../src/theme';
import { darkColors, lightColors } from '../src/theme/colors';
import { Icon } from '../src/components/core/Icon';
import { RemovedNoticeHost } from '../src/components/rota/people/RemovedFromTeamDialog';
import { TeamSwitcherSheet } from '../src/components/rota/people/TeamSwitcherSheet';
import { useAuthStore } from '../src/lib/authStore';
import { queryClient } from '../src/lib/queryClient';
import { apiClient, ApiError } from '../src/lib/apiClient';
import {
  resetRemovedNoticeStore,
  useRemovedNoticeStore,
} from '../src/lib/removedNoticeStore';
import { clearToast } from '../src/lib/toastStore';
import * as teamsModule from '../src/lib/teams';
import {
  type MeData,
  type PendingInvite,
  type TeamMember,
  type TeamMembership,
  type TeamRole,
} from '../src/lib/teams';
import SettingsScreen from '../src/app/home/settings';
import TeamScreen from '../src/app/home/team';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
};

jest.mock('expo-router', () => {
  const mockReact = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => ({}),
    usePathname: () => '/home/settings',
    useFocusEffect: (cb: () => void) => {
      mockReact.useEffect(() => {
        cb();
      }, [cb]);
    },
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

function buildMembership(
  teamId: string,
  teamName: string,
  role: TeamRole,
  userId = 'u_user_1',
): TeamMembership {
  return {
    id: `mem_${teamId}_${userId}`,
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
  };
}

function buildMe(
  userId: string,
  email: string,
  memberships: TeamMembership[],
): MeData {
  return {
    user: {
      id: userId,
      email,
      emailVerifiedAt: '2026-11-24T12:00:00.000Z',
      createdAt: '2026-11-24T12:00:00.000Z',
    },
    memberships,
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

function findTestNode(root: renderer.ReactTestInstance, testID: string) {
  return root.findAllByProps({ testID })[0];
}

function findHostNode(root: renderer.ReactTestInstance, testID: string) {
  const matches = root.findAllByProps({ testID });
  return (
    matches.find((n) => n.props.accessibilityRole === 'button') ??
    matches[matches.length - 1]
  );
}

function isModalOpen(root: renderer.ReactTestInstance, testID: string): boolean {
  return root.findAllByProps({ testID, accessibilityViewIsModal: true }).length > 0;
}

describe('Phase 18a: Team Switcher in Settings', () => {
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

  async function settle(rounds = 4) {
    for (let i = 0; i < rounds; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
    }
  }

  function setSignedIn(userId: string, email: string, activeTeamId: string | null) {
    useAuthStore.setState({
      status: 'signedIn',
      user: { id: userId, email },
      accessToken: 'test-access-token',
      activeTeamId,
      teamSwitchEpoch: 0,
    });
  }

  function renderWithTheme(node: React.ReactElement) {
    return renderer.create(<ThemeProvider>{node}</ThemeProvider>);
  }

  const membershipOwnerA = buildMembership('team_a', 'Harbour Bistro', 'OWNER');
  const membershipStaffB = buildMembership('team_b', 'Oakridge Bakery', 'STAFF');
  const membershipManagerC = buildMembership('team_c', 'Northside Clinic', 'MANAGER');

  const teamAMembers: TeamMember[] = [
    {
      id: 'm_a_owner',
      userId: 'u_user_1',
      role: 'OWNER',
      createdAt: '2026-11-24T14:00:00.000Z',
      user: { id: 'u_user_1', email: 'alex.multi@example.com' },
    },
    {
      id: 'm_a_staff',
      userId: 'u_staff_a',
      role: 'STAFF',
      createdAt: '2026-11-24T15:00:00.000Z',
      user: { id: 'u_staff_a', email: 'teama.only@example.com' },
    },
  ];

  const teamAInvites: PendingInvite[] = [
    {
      id: 'inv_team_a_1',
      teamId: 'team_a',
      email: 'pending.teama@example.com',
      role: 'STAFF',
      expiresAt: '2026-12-10T12:00:00.000Z',
      createdAt: '2026-12-01T12:00:00.000Z',
    },
  ];

  const teamBMembers: TeamMember[] = [
    {
      id: 'm_b_owner',
      userId: 'u_owner_b',
      role: 'OWNER',
      createdAt: '2026-11-24T13:00:00.000Z',
      user: { id: 'u_owner_b', email: 'boss.bakery@example.com' },
    },
    {
      id: 'm_b_staff',
      userId: 'u_user_1',
      role: 'STAFF',
      createdAt: '2026-11-25T10:00:00.000Z',
      user: { id: 'u_user_1', email: 'alex.multi@example.com' },
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    queryClient.clear();
    clearToast();
    resetRemovedNoticeStore();
    mockSecureStorage.clear();
    useAuthStore.setState({
      status: 'signedOut',
      user: null,
      accessToken: null,
      activeTeamId: null,
      teamSwitchEpoch: 0,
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
    clearToast();
    resetRemovedNoticeStore();
    jest.restoreAllMocks();
  });

  describe('Settings active-team row gating & accessibility', () => {
    it('shows the active team row without chevron or tap when the user belongs to one team', async () => {
      setSignedIn('u_user_1', 'alex.multi@example.com', 'team_a');

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_user_1', 'alex.multi@example.com', [membershipOwnerA]);
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderWithTheme(<SettingsScreen />);
      });
      await settle();

      expect(findTestNode(activeComponent!.root, 'home-team-name').props.children).toBe(
        'Harbour Bistro',
      );
      expect(
        activeComponent!.root.findAllByProps({ testID: 'settings-switch-team-row' }),
      ).toHaveLength(0);
      expect(
        activeComponent!.root
          .findAllByType(Icon)
          .filter((icon) => icon.props.name === 'chevron-right'),
      ).toHaveLength(0);
      expect(isModalOpen(activeComponent!.root, 'switch-team-sheet')).toBe(false);
    });

    it('renders a tappable row with chevron, accessibilityLabel, and >= 48dp touch target when user has 2+ teams', async () => {
      setSignedIn('u_user_1', 'alex.multi@example.com', 'team_a');

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_user_1', 'alex.multi@example.com', [
            membershipOwnerA,
            membershipStaffB,
          ]);
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderWithTheme(<SettingsScreen />);
      });
      await settle();

      const switchRow = findHostNode(activeComponent!.root, 'settings-switch-team-row');
      expect(switchRow.props.accessibilityRole).toBe('button');
      expect(switchRow.props.accessibilityLabel).toBe(
        'Switch team, current team Harbour Bistro',
      );
      const rowStyle = StyleSheet.flatten(
        typeof switchRow.props.style === 'function'
          ? switchRow.props.style({ pressed: false })
          : switchRow.props.style,
      );
      expect(rowStyle.minHeight).toBeGreaterThanOrEqual(48);
      expect(
        switchRow
          .findAllByType(Icon)
          .filter((icon) => icon.props.name === 'chevron-right'),
      ).toHaveLength(1);
    });
  });

  describe('Switch team sheet listing, fresh /me refetch & loading states', () => {
    it('lists every team with role pills, marks the active team with selected fill, accessibilityState.selected, and accessibilityLabel (no check tick), and forces a fresh /me refetch while showing cached list', async () => {
      setSignedIn('u_user_1', 'alex.multi@example.com', 'team_a');

      let meCalls = 0;
      let resolveRefresh: ((value: MeData) => void) | null = null;

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          meCalls += 1;
          if (meCalls === 1) {
            return buildMe('u_user_1', 'alex.multi@example.com', [
              membershipOwnerA,
              membershipStaffB,
            ]);
          }
          return await new Promise<MeData>((resolve) => {
            resolveRefresh = resolve;
          });
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderWithTheme(<SettingsScreen />);
      });
      await settle();
      expect(meCalls).toBe(1);

      const switchRow = findHostNode(activeComponent!.root, 'settings-switch-team-row');
      await act(async () => {
        switchRow.props.onPress();
      });

      // Even though /me cache is fresh (< 5m staleTime), opening must force a fresh /me fetch.
      expect(meCalls).toBe(2);
      expect(isModalOpen(activeComponent!.root, 'switch-team-sheet')).toBe(true);
      expect(collectText(activeComponent!.toJSON())).toContain('Switch team');
      // Cached teams appear immediately while refresh is in flight (no Skeleton).
      expect(
        activeComponent!.root.findAllByProps({ testID: 'switch-team-skeleton' }),
      ).toHaveLength(0);
      expect(
        collectText(findTestNode(activeComponent!.root, 'switch-team-row-team_a')),
      ).toContain('Harbour Bistro');
      expect(
        collectText(findTestNode(activeComponent!.root, 'switch-team-row-team_b')),
      ).toContain('Oakridge Bakery');

      // Fresh /me resolves with an updated 3rd team (Manager role).
      await act(async () => {
        resolveRefresh?.(
          buildMe('u_user_1', 'alex.multi@example.com', [
            membershipOwnerA,
            membershipStaffB,
            membershipManagerC,
          ]),
        );
      });
      await settle(2);

      const rowA = findHostNode(activeComponent!.root, 'switch-team-row-team_a');
      const rowB = findHostNode(activeComponent!.root, 'switch-team-row-team_b');
      const rowC = findHostNode(activeComponent!.root, 'switch-team-row-team_c');

      expect(rowA.props.accessibilityLabel).toBe('Current team');
      expect(rowA.props.accessibilityState).toEqual({ selected: true });
      expect(rowB.props.accessibilityLabel).toBeUndefined();
      expect(rowB.props.accessibilityState).toEqual({ selected: false });
      expect(rowC.props.accessibilityLabel).toBeUndefined();
      expect(rowC.props.accessibilityState).toEqual({ selected: false });

      const rowAStyle = StyleSheet.flatten(
        typeof rowA.props.style === 'function'
          ? rowA.props.style({ pressed: false })
          : rowA.props.style,
      );
      expect(rowAStyle.backgroundColor).toBe(lightColors.secondaryContainer);

      expect(rowA.findAllByType(Icon).filter((i) => i.props.name === 'check')).toHaveLength(0);
      expect(rowB.findAllByType(Icon).filter((i) => i.props.name === 'check')).toHaveLength(0);
      expect(rowC.findAllByType(Icon).filter((i) => i.props.name === 'check')).toHaveLength(0);

      const badgeA = findTestNode(activeComponent!.root, 'switch-team-role-team_a');
      const badgeB = findTestNode(activeComponent!.root, 'switch-team-role-team_b');
      const badgeC = findTestNode(activeComponent!.root, 'switch-team-role-team_c');

      expect(collectText(badgeA)).toContain('Owner');
      expect(collectText(badgeB)).toContain('Staff');
      expect(collectText(badgeC)).toContain('Manager');

      expect(
        badgeA.findAllByProps({}).some((n) => {
          const flat = StyleSheet.flatten(n.props.style);
          return (
            flat?.backgroundColor === lightColors.surfaceContainerLowest ||
            flat?.backgroundColor === darkColors.surfaceContainerLowest
          );
        }),
      ).toBe(true);
      expect(
        badgeA.findAllByProps({}).some((n) => {
          const flat = StyleSheet.flatten(n.props.style);
          return flat?.backgroundColor === lightColors.roleOwnerBg || flat?.backgroundColor === darkColors.roleOwnerBg;
        }),
      ).toBe(false);
      expect(
        badgeA.findAllByProps({}).some((n) => {
          const flat = StyleSheet.flatten(n.props.style);
          return flat?.color === lightColors.roleOwnerFg || flat?.color === darkColors.roleOwnerFg;
        }),
      ).toBe(true);
      expect(
        badgeB.findAllByProps({}).some((n) => {
          const flat = StyleSheet.flatten(n.props.style);
          return flat?.backgroundColor === lightColors.roleStaffBg || flat?.backgroundColor === darkColors.roleStaffBg;
        }),
      ).toBe(true);
      expect(
        badgeC.findAllByProps({}).some((n) => {
          const flat = StyleSheet.flatten(n.props.style);
          return flat?.backgroundColor === lightColors.roleManagerBg || flat?.backgroundColor === darkColors.roleManagerBg;
        }),
      ).toBe(true);
    });

    it('renders Skeleton rows when opened with no cached teams yet', async () => {
      await act(async () => {
        activeComponent = renderWithTheme(
          <TeamSwitcherSheet
            open
            memberships={[]}
            activeTeamId={null}
            loading
            hasError={false}
            onRetry={jest.fn()}
            onSelectTeam={jest.fn()}
            onClose={jest.fn()}
          />,
        );
      });

      expect(isModalOpen(activeComponent!.root, 'switch-team-sheet')).toBe(true);
      expect(findTestNode(activeComponent!.root, 'switch-team-skeleton')).toBeDefined();
    });
  });

  describe('Error states on refresh', () => {
    it('keeps cached list visible and shows inline Alert on refresh error, while still allowing switch', async () => {
      setSignedIn('u_user_1', 'alex.multi@example.com', 'team_a');

      let meCalls = 0;
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          meCalls += 1;
          if (meCalls === 1) {
            return buildMe('u_user_1', 'alex.multi@example.com', [
              membershipOwnerA,
              membershipStaffB,
            ]);
          }
          throw new Error('Network unavailable');
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderWithTheme(<SettingsScreen />);
      });
      await settle();

      await act(async () => {
        findHostNode(activeComponent!.root, 'settings-switch-team-row').props.onPress();
      });
      await settle();

      const alert = findTestNode(activeComponent!.root, 'switch-team-refresh-error');
      expect(alert.props.tone).toBe('error');
      expect(alert.props.title).toBe(
        'Could not refresh your teams. Check your connection and try again.',
      );
      expect(findHostNode(activeComponent!.root, 'switch-team-row-team_b')).toBeDefined();

      // Still allows switching using the cached team row.
      await act(async () => {
        findHostNode(activeComponent!.root, 'switch-team-row-team_b').props.onPress();
      });
      await settle(2);

      expect(useAuthStore.getState().activeTeamId).toBe('team_b');
      expect(isModalOpen(activeComponent!.root, 'switch-team-sheet')).toBe(false);
      expect(findTestNode(activeComponent!.root, 'settings-snackbar').props.message).toBe(
        'Switched to Oakridge Bakery.',
      );
    });

    it('shows EmptyState and Retry when refresh fails with nothing cached, and recovers on Retry', async () => {
      const retryMock = jest.fn();
      await act(async () => {
        activeComponent = renderWithTheme(
          <TeamSwitcherSheet
            open
            memberships={[]}
            activeTeamId={null}
            loading={false}
            hasError
            onRetry={retryMock}
            onSelectTeam={jest.fn()}
            onClose={jest.fn()}
          />,
        );
      });

      const standaloneEmpty = findTestNode(activeComponent!.root, 'switch-team-error-empty');
      expect(standaloneEmpty.props.tone).toBe('error');
      expect(standaloneEmpty.props.title).toBe('Could not load teams');
      expect(standaloneEmpty.props.children).toBe('Check your connection and try again.');

      const standaloneRetry = findTestNode(activeComponent!.root, 'switch-team-retry-button');
      expect(collectText(standaloneRetry)).toContain('Retry');
      expect(standaloneRetry.props.size).toBe('sheet');
      expect(standaloneRetry.props.fullWidth).toBe(true);
      await act(async () => {
        standaloneRetry.props.onPress();
      });
      expect(retryMock).toHaveBeenCalledTimes(1);

      await act(async () => {
        activeComponent?.unmount();
      });
      activeComponent = undefined;

      // Also verify end-to-end SettingsScreen recovery when no cached teams remain during refresh.
      setSignedIn('u_user_1', 'alex.multi@example.com', 'team_a');

      let rejectPending: (() => void) | null = null;
      let meCalls = 0;
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          meCalls += 1;
          if (meCalls === 1) {
            return buildMe('u_user_1', 'alex.multi@example.com', [
              membershipOwnerA,
              membershipStaffB,
            ]);
          }
          if (meCalls === 2) {
            return await new Promise<MeData>((_resolve, reject) => {
              rejectPending = () => reject(new Error('Offline'));
            });
          }
          return buildMe('u_user_1', 'alex.multi@example.com', [
            membershipOwnerA,
            membershipStaffB,
          ]);
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderWithTheme(<SettingsScreen />);
      });
      await settle();

      await act(async () => {
        findHostNode(activeComponent!.root, 'settings-switch-team-row').props.onPress();
        queryClient.setQueryData(
          teamsModule.ME_QUERY_KEY,
          null as unknown as MeData,
        );
      });

      expect(findTestNode(activeComponent!.root, 'switch-team-skeleton')).toBeDefined();

      await act(async () => {
        rejectPending?.();
      });
      await settle(2);

      const empty = findTestNode(activeComponent!.root, 'switch-team-error-empty');
      expect(empty.props.tone).toBe('error');
      expect(empty.props.title).toBe('Could not load teams');
      expect(empty.props.children).toBe('Check your connection and try again.');

      const retryBtn = findTestNode(activeComponent!.root, 'switch-team-retry-button');
      expect(collectText(retryBtn)).toContain('Retry');

      // Tap Retry -> next /me succeeds and recovers team rows.
      await act(async () => {
        retryBtn.props.onPress();
      });
      await settle(2);

      expect(
        activeComponent!.root.findAllByProps({ testID: 'switch-team-error-empty' }),
      ).toHaveLength(0);
      expect(findHostNode(activeComponent!.root, 'switch-team-row-team_a')).toBeDefined();
      expect(findHostNode(activeComponent!.root, 'switch-team-row-team_b')).toBeDefined();
    });

    it('stays quiet on 401 UNAUTHENTICATED without showing alert or empty-state error', async () => {
      setSignedIn('u_user_1', 'alex.multi@example.com', 'team_a');

      let meCalls = 0;
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          meCalls += 1;
          if (meCalls === 1) {
            return buildMe('u_user_1', 'alex.multi@example.com', [
              membershipOwnerA,
              membershipStaffB,
            ]);
          }
          throw new ApiError({
            code: 'UNAUTHENTICATED',
            message: 'Session expired',
            status: 401,
          });
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderWithTheme(<SettingsScreen />);
      });
      await settle();

      await act(async () => {
        findHostNode(activeComponent!.root, 'settings-switch-team-row').props.onPress();
      });
      await settle();

      expect(
        activeComponent!.root.findAllByProps({ testID: 'switch-team-refresh-error' }),
      ).toHaveLength(0);
      expect(
        activeComponent!.root.findAllByProps({ testID: 'switch-team-error-empty' }),
      ).toHaveLength(0);
      expect(
        activeComponent!.root.findAllByProps({ testID: 'settings-snackbar' }),
      ).toHaveLength(0);
    });
  });

  describe('Selecting a team & snackbar behavior', () => {
    it('resolves via resolveActiveMembership, switches activeTeamId, closes sheet, stays on Settings, and shows snackbar', async () => {
      setSignedIn('u_user_1', 'alex.multi@example.com', 'team_a');
      const resolveSpy = jest.spyOn(teamsModule, 'resolveActiveMembership');

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_user_1', 'alex.multi@example.com', [
            membershipOwnerA,
            membershipStaffB,
          ]);
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderWithTheme(<SettingsScreen />);
      });
      await settle();

      await act(async () => {
        findHostNode(activeComponent!.root, 'settings-switch-team-row').props.onPress();
      });
      await settle();

      await act(async () => {
        findHostNode(activeComponent!.root, 'switch-team-row-team_b').props.onPress();
      });
      await settle(2);

      expect(resolveSpy).toHaveBeenCalledWith(expect.anything(), 'team_b');
      expect(useAuthStore.getState().activeTeamId).toBe('team_b');
      expect(isModalOpen(activeComponent!.root, 'switch-team-sheet')).toBe(false);
      expect(findTestNode(activeComponent!.root, 'home-team-name').props.children).toBe(
        'Oakridge Bakery',
      );
      expect(findTestNode(activeComponent!.root, 'home-user-role').props.children).toBe(
        'STAFF',
      );
      expect(mockRouter.replace).not.toHaveBeenCalled();
      expect(mockRouter.push).not.toHaveBeenCalled();

      const snackbar = findTestNode(activeComponent!.root, 'settings-snackbar');
      expect(snackbar.props.message).toBe('Switched to Oakridge Bakery.');
    });

    it('closes the sheet with no snackbar and no activeTeamId change when tapping the active team', async () => {
      setSignedIn('u_user_1', 'alex.multi@example.com', 'team_a');

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_user_1', 'alex.multi@example.com', [
            membershipOwnerA,
            membershipStaffB,
          ]);
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderWithTheme(<SettingsScreen />);
      });
      await settle();

      const initialEpoch = useAuthStore.getState().teamSwitchEpoch;

      await act(async () => {
        findHostNode(activeComponent!.root, 'settings-switch-team-row').props.onPress();
      });
      await settle();

      await act(async () => {
        findHostNode(activeComponent!.root, 'switch-team-row-team_a').props.onPress();
      });
      await settle(2);

      expect(isModalOpen(activeComponent!.root, 'switch-team-sheet')).toBe(false);
      expect(useAuthStore.getState().activeTeamId).toBe('team_a');
      expect(useAuthStore.getState().teamSwitchEpoch).toBe(initialEpoch);
      expect(
        activeComponent!.root.findAllByProps({ testID: 'settings-snackbar' }),
      ).toHaveLength(0);
    });
  });

  describe('Cross-tab Team screen permission update & stale modal cleanup', () => {
    it('switches Owner view (Team A) to Staff view (Team B) with zero leaked roster or invites, and closes open InviteSheet across switch', async () => {
      setSignedIn('u_user_1', 'alex.multi@example.com', 'team_a');

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_user_1', 'alex.multi@example.com', [
            membershipOwnerA,
            membershipStaffB,
          ]);
        }
        if (endpoint === '/api/v1/teams/team_a/members') return teamAMembers;
        if (endpoint === '/api/v1/teams/team_a/invites') return teamAInvites;
        if (endpoint === '/api/v1/teams/team_b/members') return teamBMembers;
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderWithTheme(
          <>
            <TeamScreen />
            <SettingsScreen />
          </>,
        );
      });
      await settle();

      // Team A (OWNER) shows Owner controls and Team A roster/invites.
      expect(findTestNode(activeComponent!.root, 'team-invite-member-button')).toBeDefined();
      expect(findTestNode(activeComponent!.root, 'pending-invites-section')).toBeDefined();
      expect(findTestNode(activeComponent!.root, 'member-row-u_staff_a')).toBeDefined();
      const teamAStaffRow = findHostNode(activeComponent!.root, 'member-row-u_staff_a');
      expect(
        teamAStaffRow.findAllByType(Icon).filter((i) => i.props.name === 'chevron-right'),
      ).toHaveLength(1);

      // Open InviteSheet on Team A.
      await act(async () => {
        findHostNode(activeComponent!.root, 'team-invite-member-button').props.onPress();
      });
      expect(isModalOpen(activeComponent!.root, 'invite-sheet')).toBe(true);

      // Switch to Team B in Settings.
      await act(async () => {
        findHostNode(activeComponent!.root, 'settings-switch-team-row').props.onPress();
      });
      await settle();
      await act(async () => {
        findHostNode(activeComponent!.root, 'switch-team-row-team_b').props.onPress();
      });
      await settle();

      // InviteSheet is closed and Team tab now shows Staff view for Oakridge Bakery only.
      expect(isModalOpen(activeComponent!.root, 'invite-sheet')).toBe(false);
      expect(
        activeComponent!.root.findAllByProps({ testID: 'team-invite-member-button' }),
      ).toHaveLength(0);
      expect(
        activeComponent!.root.findAllByProps({ testID: 'pending-invites-section' }),
      ).toHaveLength(0);
      expect(
        activeComponent!.root.findAllByProps({ testID: 'member-row-u_staff_a' }),
      ).toHaveLength(0);
      expect(collectText(activeComponent!.toJSON())).not.toContain('teama.only@example.com');
      expect(collectText(activeComponent!.toJSON())).not.toContain('pending.teama@example.com');
      expect(findTestNode(activeComponent!.root, 'member-row-u_owner_b')).toBeDefined();
      expect(collectText(activeComponent!.toJSON())).toContain('boss.bakery@example.com');

      const staffViewRow = findHostNode(activeComponent!.root, 'member-row-u_owner_b');
      expect(staffViewRow.props.accessibilityRole).toBeUndefined();
      expect(
        staffViewRow.findAllByType(Icon).filter((i) => i.props.name === 'chevron-right'),
      ).toHaveLength(0);

      // Switching back to Team A must keep InviteSheet closed.
      await act(async () => {
        findHostNode(activeComponent!.root, 'settings-switch-team-row').props.onPress();
      });
      await settle();
      await act(async () => {
        findHostNode(activeComponent!.root, 'switch-team-row-team_a').props.onPress();
      });
      await settle();

      expect(isModalOpen(activeComponent!.root, 'invite-sheet')).toBe(false);
    });

    it('closes ManageMemberSheet and remove-member-dialog when switching active team', async () => {
      setSignedIn('u_user_1', 'alex.multi@example.com', 'team_a');

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_user_1', 'alex.multi@example.com', [
            membershipOwnerA,
            membershipStaffB,
          ]);
        }
        if (endpoint === '/api/v1/teams/team_a/members') return teamAMembers;
        if (endpoint === '/api/v1/teams/team_a/invites') return teamAInvites;
        if (endpoint === '/api/v1/teams/team_b/members') return teamBMembers;
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderWithTheme(
          <>
            <TeamScreen />
            <SettingsScreen />
          </>,
        );
      });
      await settle();

      // Open ManageMemberSheet then Remove member confirmation dialog.
      await act(async () => {
        findHostNode(activeComponent!.root, 'member-row-u_staff_a').props.onPress();
      });
      expect(isModalOpen(activeComponent!.root, 'manage-member-sheet')).toBe(true);

      await act(async () => {
        findHostNode(activeComponent!.root, 'manage-member-remove-button').props.onPress();
      });
      expect(isModalOpen(activeComponent!.root, 'remove-member-dialog')).toBe(true);

      // Switch to Team B via Settings.
      await act(async () => {
        findHostNode(activeComponent!.root, 'settings-switch-team-row').props.onPress();
      });
      await settle();
      await act(async () => {
        findHostNode(activeComponent!.root, 'switch-team-row-team_b').props.onPress();
      });
      await settle();

      expect(isModalOpen(activeComponent!.root, 'remove-member-dialog')).toBe(false);
      expect(isModalOpen(activeComponent!.root, 'manage-member-sheet')).toBe(false);
    });

    it('closes cancel-invite-dialog when switching active team', async () => {
      setSignedIn('u_user_1', 'alex.multi@example.com', 'team_a');

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_user_1', 'alex.multi@example.com', [
            membershipOwnerA,
            membershipStaffB,
          ]);
        }
        if (endpoint === '/api/v1/teams/team_a/members') return teamAMembers;
        if (endpoint === '/api/v1/teams/team_a/invites') return teamAInvites;
        if (endpoint === '/api/v1/teams/team_b/members') return teamBMembers;
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderWithTheme(
          <RemovedNoticeHost>
            <TeamScreen />
            <SettingsScreen />
          </RemovedNoticeHost>,
        );
      });
      await settle();

      await act(async () => {
        findHostNode(activeComponent!.root, 'cancel-invite-inv_team_a_1').props.onPress();
      });
      expect(isModalOpen(activeComponent!.root, 'cancel-invite-dialog')).toBe(true);

      await act(async () => {
        findHostNode(activeComponent!.root, 'settings-switch-team-row').props.onPress();
      });
      await settle();
      await act(async () => {
        findHostNode(activeComponent!.root, 'switch-team-row-team_b').props.onPress();
      });
      await settle();

      expect(isModalOpen(activeComponent!.root, 'cancel-invite-dialog')).toBe(false);
    });

    it('detects removal when Settings /me refreshes without the active team, closes switcher, switches to remaining team, and keeps Dialog open across Team view until Continue', async () => {
      setSignedIn('u_user_1', 'alex.multi@example.com', 'team_b');

      let removedFromB = false;
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe(
            'u_user_1',
            'alex.multi@example.com',
            removedFromB ? [membershipOwnerA] : [membershipOwnerA, membershipStaffB],
          );
        }
        if (endpoint === '/api/v1/teams/team_b/members') return teamBMembers;
        if (endpoint === '/api/v1/teams/team_a/members') return teamAMembers;
        if (endpoint === '/api/v1/teams/team_a/invites') return teamAInvites;
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderWithTheme(
          <RemovedNoticeHost>
            <TeamScreen />
            <SettingsScreen />
          </RemovedNoticeHost>,
        );
      });
      await settle();

      expect(useRemovedNoticeStore.getState().confirmedTeam?.teamId).toBe('team_b');

      // Owner of Team B removes user while user goes to Settings and opens Switch team.
      removedFromB = true;
      await act(async () => {
        findHostNode(activeComponent!.root, 'settings-switch-team-row').props.onPress();
      });
      await settle(4);

      // Switcher yields cleanly, activeTeamId switches to Harbour Bistro, queries for Team B are cleared,
      // and the persistent Dialog shows with exact copy across the TeamScreenContent remount.
      expect(isModalOpen(activeComponent!.root, 'switch-team-sheet')).toBe(false);
      expect(useAuthStore.getState().activeTeamId).toBe('team_a');
      expect(
        queryClient.getQueryData(teamsModule.teamQueryKeys.members('team_b')),
      ).toBeUndefined();
      expect(isModalOpen(activeComponent!.root, 'removed-from-team-dialog')).toBe(true);
      const dialog = findTestNode(activeComponent!.root, 'removed-from-team-dialog');
      expect(dialog.props.title).toBe('You are no longer a member of Oakridge Bakery');
      expect(collectText(dialog)).toContain('You are now in Harbour Bistro.');
      expect(collectText(dialog)).toContain('Continue');

      // Tap Continue -> notice clears permanently and Team A remains visible.
      await act(async () => {
        findTestNode(activeComponent!.root, 'removed-from-team-dialog-confirm').props.onPress();
      });
      await settle(2);

      expect(isModalOpen(activeComponent!.root, 'removed-from-team-dialog')).toBe(false);
      expect(useRemovedNoticeStore.getState().notice).toBeNull();
      expect(findTestNode(activeComponent!.root, 'team-invite-member-button')).toBeDefined();
    });
  });

  describe('Large font scaling resilience', () => {
    it('renders long team names and >= 48dp targets cleanly at fontScale >= 1.3', async () => {
      jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(1.35);
      const longTeamA = buildMembership(
        'team_long_1',
        'Harbour Bistro & Artisanal Kitchen Camden Town Branch',
        'OWNER',
      );
      const longTeamB = buildMembership(
        'team_long_2',
        'Oakridge Morning Sourdough Bakery & Coffee Roastery',
        'MANAGER',
      );

      setSignedIn('u_user_1', 'alex.multi@example.com', 'team_long_1');
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_user_1', 'alex.multi@example.com', [longTeamA, longTeamB]);
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderWithTheme(<SettingsScreen />);
      });
      await settle();

      const switchRow = findHostNode(activeComponent!.root, 'settings-switch-team-row');
      expect(
        StyleSheet.flatten(
          typeof switchRow.props.style === 'function'
            ? switchRow.props.style({ pressed: false })
            : switchRow.props.style,
        ).minHeight,
      ).toBeGreaterThanOrEqual(48);

      await act(async () => {
        switchRow.props.onPress();
      });
      await settle();

      expect(isModalOpen(activeComponent!.root, 'switch-team-sheet')).toBe(true);
      expect(collectText(activeComponent!.toJSON())).toContain(
        'Oakridge Morning Sourdough Bakery & Coffee Roastery',
      );
    });
  });
});
