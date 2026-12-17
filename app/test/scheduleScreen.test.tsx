/**
 * ROTA - Phase 20: Schedule Tab, Time Zone Display, Pickers, CRUD & Permissions Tests
 */

import React from 'react';
import * as ReactNative from 'react-native';
import { RefreshControl, StyleSheet, View } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { DateTime } from 'luxon';
import { ThemeProvider, componentTokens, lightColors } from '../src/theme';
import { Button } from '../src/components/actions/Button';
import { Icon } from '../src/components/core/Icon';
import { Snackbar } from '../src/components/feedback/Snackbar';
import { GradientBackground } from '../src/components/layout/GradientBackground';
import { TopAppBar } from '../src/components/navigation/TopAppBar';
import { DatePicker } from '../src/components/overlays/DatePicker';
import { TimePicker } from '../src/components/overlays/TimePicker';
import { RemovedNoticeHost } from '../src/components/rota/people/RemovedFromTeamDialog';
import { TeamSwitcherSheet } from '../src/components/rota/people/TeamSwitcherSheet';
import ScheduleScreen from '../src/app/home/schedule';
import { apiClient, ApiError } from '../src/lib/apiClient';
import { useAuthStore } from '../src/lib/authStore';
import { queryClient } from '../src/lib/queryClient';
import { resetRemovedNoticeStore } from '../src/lib/removedNoticeStore';
import * as shiftTimeModule from '../src/lib/shiftTime';
import { MAX_CALENDAR_RANGE_MS } from '../src/lib/shiftTime';
import { shiftQueryKeys, type Shift } from '../src/lib/shifts';
import { type MeData, type TeamMember, type TeamRole } from '../src/lib/teams';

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
    const rec = node as { children?: unknown[] };
    if (Array.isArray(rec.children)) {
      return rec.children.map(collectText).join(' ');
    }
  }
  return '';
}

function findHostNode(root: renderer.ReactTestInstance, testID: string) {
  const matches = root.findAllByProps({ testID });
  return (
    matches.find((n) => n.props.accessibilityRole === 'button') ??
    matches[matches.length - 1]
  );
}

describe('Phase 20: Schedule Screen, Pickers, Time Zone & Permissions', () => {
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

  beforeEach(() => {
    jest.useFakeTimers({
      now: FROZEN_NOW,
      doNotFake: ['setTimeout', 'clearTimeout', 'setImmediate', 'clearImmediate', 'nextTick', 'setInterval', 'clearInterval'],
    });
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

  async function renderScreen() {
    await act(async () => {
      activeComponent = renderer.create(
        <ThemeProvider>
          <RemovedNoticeHost>
            <ScheduleScreen />
          </RemovedNoticeHost>
        </ThemeProvider>,
      );
    });
    await settle();
  }

  const teamMembers: TeamMember[] = [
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
      id: 'mem_staff',
      userId: 'u_staff_1',
      role: 'STAFF',
      createdAt: '2026-11-24T14:20:00.000Z',
      user: { id: 'u_staff_1', email: 'alex.staff@example.com' },
    },
  ];

  // 2026-12-09 (Wed) & 2026-12-07 (Mon overnight in America/New_York UTC-5)
  const sampleShifts: Shift[] = [
    {
      id: 'sh_wed_owner',
      teamId: 'team_harbour',
      title: 'Opening Prep',
      // Wed 2026-12-09 09:00 - 17:00 America/New_York -> 14:00 - 22:00 UTC
      startsAt: '2026-12-09T14:00:00.000Z',
      endsAt: '2026-12-09T22:00:00.000Z',
      assigneeUserId: 'u_owner_1',
      note: 'Bring keys',
      createdBy: 'u_owner_1',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
    {
      id: 'sh_wed_staff',
      teamId: 'team_harbour',
      title: 'Afternoon Floor',
      // Wed 2026-12-09 13:00 - 21:00 America/New_York -> 18:00 - 02:00+1 UTC
      startsAt: '2026-12-09T18:00:00.000Z',
      endsAt: '2026-12-10T02:00:00.000Z',
      assigneeUserId: 'u_staff_1',
      note: null,
      createdBy: 'u_owner_1',
      createdAt: '2026-12-01T10:05:00.000Z',
      updatedAt: '2026-12-01T10:05:00.000Z',
    },
    {
      id: 'sh_wed_open',
      teamId: 'team_harbour',
      title: 'Closing Dish',
      // Wed 2026-12-09 22:00 - Thu 06:00 America/New_York -> Thu 03:00 - 11:00 UTC
      startsAt: '2026-12-10T03:00:00.000Z',
      endsAt: '2026-12-10T11:00:00.000Z',
      assigneeUserId: null,
      note: 'Deep clean',
      createdBy: 'u_mgr_1',
      createdAt: '2026-12-01T10:10:00.000Z',
      updatedAt: '2026-12-01T10:10:00.000Z',
    },
    {
      id: 'sh_mon_night',
      teamId: 'team_harbour',
      title: 'Monday Night Bar',
      // Mon 2026-12-07 21:00 - Tue 05:00 America/New_York -> Tue 02:00 - 10:00 UTC
      startsAt: '2026-12-08T02:00:00.000Z',
      endsAt: '2026-12-08T10:00:00.000Z',
      assigneeUserId: 'u_staff_1',
      note: null,
      createdBy: 'u_owner_1',
      createdAt: '2026-12-01T10:15:00.000Z',
      updatedAt: '2026-12-01T10:15:00.000Z',
    },
  ];

  describe('1. JS DatePicker and 24-hour TimePicker (no native pickers)', () => {
    it('renders Monday-start calendar grid, uses fill-only selection (no tick), and confirms picked date', async () => {
      const onConfirm = jest.fn();
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <DatePicker
              testID="unit-date-picker"
              value="2026-12-09"
              todayDateKey="2026-12-09"
              teamTimeZone="America/New_York"
              onCancel={jest.fn()}
              onConfirm={onConfirm}
            />
          </ThemeProvider>,
        );
      });

      expect(
        activeComponent!.root.findByProps({ testID: 'unit-date-picker-month-label' }).props.children,
      ).toBe('December 2026');
      expect(collectText(activeComponent!.toJSON())).toContain('Wednesday, 9 December');
      expect(
        activeComponent!.root.findByProps({ testID: 'unit-date-picker-day-2026-12-09' }).props
          .accessibilityLabel,
      ).toBe('Wed, 9 Dec 2026');
      expect(
        activeComponent!.root.findAllByType(Icon).filter((icon) => icon.props.name === 'check'),
      ).toHaveLength(0);

      // Select Dec 11 and verify accessible selected state without check ticks
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'unit-date-picker-day-2026-12-11' }).props.onPress();
      });
      expect(
        activeComponent!.root.findByProps({ testID: 'unit-date-picker-day-2026-12-11' }).props
          .accessibilityState.selected,
      ).toBe(true);

      await act(async () => {
        findHostNode(activeComponent!.root, 'unit-date-picker-ok').props.onPress();
      });
      expect(onConfirm).toHaveBeenCalledWith('2026-12-11');
    });

    it('renders 24h hour/minute inputs without AM/PM, validates bounds, and confirms hours/minutes', async () => {
      const onConfirm = jest.fn();
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <TimePicker
              testID="unit-time-picker"
              hours={9}
              minutes={0}
              onCancel={jest.fn()}
              onConfirm={onConfirm}
            />
          </ThemeProvider>,
        );
      });

      const allText = collectText(activeComponent!.toJSON());
      expect(allText).not.toContain('AM');
      expect(allText).not.toContain('PM');

      // Enter invalid hour 25 -> shows validation error
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'unit-time-picker-hour' }).props.onChangeText('25');
      });
      await act(async () => {
        findHostNode(activeComponent!.root, 'unit-time-picker-ok').props.onPress();
      });
      expect(
        activeComponent!.root.findByProps({ testID: 'unit-time-picker-error' }).props.children,
      ).toBe('Enter an hour from 00 to 23.');
      expect(onConfirm).not.toHaveBeenCalled();

      // Enter valid 24h time 22:30 -> confirms
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'unit-time-picker-hour' }).props.onChangeText('22');
        activeComponent!.root.findByProps({ testID: 'unit-time-picker-minute' }).props.onChangeText('30');
      });
      await act(async () => {
        findHostNode(activeComponent!.root, 'unit-time-picker-ok').props.onPress();
      });
      expect(onConfirm).toHaveBeenCalledWith(22, 30);
    });
  });

  describe('2. Team Time Zone display, 31-day cap, loading, error retry & fallback', () => {
    it('shows skeleton while loading, enforces <= 31d UTC query span, and displays shifts in team TZ (D-14)', async () => {
      let resolveShifts!: (val: Shift[]) => void;
      const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint, opts) => {
        if (endpoint === '/api/v1/me') {
          return buildMe(
            'u_owner_1',
            'olivia.owner@example.com',
            'team_harbour',
            'Harbour Bistro',
            'OWNER',
            'America/New_York',
          );
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return teamMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/shifts') {
          const from = String(opts?.params?.from ?? '');
          const to = String(opts?.params?.to ?? '');
          const spanMs = DateTime.fromISO(to).toMillis() - DateTime.fromISO(from).toMillis();
          expect(spanMs).toBeGreaterThan(0);
          expect(spanMs).toBeLessThanOrEqual(MAX_CALENDAR_RANGE_MS);
          return new Promise<Shift[]>((res) => {
            resolveShifts = res;
          });
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <RemovedNoticeHost>
              <ScheduleScreen />
            </RemovedNoticeHost>
          </ThemeProvider>,
        );
      });
      await settle(2);

      expect(
        activeComponent!.root.findByProps({ testID: 'schedule-loading-skeleton' }),
      ).toBeDefined();

      await act(async () => {
        resolveShifts(sampleShifts);
      });
      await settle();

      expect(
        activeComponent!.root.findByProps({ testID: 'schedule-timezone-caption' }).props.children,
      ).toBe('America/New_York');

      const wedText = collectText(activeComponent!.toJSON());
      expect(wedText).toContain('Wednesday, 9 December');
      expect(wedText).toContain('Opening Prep');
      expect(wedText).toContain('09:00 - 17:00');
      expect(wedText).toContain('olivia.owner@example.com');
      expect(wedText).toContain('Bring keys');
      expect(wedText).toContain('Closing Dish');
      expect(wedText).toContain('22:00 - 06:00');
      expect(wedText).toContain('Ends next day');
      expect(wedText).toContain('Unassigned');
      expect(wedText).not.toContain('Monday Night Bar');
      expect(
        activeComponent!.root.findByProps({ testID: 'schedule-week-selector-day-2026-12-07' }).props
          .accessibilityLabel,
      ).toContain('Monday, 7 December,');

      // Select Monday 2026-12-07 -> sh_mon_night (2026-12-08T02:00Z = Mon 21:00 EST) appears on Monday
      await act(async () => {
        activeComponent!.root
          .findByProps({ testID: 'schedule-week-selector-day-2026-12-07' })
          .props.onPress();
      });
      const monText = collectText(activeComponent!.toJSON());
      expect(monText).toContain('Monday Night Bar');
      expect(monText).toContain('21:00 - 05:00');
      expect(monText).toContain('Ends next day');

      // Step to next week -> triggers fresh GET with UTC span <= 31 days
      const shiftCallsBeforeNext = getSpy.mock.calls.filter((c) => c[0].includes('/shifts')).length;
      await act(async () => {
        findHostNode(activeComponent!.root, 'schedule-week-selector-next').props.onPress();
      });
      await settle();
      const shiftCallsAfterNext = getSpy.mock.calls.filter((c) => c[0].includes('/shifts')).length;
      expect(shiftCallsAfterNext).toBeGreaterThan(shiftCallsBeforeNext);
    });

    it('falls back to device time zone with notice when team.timeZone is missing', async () => {
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe(
            'u_owner_1',
            'olivia.owner@example.com',
            'team_harbour',
            'Harbour Bistro',
            'OWNER',
            '',
          );
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return teamMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/shifts') {
          return [];
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await renderScreen();
      expect(
        activeComponent!.root.findByProps({ testID: 'schedule-tz-fallback-alert' }),
      ).toBeDefined();
      expect(collectText(activeComponent!.toJSON())).toContain('device time zone');
    });

    it('renders plain-English error state with Retry and pull-to-refresh recovery', async () => {
      let shouldFail = true;
      const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe(
            'u_owner_1',
            'olivia.owner@example.com',
            'team_harbour',
            'Harbour Bistro',
            'OWNER',
          );
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return teamMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/shifts') {
          if (shouldFail) {
            throw new ApiError({ code: 'INTERNAL', message: 'Starting up', status: 503 });
          }
          return sampleShifts;
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await renderScreen();
      const errEmpty = activeComponent!.root.findByProps({ testID: 'schedule-error-state' });
      expect(errEmpty).toBeDefined();
      expect(StyleSheet.flatten(errEmpty.props.style).paddingHorizontal).toBe(0);
      expect(activeComponent!.root.findByProps({ testID: 'schedule-retry-button' }).props.fullWidth).toBe(true);
      expect(collectText(activeComponent!.toJSON())).toContain('Schedule service is waking up.');

      shouldFail = false;
      await act(async () => {
        await findHostNode(activeComponent!.root, 'schedule-retry-button').props.onPress();
      });
      await settle();

      expect(collectText(activeComponent!.toJSON())).toContain('Opening Prep');

      const callsBefore = getSpy.mock.calls.length;
      const refreshCtrl = activeComponent!.root.findByType(RefreshControl);
      await act(async () => {
        await refreshCtrl.props.onRefresh();
      });
      expect(getSpy.mock.calls.length).toBeGreaterThan(callsBefore);
    });

    it('renders full-width Retry with 16dp horizontal margin on schedule /me error', async () => {
      jest.spyOn(apiClient, 'get').mockRejectedValue(new Error('Offline'));
      await renderScreen();
      const meErr = activeComponent!.root.findByProps({ testID: 'schedule-me-error-state' });
      expect(StyleSheet.flatten(meErr.props.style).paddingHorizontal).toBe(0);
      expect(StyleSheet.flatten(meErr.parent?.props.style).paddingHorizontal).toBe(16);
      expect(activeComponent!.root.findByProps({ testID: 'schedule-retry-button' }).props.fullWidth).toBe(true);
    });
  });

  describe('3. Permissions (Owner & Manager vs Staff) and client-side "My shifts" filter', () => {
    it('hides all create, edit, and delete controls for Staff while allowing read-only detail inspection', async () => {
      useAuthStore.setState({
        user: { id: 'u_staff_1', email: 'alex.staff@example.com' },
      });

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe(
            'u_staff_1',
            'alex.staff@example.com',
            'team_harbour',
            'Harbour Bistro',
            'STAFF',
          );
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return teamMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/shifts') {
          return sampleShifts;
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      const postSpy = jest.spyOn(apiClient, 'post');
      const patchSpy = jest.spyOn(apiClient, 'patch');
      const deleteSpy = jest.spyOn(apiClient, 'delete');

      await renderScreen();

      // Staff sees NO add FAB
      expect(
        activeComponent!.root.findAllByProps({ testID: 'schedule-add-shift-fab' }),
      ).toHaveLength(0);

      // Tap a shift to open detail sheet -> Staff sees details but ZERO Edit/Delete controls
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-card-sh_wed_staff' }).props.onPress();
      });
      expect(
        activeComponent!.root.findByProps({ testID: 'shift-detail-sheet' }).props.open,
      ).toBe(true);
      expect(collectText(activeComponent!.toJSON())).toContain('Afternoon Floor');
      expect(
        activeComponent!.root.findAllByProps({ testID: 'shift-detail-edit-button' }),
      ).toHaveLength(0);
      expect(
        activeComponent!.root.findAllByProps({ testID: 'shift-detail-delete-button' }),
      ).toHaveLength(0);

      // Switch to empty day -> Staff sees empty message with ZERO Add button
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-detail-sheet' }).props.onClose();
        activeComponent!.root
          .findByProps({ testID: 'schedule-week-selector-day-2026-12-10' })
          .props.onPress();
      });
      expect(
        activeComponent!.root.findAllByProps({ testID: 'schedule-empty-add-button' }),
      ).toHaveLength(0);
      expect(postSpy).not.toHaveBeenCalled();
      expect(patchSpy).not.toHaveBeenCalled();
      expect(deleteSpy).not.toHaveBeenCalled();
    });

    it('filters locally with "My shifts" chip without making any network requests', async () => {
      useAuthStore.setState({
        user: { id: 'u_staff_1', email: 'alex.staff@example.com' },
      });

      const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe(
            'u_staff_1',
            'alex.staff@example.com',
            'team_harbour',
            'Harbour Bistro',
            'STAFF',
          );
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return teamMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/shifts') {
          return sampleShifts;
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await renderScreen();
      const callsBeforeFilter = getSpy.mock.calls.length;

      expect(collectText(activeComponent!.toJSON())).toContain('Opening Prep');
      expect(collectText(activeComponent!.toJSON())).toContain('Afternoon Floor');
      expect(collectText(activeComponent!.toJSON())).toContain('Closing Dish');

      // Enable "My shifts" -> hides shifts not assigned to u_staff_1 with ZERO GET calls
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'schedule-my-shifts-chip' }).props.onPress();
      });
      expect(getSpy.mock.calls.length).toBe(callsBeforeFilter);

      const filteredText = collectText(activeComponent!.toJSON());
      expect(filteredText).toContain('Afternoon Floor');
      expect(filteredText).not.toContain('Opening Prep');
      expect(filteredText).not.toContain('Closing Dish');

      // Select Thursday 2026-12-10 (only has Unassigned Closing Dish) -> "No shifts for you on this day"
      await act(async () => {
        activeComponent!.root
          .findByProps({ testID: 'schedule-week-selector-day-2026-12-10' })
          .props.onPress();
      });
      const myEmpty = activeComponent!.root.findByProps({ testID: 'schedule-empty-my-shifts' });
      expect(myEmpty).toBeDefined();
      expect(StyleSheet.flatten(myEmpty.props.style).paddingHorizontal).toBe(0);
      expect(
        activeComponent!.root.findByProps({ testID: 'schedule-clear-filter-button' }).props.fullWidth,
      ).toBe(true);

      // Tap "Show all shifts" -> reveals Closing Dish with zero extra network calls
      await act(async () => {
        findHostNode(activeComponent!.root, 'schedule-clear-filter-button').props.onPress();
      });
      expect(getSpy.mock.calls.length).toBe(callsBeforeFilter);
      expect(collectText(activeComponent!.toJSON())).toContain('Closing Dish');

      await act(async () => {
        activeComponent!.root
          .findByProps({ testID: 'schedule-week-selector-day-2026-12-09' })
          .props.onPress();
      });
      expect(collectText(activeComponent!.toJSON())).toContain('Opening Prep');
    });

    it('allows Manager to see create, edit, and delete controls', async () => {
      useAuthStore.setState({
        user: { id: 'u_mgr_1', email: 'maya.manager@example.com' },
      });

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe(
            'u_mgr_1',
            'maya.manager@example.com',
            'team_harbour',
            'Harbour Bistro',
            'MANAGER',
          );
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return teamMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/shifts') {
          return sampleShifts;
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await renderScreen();
      expect(activeComponent!.root.findByProps({ testID: 'schedule-add-shift-fab' })).toBeDefined();

      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-card-sh_wed_staff' }).props.onPress();
      });
      expect(
        activeComponent!.root.findByProps({ testID: 'shift-detail-edit-button' }),
      ).toBeDefined();
      expect(
        activeComponent!.root.findByProps({ testID: 'shift-detail-delete-button' }),
      ).toBeDefined();

      // Switch to empty Friday 2026-12-11 -> Manager sees full-width Add shift in 16dp EmptyState
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-detail-sheet' }).props.onClose();
        activeComponent!.root
          .findByProps({ testID: 'schedule-week-selector-day-2026-12-11' })
          .props.onPress();
      });
      const dayEmpty = activeComponent!.root.findByProps({ testID: 'schedule-empty-day' });
      expect(StyleSheet.flatten(dayEmpty.props.style).paddingHorizontal).toBe(0);
      expect(activeComponent!.root.findByProps({ testID: 'schedule-empty-add-button' }).props.fullWidth).toBe(true);
    });
  });

  describe('4. Create, Edit, Delete flows & cache invalidation', () => {
    it('creates an overnight shift using DatePicker/24h TimePicker, prevents double-tap duplicate POSTs, and invalidates week cache', async () => {
      let currentShifts = [...sampleShifts];
      const getSpy = jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe(
            'u_owner_1',
            'olivia.owner@example.com',
            'team_harbour',
            'Harbour Bistro',
            'OWNER',
            'America/New_York',
          );
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return teamMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/shifts') {
          return currentShifts;
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      let resolvePost!: (val: Shift) => void;
      const postSpy = jest.spyOn(apiClient, 'post').mockImplementationOnce(
        () =>
          new Promise<Shift>((res) => {
            resolvePost = res;
          }),
      );

      await renderScreen();

      // Open create modal via FAB
      await act(async () => {
        findHostNode(activeComponent!.root, 'schedule-add-shift-fab').props.onPress();
      });
      expect(activeComponent!.root.findByProps({ testID: 'shift-form-modal' })).toBeDefined();

      // Fill title & note
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-title-input' }).props.onChangeText('Night Stock');
        activeComponent!.root.findByProps({ testID: 'shift-form-note-input' }).props.onChangeText('Lock back door');
      });

      // Pick start date 2026-12-10 via JS DatePicker inside ShiftFormModal
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-start-date-trigger' }).props.onPress();
      });
      await act(async () => {
        activeComponent!.root
          .findByProps({ testID: 'shift-form-date-picker-day-2026-12-10' })
          .props.onPress();
      });
      await act(async () => {
        findHostNode(activeComponent!.root, 'shift-form-date-picker-ok').props.onPress();
      });

      // Pick start time 22:00 and end time 06:00 via JS 24h TimePicker -> shows "Ends next day"
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-start-time-trigger' }).props.onPress();
      });
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-time-picker-hour' }).props.onChangeText('22');
        activeComponent!.root.findByProps({ testID: 'shift-form-time-picker-minute' }).props.onChangeText('00');
      });
      await act(async () => {
        findHostNode(activeComponent!.root, 'shift-form-time-picker-ok').props.onPress();
      });

      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-end-time-trigger' }).props.onPress();
      });
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-time-picker-hour' }).props.onChangeText('06');
        activeComponent!.root.findByProps({ testID: 'shift-form-time-picker-minute' }).props.onChangeText('00');
      });
      await act(async () => {
        findHostNode(activeComponent!.root, 'shift-form-time-picker-ok').props.onPress();
      });

      expect(
        collectText(activeComponent!.root.findByProps({ testID: 'shift-form-overnight-hint' }).props.children),
      ).toContain('Ends next day');

      // Select assignee u_staff_1 via searchable SelectField
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-assignee-select-input' }).props.onFocus();
      });
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-assignee-select-option-u_staff_1' }).props.onPress();
      });

      // Double-tap submit -> only ONE POST sent
      const shiftsCallsBeforeSave = getSpy.mock.calls.filter((c) => c[0].includes('/shifts')).length;
      const submitBtn = findHostNode(activeComponent!.root, 'shift-form-submit-button');
      await act(async () => {
        void submitBtn.props.onPress();
        void submitBtn.props.onPress();
      });
      expect(postSpy).toHaveBeenCalledTimes(1);
      expect(postSpy).toHaveBeenCalledWith('/api/v1/teams/team_harbour/shifts', {
        title: 'Night Stock',
        // Thu 2026-12-10 22:00 EST -> Fri 03:00Z; Fri 06:00 EST -> Fri 11:00Z
        startsAt: '2026-12-11T03:00:00.000Z',
        endsAt: '2026-12-11T11:00:00.000Z',
        assigneeUserId: 'u_staff_1',
        note: 'Lock back door',
      });

      const createdShift: Shift = {
        id: 'sh_new_night',
        teamId: 'team_harbour',
        title: 'Night Stock',
        startsAt: '2026-12-11T03:00:00.000Z',
        endsAt: '2026-12-11T11:00:00.000Z',
        assigneeUserId: 'u_staff_1',
        note: 'Lock back door',
        createdBy: 'u_owner_1',
        createdAt: '2026-12-09T12:05:00.000Z',
        updatedAt: '2026-12-09T12:05:00.000Z',
      };
      currentShifts = [...sampleShifts, createdShift];

      await act(async () => {
        resolvePost(createdShift);
      });
      await settle();

      expect(activeComponent!.root.findAllByProps({ testID: 'shift-form-modal' })).toHaveLength(0);
      expect(
        getSpy.mock.calls.filter((c) => c[0].includes('/shifts')).length,
      ).toBeGreaterThan(shiftsCallsBeforeSave);
      expect(collectText(activeComponent!.toJSON())).toContain('Night Stock');
      expect(collectText(activeComponent!.toJSON())).toContain('Shift added.');
    });

    it('edits a shift, invalidates week cache, and deletes via confirmation dialog', async () => {
      let currentShifts = [...sampleShifts];
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe(
            'u_owner_1',
            'olivia.owner@example.com',
            'team_harbour',
            'Harbour Bistro',
            'OWNER',
          );
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return teamMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/shifts') {
          return currentShifts;
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      const updatedShift: Shift = {
        ...sampleShifts[0],
        title: 'Updated Opening',
        updatedAt: '2026-12-09T12:15:00.000Z',
      };
      const patchSpy = jest.spyOn(apiClient, 'patch').mockResolvedValueOnce(updatedShift);
      const deleteSpy = jest
        .spyOn(apiClient, 'delete')
        .mockResolvedValueOnce({ id: 'sh_wed_owner', deleted: true });

      await renderScreen();

      // Open detail sheet -> Edit shift -> save PATCH
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-card-sh_wed_owner' }).props.onPress();
      });
      await act(async () => {
        findHostNode(activeComponent!.root, 'shift-detail-edit-button').props.onPress();
      });
      await act(async () => {
        activeComponent!.root
          .findByProps({ testID: 'shift-form-title-input' })
          .props.onChangeText('Updated Opening');
      });

      currentShifts = [updatedShift, sampleShifts[1], sampleShifts[2], sampleShifts[3]];
      await act(async () => {
        await findHostNode(activeComponent!.root, 'shift-form-submit-button').props.onPress();
      });
      await settle();

      expect(patchSpy).toHaveBeenCalledTimes(1);
      expect(patchSpy).toHaveBeenCalledWith(
        '/api/v1/teams/team_harbour/shifts/sh_wed_owner',
        expect.objectContaining({ title: 'Updated Opening' }),
      );
      expect(collectText(activeComponent!.toJSON())).toContain('Updated Opening');
      expect(collectText(activeComponent!.toJSON())).toContain('Shift updated.');

      // Open detail sheet -> Delete -> Cancel does not delete -> Confirm deletes
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-card-sh_wed_owner' }).props.onPress();
      });
      expect(collectText(activeComponent!.toJSON())).toContain('Wednesday, 9 December 2026');
      await act(async () => {
        findHostNode(activeComponent!.root, 'shift-detail-delete-button').props.onPress();
      });
      expect(collectText(activeComponent!.toJSON())).toContain(
        'Updated Opening on Wednesday, 9 December 2026',
      );
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-delete-dialog-dismiss' }).props.onPress();
      });
      expect(deleteSpy).not.toHaveBeenCalled();

      currentShifts = [sampleShifts[1], sampleShifts[2], sampleShifts[3]];
      await act(async () => {
        findHostNode(activeComponent!.root, 'shift-detail-delete-button').props.onPress();
      });
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'shift-delete-dialog-confirm' }).props.onPress();
      });
      await settle();

      expect(deleteSpy).toHaveBeenCalledWith('/api/v1/teams/team_harbour/shifts/sh_wed_owner');
      expect(collectText(activeComponent!.toJSON())).not.toContain('Updated Opening');
      expect(collectText(activeComponent!.toJSON())).toContain('Shift deleted.');
    });

    it('shows the "Ends next day" hint inside the create/edit shift form when end time is earlier than start time', async () => {
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe(
            'u_owner_1',
            'olivia.owner@example.com',
            'team_harbour',
            'Harbour Bistro',
            'OWNER',
            'America/New_York',
          );
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return teamMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/shifts') {
          return sampleShifts;
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await renderScreen();

      // Create mode: default 09:00 - 17:00 has no overnight hint yet
      await act(async () => {
        findHostNode(activeComponent!.root, 'schedule-add-shift-fab').props.onPress();
      });
      expect(
        activeComponent!.root.findAllByProps({ testID: 'shift-form-overnight-hint' }),
      ).toHaveLength(0);

      // Set end time to 06:00 (< 09:00) -> "Ends next day" hint appears inside the form
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-end-time-trigger' }).props.onPress();
      });
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-time-picker-hour' }).props.onChangeText('06');
        activeComponent!.root.findByProps({ testID: 'shift-form-time-picker-minute' }).props.onChangeText('00');
      });
      await act(async () => {
        findHostNode(activeComponent!.root, 'shift-form-time-picker-ok').props.onPress();
      });

      const createHint = collectText(
        activeComponent!.root.findByProps({ testID: 'shift-form-overnight-hint' }).props.children,
      );
      expect(createHint).toContain('Ends next day');
      expect(createHint).toContain('Thu, 10 Dec 2026');

      // Close create modal and open an existing overnight shift in edit mode -> hint renders
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-close' }).props.onPress();
      });
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-card-sh_wed_open' }).props.onPress();
      });
      await act(async () => {
        findHostNode(activeComponent!.root, 'shift-detail-edit-button').props.onPress();
      });

      const editHint = collectText(
        activeComponent!.root.findByProps({ testID: 'shift-form-overnight-hint' }).props.children,
      );
      expect(editHint).toContain('Ends next day');
      expect(editHint).toContain('Thu, 10 Dec 2026');
    });
  });

  describe('5. Error paths (400, 401, 403, 404 gone vs removed, 409) & Team Switch isolation', () => {
    it('shows a 400 VALIDATION_ERROR message under the shift form without raw error codes', async () => {
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe(
            'u_owner_1',
            'olivia.owner@example.com',
            'team_harbour',
            'Harbour Bistro',
            'OWNER',
          );
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return teamMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/shifts') {
          return sampleShifts;
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      const postSpy = jest.spyOn(apiClient, 'post').mockRejectedValueOnce(
        new ApiError({
          code: 'VALIDATION_ERROR',
          message: 'The request was invalid',
          status: 400,
        }),
      );

      await renderScreen();
      await act(async () => {
        findHostNode(activeComponent!.root, 'schedule-add-shift-fab').props.onPress();
      });
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-title-input' }).props.onChangeText('Bar Cover');
      });
      await act(async () => {
        await findHostNode(activeComponent!.root, 'shift-form-submit-button').props.onPress();
      });

      expect(postSpy).toHaveBeenCalledTimes(1);
      const alertNode = activeComponent!.root.findByProps({ testID: 'shift-form-validation-error' });
      const alertText = collectText(alertNode);
      expect(alertText).toContain('The request was invalid');
      expect(alertText).not.toContain('VALIDATION_ERROR');
    });

    it('shows plain-English errors for 409, 400, 403 and stays quiet on 401', async () => {
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe(
            'u_owner_1',
            'olivia.owner@example.com',
            'team_harbour',
            'Harbour Bistro',
            'OWNER',
          );
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return teamMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/shifts') {
          return sampleShifts;
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      const postSpy = jest.spyOn(apiClient, 'post');

      await renderScreen();
      await act(async () => {
        findHostNode(activeComponent!.root, 'schedule-add-shift-fab').props.onPress();
      });
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-title-input' }).props.onChangeText('Bar Cover');
      });

      // 409 SHIFT_OVERLAP -> friendly overlap banner without raw code
      postSpy.mockRejectedValueOnce(
        new ApiError({ code: 'SHIFT_OVERLAP', message: 'SHIFT_OVERLAP conflict', status: 409 }),
      );
      await act(async () => {
        await findHostNode(activeComponent!.root, 'shift-form-submit-button').props.onPress();
      });
      const overlapText = collectText(
        activeComponent!.root.findByProps({ testID: 'shift-form-overlap-alert' }),
      );
      expect(overlapText).toContain('This person already has a shift at that time');
      expect(overlapText).not.toContain('SHIFT_OVERLAP');

      // 400 VALIDATION_ERROR -> friendly validation alert without raw code
      postSpy.mockRejectedValueOnce(
        new ApiError({
          code: 'VALIDATION_ERROR',
          message: 'VALIDATION_ERROR invalid assignee',
          status: 400,
        }),
      );
      await act(async () => {
        await findHostNode(activeComponent!.root, 'shift-form-submit-button').props.onPress();
      });
      const valText = collectText(
        activeComponent!.root.findByProps({ testID: 'shift-form-validation-error' }),
      );
      expect(valText).toContain('Check the shift details and try again.');
      expect(valText).not.toContain('VALIDATION_ERROR');

      // 403 FORBIDDEN -> plain permission error
      postSpy.mockRejectedValueOnce(
        new ApiError({ code: 'FORBIDDEN', message: 'FORBIDDEN', status: 403 }),
      );
      await act(async () => {
        await findHostNode(activeComponent!.root, 'shift-form-submit-button').props.onPress();
      });
      expect(
        collectText(activeComponent!.root.findByProps({ testID: 'shift-form-general-error' })),
      ).toContain('You do not have permission to manage shifts.');

      // 401 UNAUTHENTICATED -> stays quiet (no general error alert rendered)
      postSpy.mockRejectedValueOnce(
        new ApiError({ code: 'UNAUTHENTICATED', message: 'Expired', status: 401 }),
      );
      await act(async () => {
        await findHostNode(activeComponent!.root, 'shift-form-submit-button').props.onPress();
      });
      expect(
        activeComponent!.root.findAllByProps({ testID: 'shift-form-general-error' }),
      ).toHaveLength(0);
    });

    it('distinguishes 404 stale deleted shift (closes back to Schedule + refreshes) from 404 team removal', async () => {
      let currentShifts = [...sampleShifts];
      let stillMember = true;

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          if (stillMember) {
            return buildMe(
              'u_owner_1',
              'olivia.owner@example.com',
              'team_harbour',
              'Harbour Bistro',
              'OWNER',
            );
          }
          return {
            user: {
              id: 'u_owner_1',
              email: 'olivia.owner@example.com',
              emailVerifiedAt: '2026-11-24T12:00:00.000Z',
              createdAt: '2026-11-24T12:00:00.000Z',
            },
            memberships: [
              {
                id: 'mem_backup',
                teamId: 'team_backup',
                role: 'STAFF',
                createdAt: '2026-11-24T14:00:00.000Z',
                team: {
                  id: 'team_backup',
                  name: 'Backup Cafe',
                  timeZone: 'Europe/London',
                  status: 'ACTIVE',
                  createdAt: '2026-11-24T14:00:00.000Z',
                },
              },
            ],
          };
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return teamMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/shifts') {
          return currentShifts;
        }
        if (endpoint === '/api/v1/teams/team_backup/members' || endpoint === '/api/v1/teams/team_backup/shifts') {
          return [];
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      const deleteSpy = jest.spyOn(apiClient, 'delete').mockRejectedValueOnce(
        new ApiError({ code: 'NOT_FOUND', message: 'Shift not found', status: 404 }),
      );

      await renderScreen();

      // Case A: stale deleted shift -> user still in team -> returns to Schedule, refreshes, shows message
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-card-sh_wed_owner' }).props.onPress();
      });
      await act(async () => {
        findHostNode(activeComponent!.root, 'shift-detail-delete-button').props.onPress();
      });
      currentShifts = [sampleShifts[1], sampleShifts[2], sampleShifts[3]];
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'shift-delete-dialog-confirm' }).props.onPress();
      });
      await settle();

      expect(activeComponent!.root.findAllByProps({ testID: 'shift-detail-sheet' })).toHaveLength(0);
      expect(collectText(activeComponent!.toJSON())).toContain('That shift is no longer available.');
      expect(collectText(activeComponent!.toJSON())).not.toContain('Opening Prep');

      // Case B: user removed from team -> 404 triggers /me check, purges shift cache, shows removal notice
      stillMember = false;
      deleteSpy.mockRejectedValueOnce(
        new ApiError({ code: 'NOT_FOUND', message: 'Not found', status: 404 }),
      );
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-card-sh_wed_staff' }).props.onPress();
      });
      await act(async () => {
        findHostNode(activeComponent!.root, 'shift-detail-delete-button').props.onPress();
      });
      await act(async () => {
        await activeComponent!.root.findByProps({ testID: 'shift-delete-dialog-confirm' }).props.onPress();
      });
      await settle();

      expect(queryClient.getQueryData(shiftQueryKeys.teamAll('team_harbour'))).toBeUndefined();
      expect(useAuthStore.getState().activeTeamId).toBe('team_backup');
      const removedText = collectText(activeComponent!.toJSON());
      expect(removedText).toContain('You are no longer a member of Harbour Bistro');
      expect(removedText).toContain('Backup Cafe');
    });

    it('isolates shifts, time zone, and filter state cleanly when switching teams', async () => {
      const alphaShifts: Shift[] = [
        {
          id: 'sh_alpha',
          teamId: 'team_alpha',
          title: 'Alpha Opening',
          startsAt: '2026-12-09T14:00:00.000Z',
          endsAt: '2026-12-09T20:00:00.000Z',
          assigneeUserId: 'u_multi_1',
          note: null,
          createdBy: 'u_multi_1',
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-01T10:00:00.000Z',
        },
      ];
      const betaShifts: Shift[] = [
        {
          id: 'sh_beta',
          teamId: 'team_beta',
          title: 'Tokyo Closing',
          startsAt: '2026-12-09T09:00:00.000Z',
          endsAt: '2026-12-09T14:00:00.000Z',
          assigneeUserId: 'u_other_2',
          note: null,
          createdBy: 'u_other_2',
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-01T10:00:00.000Z',
        },
      ];

      const multiMe: MeData = {
        user: {
          id: 'u_multi_1',
          email: 'multi.owner@example.com',
          emailVerifiedAt: '2026-11-24T12:00:00.000Z',
          createdAt: '2026-11-24T12:00:00.000Z',
        },
        memberships: [
          {
            id: 'mem_a',
            teamId: 'team_alpha',
            role: 'OWNER',
            createdAt: '2026-11-24T14:00:00.000Z',
            team: {
              id: 'team_alpha',
              name: 'Alpha Diner',
              timeZone: 'America/New_York',
              status: 'ACTIVE',
              createdAt: '2026-11-24T14:00:00.000Z',
            },
          },
          {
            id: 'mem_b',
            teamId: 'team_beta',
            role: 'STAFF',
            createdAt: '2026-11-24T14:00:00.000Z',
            team: {
              id: 'team_beta',
              name: 'Tokyo Sushi',
              timeZone: 'Asia/Tokyo',
              status: 'ACTIVE',
              createdAt: '2026-11-24T14:00:00.000Z',
            },
          },
        ],
      };

      useAuthStore.setState({
        user: { id: 'u_multi_1', email: 'multi.owner@example.com' },
        activeTeamId: 'team_alpha',
      });

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') return multiMe;
        if (endpoint === '/api/v1/teams/team_alpha/members') {
          return [
            {
              id: 'mem_a',
              userId: 'u_multi_1',
              role: 'OWNER',
              createdAt: '2026-11-24T14:00:00.000Z',
              user: { id: 'u_multi_1', email: 'multi.owner@example.com' },
            },
          ];
        }
        if (endpoint === '/api/v1/teams/team_beta/members') {
          return [
            {
              id: 'mem_b',
              userId: 'u_other_2',
              role: 'OWNER',
              createdAt: '2026-11-24T14:00:00.000Z',
              user: { id: 'u_other_2', email: 'chef@tokyo.example.com' },
            },
          ];
        }
        if (endpoint === '/api/v1/teams/team_alpha/shifts') return alphaShifts;
        if (endpoint === '/api/v1/teams/team_beta/shifts') return betaShifts;
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await renderScreen();
      expect(collectText(activeComponent!.toJSON())).toContain('Alpha Opening');
      expect(
        activeComponent!.root.findByProps({ testID: 'schedule-timezone-caption' }).props.children,
      ).toBe('America/New_York');

      // Enable "My shifts" on Team A before switching
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'schedule-my-shifts-chip' }).props.onPress();
      });

      // Open TeamSwitcherSheet and switch to Tokyo Sushi (where user is STAFF & myShiftsOnly resets)
      await act(async () => {
        activeComponent!.root.findByProps({ accessibilityLabel: 'Switch team' }).props.onPress();
      });
      await settle(2);
      await act(async () => {
        findHostNode(activeComponent!.root, 'switch-team-row-team_beta').props.onPress();
      });
      await settle();

      const betaText = collectText(activeComponent!.toJSON());
      expect(betaText).toContain('Tokyo Sushi');
      expect(betaText).toContain('Tokyo Closing');
      expect(betaText).not.toContain('Alpha Opening');
      expect(
        activeComponent!.root.findByProps({ testID: 'schedule-timezone-caption' }).props.children,
      ).toBe('Asia/Tokyo');
      expect(
        activeComponent!.root.findAllByProps({ testID: 'schedule-add-shift-fab' }),
      ).toHaveLength(0);
    });
  });

  describe('6. Phone-test fixes (A, B, E, F, G, H)', () => {
    it('Fix A: keeps Add/Save shift disabled until title has non-space characters, disables while saving, and re-enables after server errors', async () => {
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe(
            'u_owner_1',
            'olivia.owner@example.com',
            'team_harbour',
            'Harbour Bistro',
            'OWNER',
          );
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return teamMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/shifts') {
          return sampleShifts;
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      let rejectPost!: (err: unknown) => void;
      const postSpy = jest.spyOn(apiClient, 'post').mockImplementationOnce(
        () =>
          new Promise<Shift>((_res, rej) => {
            rejectPost = rej;
          }),
      );

      await renderScreen();
      await act(async () => {
        findHostNode(activeComponent!.root, 'schedule-add-shift-fab').props.onPress();
      });

      const getSubmitDisabled = () =>
        Boolean(
          findHostNode(activeComponent!.root, 'shift-form-submit-button').props.accessibilityState
            ?.disabled,
        );

      // Initially empty -> disabled
      expect(getSubmitDisabled()).toBe(true);

      // Spaces only -> still disabled
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-title-input' }).props.onChangeText('   ');
      });
      expect(getSubmitDisabled()).toBe(true);
      expect(postSpy).not.toHaveBeenCalled();

      // Valid non-space title -> enabled
      await act(async () => {
        activeComponent!.root
          .findByProps({ testID: 'shift-form-title-input' })
          .props.onChangeText('Kitchen Prep');
      });
      expect(getSubmitDisabled()).toBe(false);

      // While saving -> disabled
      await act(async () => {
        void findHostNode(activeComponent!.root, 'shift-form-submit-button').props.onPress();
      });
      expect(getSubmitDisabled()).toBe(true);

      // After server error -> enabled again
      await act(async () => {
        rejectPost(new ApiError({ code: 'VALIDATION_ERROR', message: 'The request was invalid', status: 400 }));
      });
      await settle();
      expect(getSubmitDisabled()).toBe(false);

      // Edit mode: clearing title to whitespace disables Save shift
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-close' }).props.onPress();
      });
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-card-sh_wed_owner' }).props.onPress();
      });
      await act(async () => {
        findHostNode(activeComponent!.root, 'shift-detail-edit-button').props.onPress();
      });
      expect(getSubmitDisabled()).toBe(false);
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-title-input' }).props.onChangeText('  ');
      });
      expect(getSubmitDisabled()).toBe(true);
    });

    it('Fix G: shows 409 overlap banner above Shift title, puts no error on Assign to, and clears banner when title, time, or assignee changes', async () => {
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe(
            'u_owner_1',
            'olivia.owner@example.com',
            'team_harbour',
            'Harbour Bistro',
            'OWNER',
          );
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return teamMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/shifts') {
          return sampleShifts;
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      const postSpy = jest.spyOn(apiClient, 'post').mockRejectedValue(
        new ApiError({ code: 'SHIFT_OVERLAP', message: 'Overlap', status: 409 }),
      );

      await renderScreen();
      await act(async () => {
        findHostNode(activeComponent!.root, 'schedule-add-shift-fab').props.onPress();
      });
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-title-input' }).props.onChangeText('Bar Cover');
      });

      await act(async () => {
        await findHostNode(activeComponent!.root, 'shift-form-submit-button').props.onPress();
      });

      // Immediately after 409 SHIFT_OVERLAP (without editing any field), submit stays enabled
      expect(
        findHostNode(activeComponent!.root, 'shift-form-submit-button').props.accessibilityState
          ?.disabled,
      ).toBe(false);

      // Banner sits above Shift title inside shift-form-stack, and Assign to has NO field error
      const stackNode = activeComponent!.root.findByProps({ testID: 'shift-form-stack' });
      const stackChildren = React.Children.toArray(stackNode.props.children).filter(Boolean) as React.ReactElement<{ testID?: string }>[];
      const alertIndex = stackChildren.findIndex(
        (child) => child.props?.testID === 'shift-form-overlap-alert',
      );
      const titleIndex = stackChildren.findIndex(
        (child) => child.props?.testID === 'shift-form-title-input',
      );
      expect(alertIndex).toBeGreaterThan(-1);
      expect(titleIndex).toBeGreaterThan(alertIndex);

      const assigneeField = activeComponent!.root.findByProps({
        testID: 'shift-form-assignee-select',
      });
      expect(assigneeField.props.error).toBeUndefined();
      expect(
        collectText(activeComponent!.root.findByProps({ testID: 'shift-form-overlap-alert' })),
      ).toContain('This person already has a shift at that time');

      // 1) Clear on title change
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-title-input' }).props.onChangeText('Bar Cover 2');
      });
      expect(
        activeComponent!.root.findAllByProps({ testID: 'shift-form-overlap-alert' }),
      ).toHaveLength(0);

      // Trigger 409 again -> 2) Clear on time change
      await act(async () => {
        await findHostNode(activeComponent!.root, 'shift-form-submit-button').props.onPress();
      });
      expect(
        activeComponent!.root.findAllByProps({ testID: 'shift-form-overlap-alert' }).length,
      ).toBeGreaterThan(0);
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-end-time-trigger' }).props.onPress();
      });
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-time-picker-hour' }).props.onChangeText('18');
      });
      await act(async () => {
        findHostNode(activeComponent!.root, 'shift-form-time-picker-ok').props.onPress();
      });
      expect(
        activeComponent!.root.findAllByProps({ testID: 'shift-form-overlap-alert' }),
      ).toHaveLength(0);

      // Trigger 409 again -> 3) Clear on assignee change
      await act(async () => {
        await findHostNode(activeComponent!.root, 'shift-form-submit-button').props.onPress();
      });
      expect(
        activeComponent!.root.findAllByProps({ testID: 'shift-form-overlap-alert' }).length,
      ).toBeGreaterThan(0);
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-assignee-select-input' }).props.onFocus();
      });
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-form-assignee-select-option-u_staff_1' }).props.onPress();
      });
      expect(
        activeComponent!.root.findAllByProps({ testID: 'shift-form-overlap-alert' }),
      ).toHaveLength(0);
      expect(postSpy).toHaveBeenCalledTimes(3);
    });

    it('Fix H: displays full date with day number on one line in 60/40 date/time row and stacks cleanly at largest system font scale', async () => {
      const normalMetrics = { width: 360, height: 780, scale: 3, fontScale: 1.0 };
      const dimSpy = jest.spyOn(ReactNative.Dimensions, 'get').mockReturnValue(normalMetrics);
      const winSpy = jest.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue(normalMetrics);

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe(
            'u_owner_1',
            'olivia.owner@example.com',
            'team_harbour',
            'Harbour Bistro',
            'OWNER',
          );
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return teamMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/shifts') {
          return sampleShifts;
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await renderScreen();
      await act(async () => {
        findHostNode(activeComponent!.root, 'schedule-add-shift-fab').props.onPress();
      });

      const startDateVal = activeComponent!.root.findByProps({
        testID: 'shift-form-start-date-value',
      });
      const endDateVal = activeComponent!.root.findByProps({
        testID: 'shift-form-end-date-value',
      });
      expect(startDateVal.props.children).toBe('Wed, 9 Dec 2026');
      expect(endDateVal.props.children).toBe('Wed, 9 Dec 2026');
      expect(startDateVal.props.numberOfLines).toBe(1);
      expect(endDateVal.props.numberOfLines).toBe(1);

      const findAncestorWith = (
        triggerTestID: string,
        predicate: (flat: ReactNative.ViewStyle) => boolean,
      ) => {
        let cur: renderer.ReactTestInstance | null = activeComponent!.root.findByProps({
          testID: triggerTestID,
        });
        while (cur) {
          const flat = StyleSheet.flatten(cur.props.style) as ReactNative.ViewStyle | undefined;
          if (cur.type === View && flat && predicate(flat)) {
            return flat;
          }
          cur = cur.parent;
        }
        return {};
      };

      expect(
        findAncestorWith('shift-form-start-date-trigger', (s) => typeof s.flex === 'number').flex,
      ).toBe(3);
      expect(
        findAncestorWith('shift-form-start-time-trigger', (s) => typeof s.flex === 'number').flex,
      ).toBe(2);

      // Re-render at largest Android font scale (2.0x) -> stacks vertically at full width
      await act(async () => {
        activeComponent?.unmount();
      });
      const largeMetrics = { width: 360, height: 780, scale: 3, fontScale: 2.0 };
      dimSpy.mockReturnValue(largeMetrics);
      winSpy.mockReturnValue(largeMetrics);

      await renderScreen();
      await act(async () => {
        findHostNode(activeComponent!.root, 'schedule-add-shift-fab').props.onPress();
      });

      expect(
        findAncestorWith(
          'shift-form-start-date-trigger',
          (s) => s.flexDirection === 'column',
        ).flexDirection,
      ).toBe('column');
      expect(
        activeComponent!.root.findByProps({ testID: 'shift-form-start-date-value' }).props.children,
      ).toBe('Wed, 9 Dec 2026');
    });

    it('Fixes B & E: centers role pill in TeamSwitcherSheet and uses surfaceContainerLowest only on selected row', async () => {
      expect(componentTokens.snackbarRadius).toBe(12);

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <View style={{ flex: 1 }}>
              <TeamSwitcherSheet
                open
                memberships={[
                  {
                    id: 'mem_1',
                    teamId: 'team_a',
                    role: 'STAFF',
                    createdAt: '2026-11-24T14:00:00.000Z',
                    team: {
                      id: 'team_a',
                      name: 'Harbour Bistro',
                      timeZone: 'America/New_York',
                      status: 'ACTIVE',
                      createdAt: '2026-11-24T14:00:00.000Z',
                    },
                  },
                  {
                    id: 'mem_2',
                    teamId: 'team_b',
                    role: 'STAFF',
                    createdAt: '2026-11-24T14:00:00.000Z',
                    team: {
                      id: 'team_b',
                      name: 'Harbour Annex',
                      timeZone: 'America/New_York',
                      status: 'ACTIVE',
                      createdAt: '2026-11-24T14:00:00.000Z',
                    },
                  },
                ]}
                activeTeamId="team_a"
                loading={false}
                hasError={false}
                onRetry={jest.fn()}
                onSelectTeam={jest.fn()}
                onClose={jest.fn()}
              />
              <Snackbar testID="shared-snackbar-check" open message="Saved" onClose={jest.fn()} />
            </View>
          </ThemeProvider>,
        );
      });

      const roleWrap = activeComponent!.root.findAllByProps({
        testID: 'switch-team-role-team_a',
      })[0]?.parent;
      expect(StyleSheet.flatten(roleWrap?.props.style).alignSelf).toBe('center');

      const selectedBadge = activeComponent!.root.findByProps({
        testID: 'switch-team-role-team_a',
      });
      const unselectedBadge = activeComponent!.root.findByProps({
        testID: 'switch-team-role-team_b',
      });
      expect(
        selectedBadge.findAllByProps({}).some((n) => {
          const flat = StyleSheet.flatten(n.props.style);
          return flat?.backgroundColor === lightColors.surfaceContainerLowest;
        }),
      ).toBe(true);
      expect(
        unselectedBadge.findAllByProps({}).some((n) => {
          const flat = StyleSheet.flatten(n.props.style);
          return flat?.backgroundColor === lightColors.roleStaffBg;
        }),
      ).toBe(true);

      const snackbarBox = activeComponent!.root
        .findAllByProps({ testID: 'shared-snackbar-check' })
        .find((node) => node.type === View);
      expect(snackbarBox).toBeDefined();
      expect(StyleSheet.flatten(snackbarBox!.props.style).borderRadius).toBe(12);
      const snackbarWrapStyle = StyleSheet.flatten(snackbarBox!.parent?.props.style);
      expect(snackbarWrapStyle.paddingHorizontal).toBe(16);
      expect(snackbarWrapStyle.bottom).toBe(16);
    });

    it('Polish Part 1: ShiftFormModal uses right circular Close button, plain background, no TopAppBar, and pinned bottom CTAs in Add and Edit modes', async () => {
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe(
            'u_owner_1',
            'olivia.owner@example.com',
            'team_harbour',
            'Harbour Bistro',
            'OWNER',
          );
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          return teamMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/shifts') {
          return sampleShifts;
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await renderScreen();

      // Open New shift (Add mode)
      await act(async () => {
        findHostNode(activeComponent!.root, 'schedule-add-shift-fab').props.onPress();
      });

      const addModal = activeComponent!.root.findByProps({ testID: 'shift-form-modal' });
      const addModalHost = activeComponent!.root.find(
        (n) => n.type === View && n.props.testID === 'shift-form-modal',
      );
      expect(addModal.findAllByType(TopAppBar)).toHaveLength(0);
      expect(addModal.findAllByType(GradientBackground)).toHaveLength(0);
      expect(StyleSheet.flatten(addModalHost.props.style).backgroundColor).toBe(lightColors.background);

      const closeBtn = addModal.findByProps({ testID: 'shift-form-close' });
      expect(closeBtn.props.accessibilityLabel).toBe('Close');
      expect(StyleSheet.flatten(closeBtn.parent?.props.style)).toMatchObject({
        flexDirection: 'row',
        justifyContent: 'flex-end',
      });
      expect(StyleSheet.flatten(closeBtn.props.style({ pressed: false }))).toMatchObject({
        width: 48,
        height: 48,
        borderWidth: 1,
        borderColor: lightColors.outlineVariant,
        backgroundColor: lightColors.cardSurface,
      });

      expect(addModal.findByProps({ testID: 'shift-form-title' }).props.children).toBe('New shift');
      const addFooter = addModal.findByProps({ testID: 'shift-form-modal-footer' });
      expect(addFooter.findByProps({ testID: 'shift-form-submit-button' }).props.children).toBe('Add shift');
      expect(addFooter.findAllByProps({ testID: 'shift-form-delete-button' })).toHaveLength(0);

      await act(async () => {
        closeBtn.props.onPress();
      });

      // Open Edit shift
      await act(async () => {
        activeComponent!.root.findByProps({ testID: 'shift-card-sh_wed_owner' }).props.onPress();
      });
      await act(async () => {
        findHostNode(activeComponent!.root, 'shift-detail-edit-button').props.onPress();
      });

      const editModal = activeComponent!.root.findByProps({ testID: 'shift-form-modal' });
      expect(editModal.findAllByType(TopAppBar)).toHaveLength(0);
      expect(editModal.findAllByType(GradientBackground)).toHaveLength(0);
      expect(editModal.findByProps({ testID: 'shift-form-title' }).props.children).toBe('Edit shift');
      expect(editModal.findByProps({ testID: 'shift-form-close' }).props.accessibilityLabel).toBe('Close');

      const editFooter = editModal.findByProps({ testID: 'shift-form-modal-footer' });
      const editFooterButtons = editFooter.findAllByType(Button);
      expect(editFooterButtons.length).toBe(2);
      expect(
        editFooter.findByProps({ testID: 'shift-form-submit-button' }).props.children,
      ).toBe('Save shift');
      expect(
        editFooter.findByProps({ testID: 'shift-form-delete-button' }).props.children,
      ).toBe('Delete shift');
      expect(StyleSheet.flatten(editFooter.findByProps({ testID: 'shift-form-footer-actions' }).props.style).gap).toBe(12);
    });
  });
});
