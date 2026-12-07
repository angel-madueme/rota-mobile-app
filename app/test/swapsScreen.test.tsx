/**
 * ROTA - Phase 22: Swaps Screen, Request Swap, Optimistic Rollback & Permission Tests
 */

import React from 'react';
import { BackHandler } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { ThemeProvider } from '../src/theme';
import { Icon } from '../src/components/core/Icon';
import { RemovedNoticeHost } from '../src/components/rota/people/RemovedFromTeamDialog';
import { ShiftDetailSheet } from '../src/components/rota/scheduling/ShiftDetailSheet';
import { ShiftFormModal } from '../src/components/rota/scheduling/ShiftFormModal';
import ScheduleScreen from '../src/app/home/schedule';
import SwapsScreen from '../src/app/swaps';
import { apiClient, ApiError } from '../src/lib/apiClient';
import { useAuthStore } from '../src/lib/authStore';
import { queryClient } from '../src/lib/queryClient';
import { resetRemovedNoticeStore } from '../src/lib/removedNoticeStore';
import * as shiftTimeModule from '../src/lib/shiftTime';
import { shiftQueryKeys, type Shift } from '../src/lib/shifts';
import { swapQueryKeys, type SwapRequest } from '../src/lib/swaps';
import { handleTeam404RemovalCheck } from '../src/lib/teamRemoval';
import { type MeData, type TeamMember, type TeamRole } from '../src/lib/teams';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
};

jest.mock('expo-router', () => {
  const mockReact = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => ({}),
    usePathname: () => '/home/schedule',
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

const FROZEN_NOW = new Date('2026-12-09T12:00:00.000Z');
const ORIGINAL_GET_TEAM_TODAY = shiftTimeModule.getTeamTodayDateKey;

function buildMe(
  userId: string,
  email: string,
  teamId: string,
  teamName: string,
  role: TeamRole,
  timeZone = 'America/New_York',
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
        id: `mem_${teamId}_${userId}`,
        teamId,
        role,
        createdAt: '2026-11-24T14:00:00.000Z',
        team: {
          id: teamId,
          name: teamName,
          timeZone,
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
    const rec = node as { children?: unknown[]; props?: { children?: unknown } };
    if (Array.isArray(rec.children) && rec.children.length > 0) {
      return rec.children.map(collectText).join(' ');
    }
    if (rec.props?.children !== undefined) {
      return collectText(rec.props.children);
    }
  }
  return '';
}

function textForTestId(root: renderer.ReactTestInstance, testID: string): string {
  return root.findAllByProps({ testID }).map(collectText).join(' ');
}

function findHostNode(root: renderer.ReactTestInstance, testID: string) {
  const matches = root.findAllByProps({ testID });
  return (
    matches.find((n) => n.props.accessibilityRole === 'button') ??
    matches[matches.length - 1]
  );
}

describe('Phase 22: Swaps Screen, Request Swap & Optimistic Rollback', () => {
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

  const members: TeamMember[] = [
    {
      id: 'mem_owner',
      userId: 'u_owner_1',
      role: 'OWNER',
      createdAt: '2026-11-24T14:00:00.000Z',
      user: { id: 'u_owner_1', email: 'olivia.owner@example.com' },
    },
    {
      id: 'mem_mgr',
      userId: 'u_mgr_1',
      role: 'MANAGER',
      createdAt: '2026-11-24T14:10:00.000Z',
      user: { id: 'u_mgr_1', email: 'maya.manager@example.com' },
    },
    {
      id: 'mem_staff_1',
      userId: 'u_staff_1',
      role: 'STAFF',
      createdAt: '2026-11-24T14:20:00.000Z',
      user: { id: 'u_staff_1', email: 'alex.staff@example.com' },
    },
    {
      id: 'mem_staff_2',
      userId: 'u_staff_2',
      role: 'STAFF',
      createdAt: '2026-11-24T14:30:00.000Z',
      user: { id: 'u_staff_2', email: 'sam.staff@example.com' },
    },
  ];

  // Future relative to actual current year so ShiftDetailSheet's startsAt > now holds even with live Date
  const futureStartIso = '2027-06-15T14:00:00.000Z';
  const futureEndIso = '2027-06-15T22:00:00.000Z';

  // Shift visible on frozen FROZEN_NOW (Wed 2026-12-09 in America/New_York) with future date via Date spy when needed
  const sampleShifts: Shift[] = [
    {
      id: 'sh_staff_future',
      teamId: 'team_harbour',
      title: 'Evening Bar',
      // Wed 2026-12-09 14:00 - 22:00 America/New_York (after FROZEN_NOW 12:00Z = 07:00 EST)
      startsAt: '2026-12-09T19:00:00.000Z',
      endsAt: '2026-12-10T03:00:00.000Z',
      assigneeUserId: 'u_staff_1',
      note: 'Restock ice',
      createdBy: 'u_owner_1',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
    {
      id: 'sh_staff_other',
      teamId: 'team_harbour',
      title: 'Kitchen Line',
      startsAt: '2026-12-09T15:00:00.000Z',
      endsAt: '2026-12-09T23:00:00.000Z',
      assigneeUserId: 'u_staff_2',
      note: null,
      createdBy: 'u_owner_1',
      createdAt: '2026-12-01T10:05:00.000Z',
      updatedAt: '2026-12-01T10:05:00.000Z',
    },
  ];

  const pendingSwapByStaff1: SwapRequest = {
    id: 'sw_pending_1',
    shiftId: 'sh_staff_future',
    status: 'PENDING',
    requesterUserId: 'u_staff_1',
    targetUserId: 'u_staff_2',
    createdAt: '2026-12-09T12:30:00.000Z',
    resolvedAt: null,
    resolvedByUserId: null,
    shift: {
      id: 'sh_staff_future',
      title: 'Evening Bar',
      startsAt: '2026-12-09T19:00:00.000Z',
      endsAt: '2026-12-10T03:00:00.000Z',
      assigneeUserId: 'u_staff_1',
    },
  };

  beforeEach(() => {
    jest.spyOn(shiftTimeModule, 'getTeamTodayDateKey').mockImplementation((tz) =>
      ORIGINAL_GET_TEAM_TODAY(tz, FROZEN_NOW),
    );
    resetRemovedNoticeStore();
    useAuthStore.setState({
      status: 'signedIn',
      user: { id: 'u_owner_1', email: 'olivia.owner@example.com' },
      accessToken: 'test-token',
      activeTeamId: 'team_harbour',
      teamSwitchEpoch: 0,
    });
  });

  afterEach(async () => {
    jest.useRealTimers();
    await queryClient.cancelQueries();
    if (activeComponent) {
      await act(async () => {
        activeComponent?.unmount();
      });
      activeComponent = undefined;
    }
    queryClient.clear();
    mockSecureStorage.clear();
    jest.clearAllMocks();
    jest.restoreAllMocks();
    resetRemovedNoticeStore();
  });

  async function settle(rounds = 4) {
    for (let i = 0; i < rounds; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
    }
  }

  async function renderElement(element: React.ReactElement) {
    await act(async () => {
      activeComponent = renderer.create(
        <ThemeProvider>
          <RemovedNoticeHost>{element}</RemovedNoticeHost>
        </ThemeProvider>,
      );
    });
    await settle();
  }

  describe('1. Schedule TopAppBar entry, Swaps screen navigation, and filters', () => {
    it('renders Swaps icon button in Schedule TopAppBar next to switcher and navigates to /swaps', async () => {
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_owner_1', 'olivia.owner@example.com', 'team_harbour', 'Harbour Bistro', 'OWNER');
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') return members;
        if (endpoint === '/api/v1/teams/team_harbour/shifts') return sampleShifts;
        if (endpoint === '/api/v1/teams/team_harbour/swaps') return [];
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await renderElement(<ScheduleScreen />);

      const swapsBtn = activeComponent!.root.findByProps({ accessibilityLabel: 'Swaps' });
      expect(swapsBtn).toBeDefined();
      await act(async () => {
        swapsBtn.props.onPress();
      });
      expect(mockRouter.push).toHaveBeenCalledWith('/swaps');
    });

    it('renders "Swaps" for Owner, fill-only status chips (no ticks), back & hardware back navigation, loading/empty/error states', async () => {
      let shouldError = true;
      const requestedStatuses: (string | undefined)[] = [];
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint, opts) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_owner_1', 'olivia.owner@example.com', 'team_harbour', 'Harbour Bistro', 'OWNER');
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') return members;
        if (endpoint === '/api/v1/teams/team_harbour/swaps') {
          const st = opts?.params?.status as string | undefined;
          requestedStatuses.push(st);
          if (shouldError) {
            throw new ApiError({ code: 'INTERNAL', message: 'Down', status: 500 });
          }
          if (st === 'PENDING') {
            return [pendingSwapByStaff1];
          }
          return [];
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      const addListenerSpy = jest.spyOn(BackHandler, 'addEventListener');
      await renderElement(<SwapsScreen />);

      // TopAppBar title is "Swaps" for Owner
      const errTree = collectText(activeComponent!.toJSON());
      expect(errTree).toContain('Swaps');
      expect(errTree).toContain('Could not load swap requests');

      // Ensure chips have NO check ticks
      expect(
        activeComponent!.root.findAllByType(Icon).filter((icon) => icon.props.name === 'check'),
      ).toHaveLength(0);

      // Retry recovers and shows Pending swap card in team time zone
      shouldError = false;
      await act(async () => {
        findHostNode(activeComponent!.root, 'swaps-list-retry-button').props.onPress();
      });
      await settle();

      const text = collectText(activeComponent!.toJSON());
      expect(text).toContain('Evening Bar');
      expect(text).toContain('Wed, 9 Dec 2026');
      expect(text).toContain('14:00 - 22:00');
      expect(text).toContain('Awaiting approval');
      expect(text).toContain('alex.staff@example.com');
      expect(text).toContain('sam.staff@example.com');

      // Switching to Approved queries status=APPROVED and renders empty state
      await act(async () => {
        findHostNode(activeComponent!.root, 'swaps-filter-approved').props.onPress();
      });
      await settle();
      expect(requestedStatuses).toContain('PENDING');
      expect(requestedStatuses).toContain('APPROVED');
      expect(collectText(activeComponent!.toJSON())).toContain('No approved swaps');

      // TopAppBar back arrow navigates back
      await act(async () => {
        findHostNode(activeComponent!.root, 'swaps-back-button').props.onPress();
      });
      expect(mockRouter.back).toHaveBeenCalledTimes(1);

      // Android hardware back handler navigates back cleanly
      const hwCall = addListenerSpy.mock.calls.find(([event]) => event === 'hardwareBackPress');
      expect(hwCall).toBeDefined();
      const hwHandler = hwCall![1] as () => boolean;
      await act(async () => {
        expect(hwHandler()).toBe(true);
      });
      expect(mockRouter.back).toHaveBeenCalledTimes(2);
    });
  });

  describe('2. SwapCard edge copy ("Offered to you", null shift, removed member) & Role Actions', () => {
    it('renders "My requests" for Staff, "Offered to you", null shift fallback, "Former team member", and Cancel on own pending swap only', async () => {
      useAuthStore.setState({
        status: 'signedIn',
        user: { id: 'u_staff_2', email: 'sam.staff@example.com' },
        accessToken: 'test-token',
        activeTeamId: 'team_harbour',
        teamSwitchEpoch: 0,
      });

      const swapOfferedToStaff2: SwapRequest = {
        ...pendingSwapByStaff1,
        id: 'sw_offered',
      };
      const swapRequestedByStaff2NullShift: SwapRequest = {
        id: 'sw_own_missing',
        shiftId: 'sh_deleted',
        status: 'PENDING',
        requesterUserId: 'u_staff_2',
        targetUserId: 'u_gone_member',
        createdAt: '2026-12-09T11:00:00.000Z',
        resolvedAt: null,
        resolvedByUserId: null,
        shift: null,
      };

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_staff_2', 'sam.staff@example.com', 'team_harbour', 'Harbour Bistro', 'STAFF');
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') return members;
        if (endpoint === '/api/v1/teams/team_harbour/swaps') {
          return [swapOfferedToStaff2, swapRequestedByStaff2NullShift];
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValue({
        ...swapRequestedByStaff2NullShift,
        status: 'CANCELLED',
        resolvedAt: '2026-12-09T12:40:00.000Z',
        resolvedByUserId: 'u_staff_2',
      });

      await renderElement(<SwapsScreen />);

      const text = collectText(activeComponent!.toJSON());
      expect(text).toContain('My requests');
      expect(text).toContain('Offered to you');
      expect(text).toContain('Shift no longer exists');
      expect(text).toContain('Former team member');

      // Staff sees NO Approve or Reject buttons anywhere
      expect(activeComponent!.root.findAllByProps({ testID: 'swap-approve-sw_offered' })).toHaveLength(0);
      expect(activeComponent!.root.findAllByProps({ testID: 'swap-reject-sw_offered' })).toHaveLength(0);
      // Staff does NOT see Cancel on another member's swap, ONLY on their own pending swap
      expect(activeComponent!.root.findAllByProps({ testID: 'swap-cancel-sw_offered' })).toHaveLength(0);
      expect(activeComponent!.root.findAllByProps({ testID: 'swap-cancel-sw_own_missing' }).length).toBeGreaterThan(0);

      await act(async () => {
        findHostNode(activeComponent!.root, 'swap-cancel-sw_own_missing').props.onPress();
      });
      await settle();

      expect(postSpy).toHaveBeenCalledWith('/api/v1/teams/team_harbour/swaps/sw_own_missing/cancel');
      expect(textForTestId(activeComponent!.root, 'swaps-snackbar')).toContain('Swap cancelled.');
    });

    it('lets Manager approve with double-tap guard, invalidates swaps & calendar caches, and shows snackbars on Approve and Reject', async () => {
      useAuthStore.setState({
        status: 'signedIn',
        user: { id: 'u_mgr_1', email: 'maya.manager@example.com' },
        accessToken: 'test-token',
        activeTeamId: 'team_harbour',
        teamSwitchEpoch: 0,
      });

      const secondPendingSwap: SwapRequest = {
        ...pendingSwapByStaff1,
        id: 'sw_pending_2',
      };

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_mgr_1', 'maya.manager@example.com', 'team_harbour', 'Harbour Bistro', 'MANAGER');
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') return members;
        if (endpoint === '/api/v1/teams/team_harbour/swaps') {
          return [pendingSwapByStaff1, secondPendingSwap];
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      let resolveApprove!: (val: SwapRequest) => void;
      const postSpy = jest.spyOn(apiClient, 'post').mockImplementation((endpoint) => {
        if (endpoint.endsWith('/approve')) {
          return new Promise<SwapRequest>((res) => {
            resolveApprove = res;
          });
        }
        return Promise.resolve({ ...secondPendingSwap, status: 'REJECTED' });
      });

      const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries');
      await renderElement(<SwapsScreen />);

      // First approve tap puts mutation in flight and disables double-tapping
      await act(async () => {
        findHostNode(activeComponent!.root, 'swap-approve-sw_pending_1').props.onPress();
      });
      const approveBtn = findHostNode(activeComponent!.root, 'swap-approve-sw_pending_1');
      expect(approveBtn.props.disabled).toBe(true);
      expect(approveBtn.props.onPress).toBeUndefined();
      expect(postSpy).toHaveBeenCalledTimes(1);

      await act(async () => {
        resolveApprove({
          ...pendingSwapByStaff1,
          status: 'APPROVED',
          resolvedAt: '2026-12-09T12:45:00.000Z',
          resolvedByUserId: 'u_mgr_1',
        });
      });
      await settle();

      expect(textForTestId(activeComponent!.root, 'swaps-snackbar')).toContain('Swap approved.');
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: swapQueryKeys.teamAll('team_harbour'),
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: shiftQueryKeys.teamAll('team_harbour'),
      });

      // Reject second swap
      await act(async () => {
        findHostNode(activeComponent!.root, 'swap-reject-sw_pending_2').props.onPress();
      });
      await settle();
      expect(postSpy).toHaveBeenCalledWith('/api/v1/teams/team_harbour/swaps/sw_pending_2/reject');
      expect(textForTestId(activeComponent!.root, 'swaps-snackbar')).toContain('Swap declined.');
    });
  });

  describe('3. RequestSwapSheet, Optimistic Badge + Rollback (FR-SWAP-03), & Pending Hints', () => {
    it('enforces Request swap eligibility in ShiftDetailSheet and handles optimistic -> 201 and 400 rollback on ScheduleScreen', async () => {
      // Shift starts in 2027, test shifts mock Today to 2027-06-15 in America/New_York
      const futureShift: Shift = {
        id: 'sh_future_mine',
        teamId: 'team_harbour',
        title: 'Future Opening',
        startsAt: futureStartIso,
        endsAt: futureEndIso,
        assigneeUserId: 'u_staff_1',
        note: null,
        createdBy: 'u_owner_1',
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
      };
      const pastShift: Shift = {
        ...futureShift,
        id: 'sh_past_mine',
        title: 'Past Shift',
        startsAt: '2020-01-01T14:00:00.000Z',
        endsAt: '2020-01-01T22:00:00.000Z',
      };

      // Unit check on ShiftDetailSheet: past shift hides Request swap button
      await renderElement(
        <ShiftDetailSheet
          shift={pastShift}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_staff_1"
          assigneeEmail="alex.staff@example.com"
          canManage={false}
          now={new Date('2026-12-09T12:00:00.000Z')}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onRequestSwap={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      expect(
        activeComponent!.root.findAllByProps({ testID: 'shift-detail-request-swap-button' }),
      ).toHaveLength(0);

      await act(async () => {
        activeComponent?.unmount();
      });
      activeComponent = undefined;
      queryClient.clear();

      // Switch Schedule test day to 2027-06-15 for future shift
      jest.spyOn(shiftTimeModule, 'getTeamTodayDateKey').mockImplementation((tz) =>
        ORIGINAL_GET_TEAM_TODAY(tz, new Date('2027-06-15T10:00:00.000Z')),
      );
      useAuthStore.setState({
        status: 'signedIn',
        user: { id: 'u_staff_1', email: 'alex.staff@example.com' },
        accessToken: 'test-token',
        activeTeamId: 'team_harbour',
        teamSwitchEpoch: 0,
      });

      let swapsOnServer: SwapRequest[] = [];
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_staff_1', 'alex.staff@example.com', 'team_harbour', 'Harbour Bistro', 'STAFF');
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') return members;
        if (endpoint === '/api/v1/teams/team_harbour/shifts') return [futureShift];
        if (endpoint === '/api/v1/teams/team_harbour/swaps') return swapsOnServer;
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      let rejectFirstPost!: (err: unknown) => void;
      let resolveSecondPost!: (val: SwapRequest) => void;
      let postAttempt = 0;
      jest.spyOn(apiClient, 'post').mockImplementation(async () => {
        postAttempt += 1;
        if (postAttempt === 1) {
          return new Promise<SwapRequest>((_res, rej) => {
            rejectFirstPost = rej;
          });
        }
        return new Promise<SwapRequest>((res) => {
          resolveSecondPost = res;
        });
      });

      await renderElement(<ScheduleScreen />);

      // Open future shift details and tap "Request swap"
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-card-sh_future_mine' }).props.onPress();
      });
      await act(async () => {
        findHostNode(activeComponent!.root, 'shift-detail-request-swap-button').props.onPress();
      });

      // RequestSwapSheet excludes current requester (u_staff_1), requires selecting teammate
      expect(
        activeComponent!.root.findAllByProps({ testID: 'request-swap-member-u_staff_1' }),
      ).toHaveLength(0);
      expect(
        findHostNode(activeComponent!.root, 'request-swap-send-button').props.disabled,
      ).toBe(true);
      expect(
        activeComponent!.root.findAllByType(Icon).filter((icon) => icon.props.name === 'check'),
      ).toHaveLength(0);

      // Search filters to sam.staff@example.com
      await act(async () => {
        activeComponent!.root
          .findByProps({ testID: 'request-swap-search' })
          .props.onChangeText('sam.staff');
      });
      expect(
        activeComponent!.root.findAllByProps({ testID: 'request-swap-member-u_owner_1' }),
      ).toHaveLength(0);
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'request-swap-member-u_staff_2' }).props.onPress();
      });
      expect(
        findHostNode(activeComponent!.root, 'request-swap-send-button').props.disabled,
      ).toBe(false);

      // Attempt 1 (fails with 400 -> rollback): submit closes RequestSwapSheet and shows optimistic "Swap requested"
      await act(async () => {
        findHostNode(activeComponent!.root, 'request-swap-send-button').props.onPress();
      });
      await settle(1);

      expect(textForTestId(activeComponent!.root, 'shift-card-swap-badge')).toContain('Swap requested');
      expect(textForTestId(activeComponent!.root, 'shift-detail-swap-badge')).toContain(
        'Swap requested',
      );

      // Server rejects with 400 -> optimistic badge rolls back and plain-English Snackbar shows
      await act(async () => {
        rejectFirstPost(
          new ApiError({
            code: 'VALIDATION_ERROR',
            message: 'You cannot swap this shift right now.',
            status: 400,
          }),
        );
      });
      await settle();

      expect(activeComponent!.root.findAllByProps({ testID: 'shift-card-swap-badge' })).toHaveLength(0);
      expect(
        activeComponent!.root.findByProps({ testID: 'shift-detail-request-swap-button' }),
      ).toBeDefined();
      expect(textForTestId(activeComponent!.root, 'schedule-snackbar')).toContain(
        'You cannot swap this shift right now.',
      );

      // Attempt 2 (succeeds 201): Swap requested -> Awaiting approval + Swap with <email>
      await act(async () => {
        findHostNode(activeComponent!.root, 'shift-detail-request-swap-button').props.onPress();
      });
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'request-swap-member-u_staff_2' }).props.onPress();
      });
      await act(async () => {
        findHostNode(activeComponent!.root, 'request-swap-send-button').props.onPress();
      });
      await settle(1);
      expect(textForTestId(activeComponent!.root, 'shift-card-swap-badge')).toContain('Swap requested');

      const createdSwap: SwapRequest = {
        id: 'sw_created_201',
        shiftId: 'sh_future_mine',
        status: 'PENDING',
        requesterUserId: 'u_staff_1',
        targetUserId: 'u_staff_2',
        createdAt: '2027-06-15T10:05:00.000Z',
        resolvedAt: null,
        resolvedByUserId: null,
        shift: {
          id: 'sh_future_mine',
          title: 'Future Opening',
          startsAt: futureStartIso,
          endsAt: futureEndIso,
          assigneeUserId: 'u_staff_1',
        },
      };
      swapsOnServer = [createdSwap];
      await act(async () => {
        resolveSecondPost(createdSwap);
      });
      await settle();

      expect(textForTestId(activeComponent!.root, 'shift-card-swap-badge')).toContain(
        'Awaiting approval',
      );
      expect(textForTestId(activeComponent!.root, 'shift-detail-swap-with')).toContain(
        'Swap with sam.staff@example.com',
      );
    });

    it('shows pending swap edit hint and delete warnings, and purges swaps cache on team removal', async () => {
      await renderElement(
        <ShiftFormModal
          open
          mode="edit"
          initialShift={sampleShifts[0]}
          defaultDateKey="2026-12-09"
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          todayDateKey="2026-12-09"
          members={members}
          hasPendingSwap
          onClose={jest.fn()}
          onSaved={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );

      expect(textForTestId(activeComponent!.root, 'shift-form-pending-swap-hint')).toContain(
        'Changing the time or the person cancels the pending swap request.',
      );

      await act(async () => {
        findHostNode(activeComponent!.root, 'shift-form-delete-button').props.onPress();
      });
      expect(textForTestId(activeComponent!.root, 'shift-form-delete-dialog')).toContain(
        'Any pending swap request for this shift will be cancelled.',
      );

      // Verify handleTeam404RemovalCheck clears cached swap queries for removed team
      queryClient.setQueryData(swapQueryKeys.list('team_harbour', 'PENDING'), [pendingSwapByStaff1]);
      jest.spyOn(apiClient, 'get').mockResolvedValueOnce(
        buildMe('u_owner_1', 'olivia.owner@example.com', 'team_other', 'Other Team', 'OWNER'),
      );
      let result!: Awaited<ReturnType<typeof handleTeam404RemovalCheck>>;
      await act(async () => {
        result = await handleTeam404RemovalCheck('team_harbour', 'Harbour Bistro', jest.fn());
      });
      expect(result.removed).toBe(true);
      expect(queryClient.getQueryData(swapQueryKeys.list('team_harbour', 'PENDING'))).toBeUndefined();
    });
  });
});
