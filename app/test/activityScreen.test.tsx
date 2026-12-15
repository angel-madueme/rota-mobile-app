import React from 'react';
import { View, StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { FlashList } from '@shopify/flash-list';
import { ThemeProvider, lightColors } from '../src/theme';
import { Divider } from '../src/components/containment/ListItem';
import { Icon } from '../src/components/core/Icon';
import ActivityScreen from '../src/app/home/activity';
import { HomeTabBar, HOME_TABS } from '../src/app/home/_layout';
import { ActivityRow } from '../src/components/rota/scheduling/ActivityRow';
import { apiClient, ApiError } from '../src/lib/apiClient';
import { useAuthStore } from '../src/lib/authStore';
import { queryClient } from '../src/lib/queryClient';
import { activityQueryKeys } from '../src/lib/activityKeys';
import { type ActivityPage } from '../src/lib/activity';
import { type ActivityEvent } from '../src/lib/activityText';
import { ME_QUERY_KEY, type MeData, type TeamRole } from '../src/lib/teams';
import { resetRemovedNoticeStore, useRemovedNoticeStore } from '../src/lib/removedNoticeStore';
import { handleTeam404RemovalCheck } from '../src/lib/teamRemoval';
import { useCreateShiftMutation, useUpdateShiftMutation, useDeleteShiftMutation, type Shift } from '../src/lib/shifts';
import { useCreateSwapMutation, useApproveSwapMutation, useRejectSwapMutation, useCancelSwapMutation } from '../src/lib/swaps';

const mockRouter = { replace: jest.fn(), push: jest.fn() };
jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => mockRouter, usePathname: () => '/home/activity',
    useFocusEffect: (cb: () => void) => React.useEffect(cb, [cb]),
    Tabs: Object.assign(() => null, { Screen: () => null }),
  };
});
// Native layout and recycling need a phone. Keep real list props and render rows here.
jest.mock('@shopify/flash-list', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { FlashList: (props: {
    data: ActivityEvent[]; renderItem: (info: { item: ActivityEvent }) => React.ReactNode;
    ListFooterComponent: React.ReactNode; ListEmptyComponent: React.ReactNode;
    ItemSeparatorComponent?: React.ComponentType;
  }) => React.createElement(View, { testID: 'mock-flash-list' },
    props.data.length ? props.data.map((item, index) =>
      React.createElement(React.Fragment, { key: item.id },
        index > 0 && props.ItemSeparatorComponent ? React.createElement(props.ItemSeparatorComponent) : null,
        props.renderItem({ item })))
      : props.ListEmptyComponent, props.ListFooterComponent) };
});
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(), deleteItemAsync: jest.fn(),
}));
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(), hideAsync: jest.fn(),
}));
jest.mock('expo-notifications', () => ({
  getLastNotificationResponseAsync: jest.fn(async () => null),
}));

function buildMe(role: TeamRole = 'OWNER', zone = 'Africa/Lagos'): MeData {
  return {
    user: { id: 'owner', email: 'owner@example.com', emailVerifiedAt: '2026-12-01', createdAt: '' },
    memberships: ['teamA', 'teamB'].map((teamId) => ({
      id: teamId, teamId, role, createdAt: '',
      team: { id: teamId, name: teamId, timeZone: zone, status: 'ACTIVE', createdAt: '' },
    })),
  };
}
function event(id: string): ActivityEvent {
  return { id, type: 'SHIFT_DELETED', occurredAt: '2026-12-07T13:30:00.000Z',
    payload: { actorEmail: 'owner@example.com', title: id } };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const invalid = (status: number, code: string) => new ApiError({
  status, code, message: 'Private server text',
});

describe('Activity tab', () => {
  let component: renderer.ReactTestRenderer | undefined;
  let me: MeData;
  let get: jest.SpyInstance;
  const defaults = queryClient.getDefaultOptions();
  beforeEach(() => {
    resetRemovedNoticeStore();
    queryClient.clear();
    queryClient.setDefaultOptions({
      queries: { retry: false, retryDelay: 0, gcTime: Infinity },
      mutations: { retry: false, gcTime: 0 },
    });
    useAuthStore.setState({ status: 'signedIn', user: { id: 'owner', email: 'owner@example.com' },
      accessToken: 'test', activeTeamId: 'teamA', teamSwitchEpoch: 0 });
    me = buildMe();
    get = jest.spyOn(apiClient, 'get').mockImplementation(async (url) => {
      if (url === '/api/v1/me') return me;
      if (url.endsWith('/members')) return [{
        id: 'member', userId: 'owner', role: 'OWNER', createdAt: '',
        user: { id: 'owner', email: 'owner@example.com' },
      }];
      if (url.endsWith('/activity')) return { items: [event(url.includes('teamA') ? 'A' : 'B')], nextCursor: null };
      throw new Error('Unexpected test endpoint');
    });
  });
  afterEach(async () => {
    await act(async () => { component?.unmount(); });
    await queryClient.cancelQueries();
    queryClient.clear();
    queryClient.setDefaultOptions(defaults);
    resetRemovedNoticeStore();
    jest.restoreAllMocks();
  });
  async function settle() {
    for (let i = 0; i < 5; i++) await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
  async function render(element: React.ReactElement = <ActivityScreen />) {
    await act(async () => { component = renderer.create(<ThemeProvider>{element}</ThemeProvider>); });
    await settle();
  }
  const root = () => component!.root;
  const list = () => root().findByType(FlashList);
  const ids = () => list().props.data.map((item: ActivityEvent) => item.id);
  const feedCalls = () => get.mock.calls.filter(([url]) => url.endsWith('/activity'));
  async function press(testID: string) {
    await act(async () => { root().findAllByProps({ testID })[0].props.onPress(); });
    await settle();
  }

  it.each(['OWNER', 'MANAGER', 'STAFF'] as const)('shows Activity for %s and keeps Settings last', async (role) => {
    me = buildMe(role);
    await render();
    expect(root().findAllByProps({ testID: 'activity-screen' }).length).toBeGreaterThan(0);
    expect(HOME_TABS.map((tab) => tab.value)).toEqual(['schedule', 'team', 'activity', 'settings']);
    expect(ids()).toEqual(['A']);
  });
  it('selects Activity with the fixed fill pill and no tick', async () => {
    await render(<HomeTabBar state={{ index: 2, routes: HOME_TABS.map((tab) => ({ name: tab.value })) }} />);
    const tab = root().findByProps({ testID: 'nav-tab-activity' });
    expect(tab.props.accessibilityState.selected).toBe(true);
    const pill = root().findByProps({ testID: 'nav-indicator-container-activity' });
    expect(StyleSheet.flatten(pill.props.style)).toMatchObject({ width: 64, height: 32 });
    expect(root().findAllByType(Icon).some((icon) => /check|tick/.test(icon.props.name))).toBe(false);
    expect(root().findAllByProps({ testID: 'nav-indicator-activity' }).length).toBeGreaterThan(0);
  });
  it('loads page one and sends an opaque cursor only once while a page is loading', async () => {
    const pending = deferred<ActivityPage>();
    const original = get.getMockImplementation();
    get.mockImplementation((url, options) => url.endsWith('/activity')
      ? options?.params?.cursor ? pending.promise
        : Promise.resolve({ items: [event('one')], nextCursor: 'opaque.position' })
      : original!(url, options));
    await render();
    expect(feedCalls()[0][1].params).toEqual({ limit: 20, cursor: undefined });
    await act(async () => { list().props.onEndReached(); list().props.onEndReached(); });
    await settle();
    expect(feedCalls()).toHaveLength(2);
    expect(feedCalls()[1][1].params.cursor).toBe('opaque.position');
    expect(root().findAllByProps({ testID: 'activity-next-loading' }).length).toBeGreaterThan(0);
    await act(async () => { pending.resolve({ items: [event('two')], nextCursor: null }); });
    await settle();
    expect(ids()).toEqual(['one', 'two']);
    expect(root().findAllByType(Divider)).toHaveLength(1);
    await act(async () => { list().props.onEndReached(); });
    expect(feedCalls()).toHaveLength(2);
    expect(root().findAllByProps({ testID: 'activity-end' }).length).toBeGreaterThan(0);
  });
  it('keeps loaded pages after a next-page failure and retries from the footer', async () => {
    let failed = false;
    const original = get.getMockImplementation();
    get.mockImplementation((url, options) => {
      if (!url.endsWith('/activity')) return original!(url, options);
      if (!options?.params?.cursor) return Promise.resolve({ items: [event('one')], nextCursor: 'next' });
      return failed
        ? Promise.resolve({ items: [event('two')], nextCursor: null })
        : Promise.reject(invalid(429, 'RATE_LIMITED'));
    });
    await render();
    await act(async () => { list().props.onEndReached(); }); await settle();
    expect(ids()).toEqual(['one']);
    expect(root().findAllByProps({ testID: 'activity-next-error' }).length).toBeGreaterThan(0);
    expect(root().findByProps({ testID: 'activity-next-retry' }).props.fullWidth).toBe(false);
    const calls = feedCalls().length;
    await act(async () => { list().props.onEndReached(); });
    expect(feedCalls()).toHaveLength(calls);
    failed = true;
    await press('activity-next-retry');
    expect(ids()).toEqual(['one', 'two']);
  });
  it('pull to refresh discards later pages and fetches only page one', async () => {
    const original = get.getMockImplementation();
    get.mockImplementation((url, options) => url.endsWith('/activity')
      ? Promise.resolve(options?.params?.cursor
        ? { items: [event('two')], nextCursor: null }
        : { items: [event('one')], nextCursor: 'next' })
      : original!(url, options));
    await render();
    await act(async () => { list().props.onEndReached(); }); await settle();
    expect(ids()).toEqual(['one', 'two']);
    const before = feedCalls().length;
    await act(async () => { list().props.onRefresh(); }); await settle();
    expect(feedCalls().slice(before).map((call) => call[1].params.cursor)).toEqual([undefined]);
    expect(ids()).toEqual(['one']);
  });
  it('silently restarts page one after a 400 invalid cursor', async () => {
    const original = get.getMockImplementation();
    get.mockImplementation((url, options) => url.endsWith('/activity')
      ? options?.params?.cursor
        ? Promise.reject(invalid(400, 'VALIDATION_ERROR'))
        : Promise.resolve({ items: [event('one')], nextCursor: 'old-secret-cursor' })
      : original!(url, options));
    await render();
    await act(async () => { list().props.onEndReached(); }); await settle();
    expect(feedCalls().map((call) => call[1].params.cursor)).toEqual([undefined, 'old-secret-cursor', undefined]);
    expect(root().findAllByProps({ testID: 'activity-error' })).toHaveLength(0);
    expect(root().findAllByProps({ testID: 'activity-next-error' })).toHaveLength(0);
    expect(JSON.stringify(component!.toJSON())).not.toContain('Private server text');
  });
  it('renders a loading skeleton then the required empty state', async () => {
    const pending = deferred<ActivityPage>();
    const original = get.getMockImplementation();
    get.mockImplementation((url, options) => url.endsWith('/activity') ? pending.promise : original!(url, options));
    await render();
    expect(root().findAllByProps({ testID: 'activity-loading' }).length).toBeGreaterThan(0);
    await act(async () => { pending.resolve({ items: [], nextCursor: null }); }); await settle();
    const json = JSON.stringify(component!.toJSON());
    expect(json).toContain('No activity yet');
    expect(json).toContain('Shifts and swaps will appear here.');
  });
  it.each([
    ['rate limit', invalid(429, 'RATE_LIMITED'), 'Too many requests. Please wait a moment and try again.'],
    ['server failure', invalid(500, 'INTERNAL'), 'Could not load activity right now. Check your connection and try again.'],
    ['network failure', new Error('Private network details'), 'Could not load activity right now. Check your connection and try again.'],
  ])('shows safe error copy and Retry for %s', async (_name, error, copy) => {
    let fails = true;
    const original = get.getMockImplementation();
    get.mockImplementation((url, options) => url.endsWith('/activity') && fails
      ? Promise.reject(error) : original!(url, options));
    await render();
    expect(JSON.stringify(component!.toJSON())).toContain(copy);
    expect(JSON.stringify(component!.toJSON())).not.toContain('Private');
    const actErr = root().findByProps({ testID: 'activity-error' });
    expect(StyleSheet.flatten(actErr.props.style).paddingHorizontal).toBe(0);
    expect(root().findByProps({ testID: 'activity-retry' }).props.fullWidth).toBe(true);
    fails = false;
    await press('activity-retry');
    expect(ids()).toEqual(['A']);
  });
  it('uses the removal flow for a feed 404 and purges activity', async () => {
    const original = get.getMockImplementation();
    get.mockImplementation((url, options) => {
      if (url.endsWith('/activity')) {
        me = { ...me, memberships: me.memberships.filter((item) => item.teamId === 'teamB') };
        return Promise.reject(invalid(404, 'NOT_FOUND'));
      }
      return original!(url, options);
    });
    await render(); await settle();
    expect(useAuthStore.getState().activeTeamId).toBe('teamB');
    expect(useRemovedNoticeStore.getState().notice?.removedTeamName).toBe('teamA');
    expect(queryClient.getQueryData(activityQueryKeys.teamAll('teamA'))).toBeUndefined();
  });
  it('shows no old-team items during a team switch', async () => {
    await render();
    const pending = deferred<ActivityPage>();
    const original = get.getMockImplementation();
    get.mockImplementation((url, options) => url === '/api/v1/teams/teamB/activity'
      ? pending.promise : original!(url, options));
    await act(async () => { useAuthStore.getState().setActiveTeamId('teamB'); });
    await settle();
    expect(root().findAllByProps({ testID: 'activity-row-A' })).toHaveLength(0);
    await act(async () => { pending.resolve({ items: [event('B')], nextCursor: null }); }); await settle();
    expect(ids()).toEqual(['B']);
  });
  it('shows the team-zone time and an info alert on the device-zone fallback path', async () => {
    me = buildMe('STAFF', '');
    await render();
    expect(root().findAllByProps({ testID: 'activity-tz-fallback-alert' }).length).toBeGreaterThan(0);
    expect(JSON.stringify(component!.toJSON())).toContain('Showing times in your device time zone');
  });
  it('keeps email while the roster loads or fails and uses Former team member only after success', async () => {
    const roster = deferred<unknown[]>();
    const original = get.getMockImplementation();
    get.mockImplementation((url, options) => url.endsWith('/members') ? roster.promise : original!(url, options));
    await render();
    const row = () => root().findByType(ActivityRow);
    expect(row().props.rosterEmails).toBeUndefined();
    expect(JSON.stringify(component!.toJSON())).toContain('owner@example.com deleted A.');
    await act(async () => { roster.reject(invalid(500, 'INTERNAL')); }); await settle();
    expect(row().props.rosterEmails).toBeUndefined();
    expect(JSON.stringify(component!.toJSON())).toContain('owner@example.com deleted A.');
    get.mockImplementation((url, options) => url.endsWith('/members') ? Promise.resolve([]) : original!(url, options));
    await act(async () => { await queryClient.refetchQueries({ queryKey: ['teams', 'teamA', 'members'] }); });
    await settle();
    expect(JSON.stringify(component!.toJSON())).toContain('Former team member deleted A.');
  });
  it('gives each row its full sentence and time, wrapping text without actions or ticks', async () => {
    await render();
    const row = root().findAllByProps({ testID: 'activity-row-A' }).find((node) => node.props.accessible)!;
    expect(row.props.accessibilityLabel).toBe('owner@example.com deleted A. Mon, 7 Dec, 14:30');
    expect(row.props.onPress).toBeUndefined();
    expect(row.findAllByProps({ numberOfLines: 3 }).length).toBeGreaterThan(0);
    expect(root().findAllByType(Icon).some((icon) => /check|tick/.test(icon.props.name))).toBe(false);
    expect(list().props.keyExtractor(event('A'))).toBe('A');
    expect(list().props.getItemType(event('A'))).toBe('SHIFT_DELETED');
  });
  it('purges activity when route sync learns that membership ended', async () => {
    await render();
    await act(async () => {
      queryClient.setQueryData(ME_QUERY_KEY, { ...me, memberships: [me.memberships[1]] });
    });
    await settle();
    expect(queryClient.getQueryData(activityQueryKeys.teamAll('teamA'))).toBeUndefined();
    expect(useAuthStore.getState().activeTeamId).toBe('teamB');
  });
  it('purges activity after the shared removal check confirms lost membership', async () => {
    queryClient.setQueryData(activityQueryKeys.teamAll('teamA'), { pages: [], pageParams: [] });
    me = { ...me, memberships: [me.memberships[1]] };
    await handleTeam404RemovalCheck('teamA', 'teamA', useAuthStore.getState().setActiveTeamId);
    expect(queryClient.getQueryData(activityQueryKeys.teamAll('teamA'))).toBeUndefined();
  });


  it('places dividers only between activity rows, with none at either edge', async () => {
    const original = get.getMockImplementation();
    get.mockImplementation((url, options) => url.endsWith('/activity')
      ? Promise.resolve({ items: [event('one'), event('two'), event('three')], nextCursor: null })
      : original!(url, options));
    await render();
    expect(list().props.ItemSeparatorComponent).toBeDefined();
    expect(root().findAllByType(Divider)).toHaveLength(2);
    const contents = root().findAllByProps({ testID: 'mock-flash-list' }).at(-1)!.children;
    expect(contents.map((node) => typeof node === 'string' ? node
      : node.type === ActivityRow ? node.props.event.id
        : node.findAllByType(Divider).length ? 'divider' : 'footer'))
      .toEqual(['one', 'divider', 'two', 'divider', 'three', 'footer']);
  });
  it('renders no divider for a single activity row', async () => {
    await render();
    expect(ids()).toEqual(['A']);
    expect(root().findAllByType(Divider)).toHaveLength(0);
  });
  it('renders no divider for an empty activity feed', async () => {
    const original = get.getMockImplementation();
    get.mockImplementation((url, options) => url.endsWith('/activity')
      ? Promise.resolve({ items: [], nextCursor: null }) : original!(url, options));
    await render();
    expect(root().findAllByType(Divider)).toHaveLength(0);
  });
  it('hides the thin activity divider from screen readers without font-sized content', async () => {
    const original = get.getMockImplementation();
    get.mockImplementation((url, options) => url.endsWith('/activity')
      ? Promise.resolve({ items: [event('one'), event('two')], nextCursor: null })
      : original!(url, options));
    await render();
    const separator = root().findByProps({ testID: 'activity-divider' });
    expect(separator.props.accessible).toBe(false);
    expect(separator.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(separator.props.accessibilityElementsHidden).toBe(true);
    const divider = separator.findByType(Divider).findAll((node) => String(node.type) === 'View').at(-1)!;
    expect(StyleSheet.flatten(divider.props.style)).toMatchObject({
      height: 1, width: '100%', marginLeft: 0, marginRight: 0,
      backgroundColor: lightColors.outlineVariant,
    });
    expect(divider.children).toHaveLength(0);
    expect(list().props.contentContainerStyle.paddingHorizontal).toBe(16);
  });
  it('keeps the fixed fill pill without ticks through every tab switch in both directions', async () => {
    const routes = HOME_TABS.map((tab) => ({ name: tab.value }));
    await render(<HomeTabBar state={{ index: 0, routes }} />);
    const checkSelected = (value: string) => {
      for (const tab of HOME_TABS) {
        const selected = tab.value === value;
        const node = root().findByProps({ testID: `nav-tab-${tab.value}` });
        expect(node.props.accessibilityState.selected).toBe(selected);
        expect(node.findByType(Icon).props.fill).toBe(selected);
        expect(root().findAllByProps({ testID: `nav-indicator-${tab.value}` }).length > 0)
          .toBe(selected);
        const pill = root().findByProps({ testID: `nav-indicator-container-${tab.value}` });
        expect(StyleSheet.flatten(pill.props.style)).toMatchObject({ width: 64, height: 32 });
      }
      const fill = root().findByProps({ testID: `nav-indicator-${value}` });
      expect(StyleSheet.flatten(fill.props.style).backgroundColor).toBe(lightColors.primaryContainer);
      expect(root().findAllByType(Icon).some((icon) => /check|tick/.test(icon.props.name))).toBe(false);
    };
    const visit = async (value: string) => {
      mockRouter.replace.mockClear();
      await act(async () => {
        root().findByProps({ testID: `nav-tab-${value}` }).props.onPress();
      });
      expect(mockRouter.replace).toHaveBeenCalledWith(`/home/${value}`);
      await act(async () => {
        component!.update(<ThemeProvider><HomeTabBar
          state={{ index: routes.findIndex((route) => route.name === value), routes }} />
        </ThemeProvider>);
      });
      checkSelected(value);
    };
    checkSelected('schedule');
    // Walk forwards and back, then cover every remaining ordered pair.
    for (const value of ['team', 'activity', 'settings', 'activity', 'team', 'schedule']) {
      await visit(value);
    }
    for (const source of routes) {
      const current = root().findAll((node) =>
        node.props.accessibilityRole === 'tab' && node.props.accessibilityState?.selected)[0];
      if (current.props.testID !== `nav-tab-${source.name}`) await visit(source.name);
      for (const target of routes.filter((route) => route.name !== source.name)) {
        await visit(target.name);
        await visit(source.name);
      }
    }
  });

  const shift: Shift = { id: 'shift', teamId: 'teamA', title: 'Morning', startsAt: '2026-12-10T10:00:00.000Z',
    endsAt: '2026-12-10T18:00:00.000Z', assigneeUserId: 'owner', note: null, createdBy: 'owner', createdAt: '', updatedAt: '' };
  const mutations = ['shift create', 'shift edit', 'shift delete', 'swap request', 'swap approve', 'swap reject', 'swap cancel'] as const;
  it.each(mutations)('invalidates only the team activity after %s', async (name) => {
    let invoke!: () => Promise<unknown>;
    function Harness() {
      const create = useCreateShiftMutation('teamA');
      const edit = useUpdateShiftMutation('teamA');
      const remove = useDeleteShiftMutation('teamA');
      const request = useCreateSwapMutation('teamA', 'owner');
      const approve = useApproveSwapMutation('teamA');
      const reject = useRejectSwapMutation('teamA');
      const cancel = useCancelSwapMutation('teamA');
      invoke = {
        'shift create': () => create.mutateAsync({ title: 'Morning', startsAt: shift.startsAt, endsAt: shift.endsAt }),
        'shift edit': () => edit.mutateAsync({ shiftId: 'shift', patch: { title: 'Updated' } }),
        'shift delete': () => remove.mutateAsync('shift'),
        'swap request': () => request.mutateAsync({ shift, targetUserId: 'target' }),
        'swap approve': () => approve.mutateAsync('swap'),
        'swap reject': () => reject.mutateAsync('swap'),
        'swap cancel': () => cancel.mutateAsync('swap'),
      }[name];
      return <View />;
    }
    jest.spyOn(apiClient, 'post').mockResolvedValue({ id: 'swap', shiftId: 'shift', status: 'PENDING', shift });
    jest.spyOn(apiClient, 'patch').mockResolvedValue(shift);
    jest.spyOn(apiClient, 'delete').mockResolvedValue({ id: 'shift', deleted: true });
    queryClient.setQueryData(activityQueryKeys.teamAll('teamA'), { pages: [], pageParams: [] });
    queryClient.setQueryData(activityQueryKeys.teamAll('teamB'), { pages: [], pageParams: [] });
    await render(<Harness />);
    await act(async () => { await invoke(); });
    expect(queryClient.getQueryState(activityQueryKeys.teamAll('teamA'))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(activityQueryKeys.teamAll('teamB'))?.isInvalidated).toBe(false);
  });
});
