/**
 * ROTA - Shift Cover Part B Tests (Decision 0059)
 * Covers:
 * - Error mapping for cover mutations + SHIFT_HAS_PENDING_COVER on swaps
 * - StatusBadge priority (Offer pending > Needs cover > Open) & started shift suppression on ShiftCard + ShiftDetailSheet
 * - ShiftDetailSheet cover/swap footer matrix, 59m vs 61m cut-off, self-approve manager rule, <= 2 buttons, header 48dp IconButtons, 1.3x stacking
 * - SwapsScreen Cover offers section (Manager/Owner/Staff, hidden when empty without breaking empty/loading states)
 * - Query invalidation (shifts, coverOffers, swaps, activity) for all 6 cover mutations, offline error safety, and 402 TEAM_RESTRICTED
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Dimensions, StyleSheet, View } from 'react-native';
import { ThemeProvider } from '../src/theme';
import { Button } from '../src/components/actions/Button';
import { SheetActions } from '../src/components/overlays/SheetActions';
import { RemovedNoticeHost } from '../src/components/rota/people/RemovedFromTeamDialog';
import { resetRemovedNoticeStore } from '../src/lib/removedNoticeStore';
import { ShiftCard } from '../src/components/rota/scheduling/ShiftCard';
import { CoverOfferCard } from '../src/components/rota/scheduling/CoverOfferCard';
import { ShiftDetailSheet } from '../src/components/rota/scheduling/ShiftDetailSheet';
import { StatusBadge } from '../src/components/rota/scheduling/StatusBadge';
import SwapsScreen from '../src/app/swaps';
import { ApiError, apiClient } from '../src/lib/apiClient';
import { useAuthStore } from '../src/lib/authStore';
import { coverQueryKeys, type CoverOffer } from '../src/lib/cover';
import { mapCoverMutationError } from '../src/lib/coverErrors';
import { queryClient } from '../src/lib/queryClient';
import { shiftQueryKeys, type Shift } from '../src/lib/shifts';
import * as shiftTimeModule from '../src/lib/shiftTime';
import { mapSwapMutationError } from '../src/lib/swapErrors';
import { swapQueryKeys, type SwapRequest } from '../src/lib/swaps';
import { activityQueryKeys } from '../src/lib/activityKeys';
import type { MeData, TeamMember, TeamRole } from '../src/lib/teams';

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
    usePathname: () => '/swaps',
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
        teamId: 'team_harbour',
        role,
        createdAt: '2026-11-24T14:00:00.000Z',
        team: {
          id: 'team_harbour',
          name: 'Harbour Bistro',
          timeZone: 'America/New_York',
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

function findButton(root: renderer.ReactTestInstance, testID: string) {
  const matches = root.findAllByProps({ testID });
  return matches.find((n) => n.props.accessibilityRole === 'button') ?? matches[matches.length - 1];
}

describe('Shift Cover Part B (App)', () => {
  let activeComponent: renderer.ReactTestRenderer | undefined;
  const originalDefaultOptions = queryClient.getDefaultOptions();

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
    {
      id: 'mem_staff_3',
      userId: 'u_staff_3',
      role: 'STAFF',
      createdAt: '2026-11-24T14:40:00.000Z',
      user: { id: 'u_staff_3', email: 'jordan.staff@example.com' },
    },
  ];

  const baseShift: Shift = {
    id: 'sh_cover_1',
    teamId: 'team_harbour',
    title: 'Evening Bar',
    startsAt: '2026-12-09T14:00:00.000Z', // 2h after FROZEN_NOW
    endsAt: '2026-12-09T22:00:00.000Z',
    assigneeUserId: 'u_staff_1',
    needsCover: false,
    pendingCoverOffer: null,
    note: null,
    createdBy: 'u_owner_1',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  };

  const pendingOfferSample: CoverOffer = {
    id: 'cov_1',
    shiftId: 'sh_cover_1',
    offererUserId: 'u_staff_2',
    status: 'PENDING',
    createdAt: '2026-12-09T11:00:00.000Z',
    updatedAt: '2026-12-09T11:00:00.000Z',
    decidedAt: null,
    decidedByUserId: null,
    shift: {
      id: 'sh_cover_1',
      title: 'Evening Bar',
      startsAt: '2026-12-09T14:00:00.000Z',
      endsAt: '2026-12-09T22:00:00.000Z',
      assigneeUserId: 'u_staff_1',
      needsCover: true,
    },
  };

  beforeAll(() => {
    queryClient.setDefaultOptions({
      ...originalDefaultOptions,
      queries: { ...originalDefaultOptions.queries, retry: false, gcTime: 0 },
      mutations: { ...originalDefaultOptions.mutations, retry: false, gcTime: 0 },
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
    jest.spyOn(Dimensions, 'get').mockReturnValue({
      width: 360,
      height: 800,
      scale: 1,
      fontScale: 1,
    });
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

  describe('1. Cover Badge Priority & Started Shift Rules', () => {
    it('shows Offer pending > Needs cover > Open priority on ShiftCard and ShiftDetailSheet and hides cover badges on started shifts', async () => {
      // Priority 1: Offer pending beats Needs cover and Open on future shift
      const shiftOfferPending: Shift = {
        ...baseShift,
        assigneeUserId: null,
        needsCover: true,
        pendingCoverOffer: {
          id: 'cov_p1',
          offererUserId: 'u_staff_2',
          offererEmail: 'sam.staff@example.com',
          status: 'PENDING',
        },
      };
      await renderElement(
        <View>
          <ShiftCard
            testID="card-p1"
            title={shiftOfferPending.title}
            startsAt={shiftOfferPending.startsAt}
            endsAt={shiftOfferPending.endsAt}
            teamTimeZone="America/New_York"
            assigneeUserId={null}
            isUnassigned
            needsCover
            pendingCoverOffer={shiftOfferPending.pendingCoverOffer}
            now={FROZEN_NOW}
          />
          <ShiftDetailSheet
            shift={shiftOfferPending}
            teamId="team_harbour"
            teamTimeZone="America/New_York"
            currentUserId="u_staff_1"
            assigneeEmail={null}
            canManage={false}
            now={FROZEN_NOW}
            onClose={jest.fn()}
            onEdit={jest.fn()}
            onDeleted={jest.fn()}
            onNotFound={jest.fn()}
          />
        </View>,
      );
      const badgeStatuses = (testID: string) =>
        activeComponent!.root
          .findByProps({ testID })
          .findAllByType(StatusBadge)
          .map((b) => b.props.status);

      expect(textForTestId(activeComponent!.root, 'shift-card-cover-badge')).toContain('Offer pending');
      expect(textForTestId(activeComponent!.root, 'shift-detail-cover-badge')).toContain('Offer pending');
      expect(badgeStatuses('card-p1')).toEqual(['offer-pending']);

      // Priority 2: Needs cover beats Open when assigned or unassigned
      await renderElement(
        <ShiftCard
          testID="card-p2"
          title="Host"
          startsAt={baseShift.startsAt}
          endsAt={baseShift.endsAt}
          teamTimeZone="America/New_York"
          assigneeUserId="u_staff_1"
          currentUserId="u_staff_1"
          isMine
          needsCover
          pendingCoverOffer={null}
          now={FROZEN_NOW}
        />,
      );
      expect(textForTestId(activeComponent!.root, 'shift-card-cover-badge')).toContain('Needs cover');
      expect(badgeStatuses('card-p2')).toEqual(['mine', 'needs-cover']);

      // Priority 3: Open replaces Unassigned badge on future unassigned shifts (card and sheet)
      await renderElement(
        <View>
          <ShiftCard
            testID="card-p3"
            title="Open Host"
            startsAt={baseShift.startsAt}
            endsAt={baseShift.endsAt}
            teamTimeZone="America/New_York"
            assigneeUserId={null}
            isUnassigned
            needsCover={false}
            pendingCoverOffer={null}
            now={FROZEN_NOW}
          />
          <ShiftDetailSheet
            shift={{ ...baseShift, assigneeUserId: null, needsCover: false, pendingCoverOffer: null }}
            teamId="team_harbour"
            teamTimeZone="America/New_York"
            currentUserId="u_staff_1"
            assigneeEmail={null}
            canManage={false}
            now={FROZEN_NOW}
            onClose={jest.fn()}
            onEdit={jest.fn()}
            onDeleted={jest.fn()}
            onNotFound={jest.fn()}
          />
        </View>,
      );
      expect(textForTestId(activeComponent!.root, 'shift-card-cover-badge')).toContain('Open');
      expect(textForTestId(activeComponent!.root, 'shift-detail-cover-badge')).toContain('Open');
      expect(badgeStatuses('card-p3')).toEqual(['open']);

      // Started / past shift: hides cover badge, keeps Unassigned badge if unassigned
      const pastStartsAt = '2026-12-09T11:30:00.000Z';
      const pastEndsAt = '2026-12-09T19:30:00.000Z';
      await renderElement(
        <View>
          <ShiftCard
            testID="card-past"
            title="Past Open"
            startsAt={pastStartsAt}
            endsAt={pastEndsAt}
            teamTimeZone="America/New_York"
            assigneeUserId={null}
            isUnassigned
            needsCover
            pendingCoverOffer={shiftOfferPending.pendingCoverOffer}
            now={FROZEN_NOW}
          />
          <ShiftDetailSheet
            shift={{
              ...shiftOfferPending,
              startsAt: pastStartsAt,
              endsAt: pastEndsAt,
            }}
            teamId="team_harbour"
            teamTimeZone="America/New_York"
            currentUserId="u_staff_1"
            assigneeEmail={null}
            canManage={false}
            now={FROZEN_NOW}
            onClose={jest.fn()}
            onEdit={jest.fn()}
            onDeleted={jest.fn()}
            onNotFound={jest.fn()}
          />
        </View>,
      );
      expect(activeComponent!.root.findAllByProps({ testID: 'shift-card-cover-badge' })).toHaveLength(0);
      expect(activeComponent!.root.findAllByProps({ testID: 'shift-detail-cover-badge' })).toHaveLength(0);
      expect(badgeStatuses('card-past')).toEqual(['unassigned']);
    });
  });

  describe('2. ShiftDetailSheet Button Matrix, Cut-Off, Header Icons & Stacking', () => {
    it('shows the exact button matrix and primary/secondary variants for assigned person, other staff, manager, and owner with no tonal purple', async () => {
      const getSheetButtonShapes = () =>
        activeComponent!.root.findAllByType(Button).map((b) => ({
          label: String(b.props.children),
          variant: b.props.variant,
          destructive: Boolean(b.props.destructive),
          size: b.props.size,
        }));

      // Assigned person, no cover requested (>= 60m) -> Ask for cover (outlined) + Request swap (filled)
      await renderElement(
        <ShiftDetailSheet
          shift={baseShift}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_staff_1"
          assigneeEmail="alex.staff@example.com"
          canManage={false}
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onRequestSwap={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      expect(getSheetButtonShapes()).toEqual([
        { label: 'Ask for cover', variant: 'outlined', destructive: false, size: 'sheet' },
        { label: 'Request swap', variant: 'filled', destructive: false, size: 'sheet' },
      ]);

      // Assigned person, cover requested, no offer -> Cancel cover request (outlined)
      await renderElement(
        <ShiftDetailSheet
          shift={{ ...baseShift, needsCover: true }}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_staff_1"
          assigneeEmail="alex.staff@example.com"
          canManage={false}
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onRequestSwap={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      expect(getSheetButtonShapes()).toEqual([
        { label: 'Cancel cover request', variant: 'outlined', destructive: false, size: 'sheet' },
      ]);

      // Assigned non-manager with pending offer -> Cancel cover request (outlined)
      await renderElement(
        <ShiftDetailSheet
          shift={{
            ...baseShift,
            needsCover: true,
            pendingCoverOffer: {
              id: 'cov_1',
              offererUserId: 'u_staff_2',
              offererEmail: 'sam.staff@example.com',
              status: 'PENDING',
            },
          }}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_staff_1"
          assigneeEmail="alex.staff@example.com"
          canManage={false}
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      expect(getSheetButtonShapes()).toEqual([
        { label: 'Cancel cover request', variant: 'outlined', destructive: false, size: 'sheet' },
      ]);

      // Other staff, open unassigned shift -> Offer to cover (filled)
      await renderElement(
        <ShiftDetailSheet
          shift={{ ...baseShift, assigneeUserId: null, needsCover: false }}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_staff_2"
          assigneeEmail={null}
          canManage={false}
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      expect(getSheetButtonShapes()).toEqual([
        { label: 'Offer to cover', variant: 'filled', destructive: false, size: 'sheet' },
      ]);

      // Other staff who made the pending offer -> Withdraw offer (outlined)
      await renderElement(
        <ShiftDetailSheet
          shift={{
            ...baseShift,
            needsCover: true,
            pendingCoverOffer: {
              id: 'cov_1',
              offererUserId: 'u_staff_2',
              offererEmail: 'sam.staff@example.com',
              status: 'PENDING',
            },
          }}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_staff_2"
          assigneeEmail="alex.staff@example.com"
          canManage={false}
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      expect(getSheetButtonShapes()).toEqual([
        { label: 'Withdraw offer', variant: 'outlined', destructive: false, size: 'sheet' },
      ]);

      // Someone else's pending offer viewed by non-manager -> no footer buttons, Offer pending badge only
      await renderElement(
        <ShiftDetailSheet
          shift={{
            ...baseShift,
            needsCover: true,
            pendingCoverOffer: {
              id: 'cov_1',
              offererUserId: 'u_staff_2',
              offererEmail: 'sam.staff@example.com',
              status: 'PENDING',
            },
          }}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_staff_3"
          assigneeEmail="alex.staff@example.com"
          canManage={false}
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      expect(getSheetButtonShapes()).toEqual([]);
      expect(textForTestId(activeComponent!.root, 'shift-detail-cover-badge')).toContain('Offer pending');

      // Manager viewing a pending offer (even on their own shift) -> Decline (outlined) and Approve (filled) + Waiting copy
      await renderElement(
        <ShiftDetailSheet
          shift={{
            ...baseShift,
            assigneeUserId: 'u_mgr_1',
            needsCover: true,
            pendingCoverOffer: {
              id: 'cov_1',
              offererUserId: 'u_staff_2',
              offererEmail: 'sam.staff@example.com',
              status: 'PENDING',
            },
          }}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_mgr_1"
          assigneeEmail="maya.manager@example.com"
          canManage
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      expect(getSheetButtonShapes()).toEqual([
        { label: 'Decline', variant: 'outlined', destructive: false, size: 'sheet' },
        { label: 'Approve', variant: 'filled', destructive: false, size: 'sheet' },
      ]);
      expect(textForTestId(activeComponent!.root, 'shift-detail-cover-offer-waiting')).toContain(
        'Waiting for approval: sam.staff@example.com offered to cover',
      );

      // Manager who is ALSO the offerer -> Withdraw offer (outlined) and Approve (filled)
      await renderElement(
        <ShiftDetailSheet
          shift={{
            ...baseShift,
            needsCover: true,
            pendingCoverOffer: {
              id: 'cov_mgr',
              offererUserId: 'u_mgr_1',
              offererEmail: 'maya.manager@example.com',
              status: 'PENDING',
            },
          }}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_mgr_1"
          assigneeEmail="alex.staff@example.com"
          canManage
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      expect(getSheetButtonShapes()).toEqual([
        { label: 'Withdraw offer', variant: 'outlined', destructive: false, size: 'sheet' },
        { label: 'Approve', variant: 'filled', destructive: false, size: 'sheet' },
      ]);

      // Owner viewing a pending offer -> Decline (outlined) and Approve (filled)
      await renderElement(
        <ShiftDetailSheet
          shift={{
            ...baseShift,
            needsCover: true,
            pendingCoverOffer: {
              id: 'cov_1',
              offererUserId: 'u_staff_2',
              offererEmail: 'sam.staff@example.com',
              status: 'PENDING',
            },
          }}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_owner_1"
          assigneeEmail="alex.staff@example.com"
          canManage
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      expect(getSheetButtonShapes()).toEqual([
        { label: 'Decline', variant: 'outlined', destructive: false, size: 'sheet' },
        { label: 'Approve', variant: 'filled', destructive: false, size: 'sheet' },
      ]);
    });

    it('enforces the 59-minute and 61-minute cut-off for Ask for cover', async () => {
      const start59 = new Date(FROZEN_NOW.getTime() + 59 * 60 * 1000).toISOString();
      const end59 = new Date(FROZEN_NOW.getTime() + 299 * 60 * 1000).toISOString();
      await renderElement(
        <ShiftDetailSheet
          shift={{ ...baseShift, startsAt: start59, endsAt: end59 }}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_staff_1"
          assigneeEmail="alex.staff@example.com"
          canManage={false}
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onRequestSwap={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      expect(activeComponent!.root.findAllByProps({ testID: 'shift-detail-ask-cover-button' })).toHaveLength(0);
      const cutOffSwapBtn = activeComponent!.root.findByProps({ testID: 'shift-detail-request-swap-button' });
      expect(cutOffSwapBtn.props.variant).toBe('filled');

      const start61 = new Date(FROZEN_NOW.getTime() + 61 * 60 * 1000).toISOString();
      const end61 = new Date(FROZEN_NOW.getTime() + 301 * 60 * 1000).toISOString();
      await renderElement(
        <ShiftDetailSheet
          shift={{ ...baseShift, startsAt: start61, endsAt: end61 }}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_staff_1"
          assigneeEmail="alex.staff@example.com"
          canManage={false}
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onRequestSwap={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      expect(activeComponent!.root.findByProps({ testID: 'shift-detail-ask-cover-button' })).toBeDefined();
      expect(activeComponent!.root.findByProps({ testID: 'shift-detail-request-swap-button' })).toBeDefined();
    });

    it('hides cover buttons on started shifts and shifts with a pending swap', async () => {
      const startedIso = new Date(FROZEN_NOW.getTime() - 15 * 60 * 1000).toISOString();
      await renderElement(
        <ShiftDetailSheet
          shift={{ ...baseShift, startsAt: startedIso, needsCover: true }}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_staff_1"
          assigneeEmail="alex.staff@example.com"
          canManage
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onRequestSwap={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      expect(activeComponent!.root.findAllByType(SheetActions)).toHaveLength(0);

      const pendingSwap: SwapRequest = {
        id: 'swp_1',
        shiftId: baseShift.id,
        status: 'PENDING',
        requesterUserId: 'u_staff_1',
        targetUserId: 'u_staff_2',
        targetAcceptedAt: null,
        createdAt: '2026-12-09T11:00:00.000Z',
        resolvedAt: null,
        resolvedByUserId: null,
        shift: null,
      };
      await renderElement(
        <ShiftDetailSheet
          shift={baseShift}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_staff_1"
          assigneeEmail="alex.staff@example.com"
          canManage={false}
          pendingSwap={pendingSwap}
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onRequestSwap={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      expect(activeComponent!.root.findAllByType(SheetActions)).toHaveLength(0);
    });

    it('renders 48 dp Edit shift and Delete shift IconButtons in header for managers only and keeps footer max 2 buttons', async () => {
      await renderElement(
        <ShiftDetailSheet
          shift={baseShift}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_owner_1"
          assigneeEmail="alex.staff@example.com"
          canManage
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      const editBtn = findButton(activeComponent!.root, 'shift-detail-edit-button');
      const delBtn = findButton(activeComponent!.root, 'shift-detail-delete-button');
      expect(editBtn.props.accessibilityLabel).toBe('Edit shift');
      expect(delBtn.props.accessibilityLabel).toBe('Delete shift');
      expect(StyleSheet.flatten(editBtn.parent?.props.style)).toMatchObject({ width: 48, height: 48 });
      expect(StyleSheet.flatten(delBtn.parent?.props.style)).toMatchObject({ width: 48, height: 48 });
      // Footer only contains SheetActions (<= 2 buttons), never Edit/Delete
      const sheetActionsList = activeComponent!.root.findAllByType(SheetActions);
      expect(sheetActionsList.length).toBeLessThanOrEqual(1);
      for (const sa of sheetActionsList) {
        expect(sa.findAllByType(Button).length).toBeLessThanOrEqual(2);
      }

      // Non-manager Staff does not get header edit/delete icons
      await renderElement(
        <ShiftDetailSheet
          shift={baseShift}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_staff_1"
          assigneeEmail="alex.staff@example.com"
          canManage={false}
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      expect(activeComponent!.root.findAllByProps({ testID: 'shift-detail-edit-button' })).toHaveLength(0);
      expect(activeComponent!.root.findAllByProps({ testID: 'shift-detail-delete-button' })).toHaveLength(0);

      // Ended shift (endsAt <= now): both header Edit and Delete buttons stay hidden for Owner/Manager
      const endedShift: Shift = {
        ...baseShift,
        startsAt: new Date(FROZEN_NOW.getTime() - 4 * 60 * 60 * 1000).toISOString(),
        endsAt: new Date(FROZEN_NOW.getTime() - 1 * 60 * 1000).toISOString(),
      };
      await renderElement(
        <ShiftDetailSheet
          shift={endedShift}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_owner_1"
          assigneeEmail="alex.staff@example.com"
          canManage
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      expect(activeComponent!.root.findAllByProps({ testID: 'shift-detail-edit-button' })).toHaveLength(0);
      expect(activeComponent!.root.findAllByProps({ testID: 'shift-detail-delete-button' })).toHaveLength(0);

      // In-progress shift (startsAt <= now < endsAt): both header Edit and Delete buttons stay visible for Owner/Manager
      const inProgressShift: Shift = {
        ...baseShift,
        startsAt: new Date(FROZEN_NOW.getTime() - 30 * 60 * 1000).toISOString(),
        endsAt: new Date(FROZEN_NOW.getTime() + 90 * 60 * 1000).toISOString(),
      };
      await renderElement(
        <ShiftDetailSheet
          shift={inProgressShift}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_mgr_1"
          assigneeEmail="alex.staff@example.com"
          canManage
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      expect(activeComponent!.root.findByProps({ testID: 'shift-detail-edit-button' })).toBeDefined();
      expect(activeComponent!.root.findByProps({ testID: 'shift-detail-delete-button' })).toBeDefined();
    });

    it('never renders more than two footer buttons and stacks them with 12 dp gap at font scale 1.3', async () => {
      jest.spyOn(Dimensions, 'get').mockReturnValue({
        width: 360,
        height: 800,
        scale: 1,
        fontScale: 1.3,
      });

      await renderElement(
        <ShiftDetailSheet
          shift={baseShift}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_staff_1"
          assigneeEmail="alex.staff@example.com"
          canManage
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onRequestSwap={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      const actions = activeComponent!.root.findByType(SheetActions);
      const footerButtons = actions.findAllByType(Button);
      expect(footerButtons).toHaveLength(2);
      expect(footerButtons.map((b) => b.props.children)).toEqual(['Request swap', 'Ask for cover']);
      expect(StyleSheet.flatten(actions.findAllByType(View)[0].props.style)).toMatchObject({
        flexDirection: 'column',
        gap: 12,
      });
      for (const button of footerButtons) {
        expect(button.props.size).toBe('sheet');
        expect(button.props.fullWidth).toBe(true);
      }
    });
  });

  describe('3. Cover Error Mapping', () => {
    it.each([
      [409, 'SHIFT_OVERLAP', 'request', 'You already have a shift at that time.'],
      [409, 'COVER_OFFER_PENDING', 'offer', 'Someone else already offered to cover this shift.'],
      [409, 'SHIFT_NOT_OPEN', 'offer', 'This shift is no longer open for cover.'],
      [409, 'SHIFT_HAS_PENDING_SWAP', 'request', 'This shift has a swap request waiting. Decide that first.'],
      [409, 'SHIFT_HAS_PENDING_COVER', 'offer', 'This shift is waiting for cover. Cancel the cover request first.'],
      [409, 'COVER_ALREADY_REQUESTED', 'request', 'Cover was already requested for this shift.'],
      [409, 'ALREADY_RESOLVED', 'approve', 'This offer was already decided.'],
      [400, 'VALIDATION_ERROR', 'request', 'It is too late to change cover for this shift.'],
      [403, 'FORBIDDEN', 'approve', 'You do not have permission to do that.'],
      [404, 'NOT_FOUND', 'offer', 'This shift or offer is no longer available.'],
      [402, 'TEAM_RESTRICTED', 'approve', 'This team subscription is restricted. Only billing actions are available.'],
      [429, 'RATE_LIMITED', 'offer', 'Too many requests. Try again in 30 seconds.'],
    ] as const)(
      'maps HTTP %s %s to the required plain-English message',
      (status, code, action, expectedMessage) => {
        const err = new ApiError({
          status,
          code,
          message: 'Server raw text',
          requestId: 'req_1',
          retryAfter: code === 'RATE_LIMITED' ? 30 : undefined,
        });
        const mapped = mapCoverMutationError(err, action);
        expect('message' in mapped && mapped.message).toBe(expectedMessage);
      },
    );

    it('maps 409 SHIFT_HAS_PENDING_COVER on Request swap to the cover wait message', () => {
      const err = new ApiError({
        status: 409,
        code: 'SHIFT_HAS_PENDING_COVER',
        message: 'Server raw text',
        requestId: 'req_2',
      });
      const mapped = mapSwapMutationError(err, 'create');
      expect('message' in mapped && mapped.message).toBe(
        'This shift is waiting for cover. Cancel the cover request first.',
      );
    });
  });

  describe('4. Swaps Screen Cover Offers Section (Manager, Owner, Staff, Empty)', () => {
    it.each([
      ['MANAGER', 'u_mgr_1', 'maya.manager@example.com', 'u_staff_2', ['Decline', 'Approve']],
      ['MANAGER self-offerer', 'u_mgr_1', 'maya.manager@example.com', 'u_mgr_1', ['Withdraw offer', 'Approve']],
      ['OWNER', 'u_owner_1', 'olivia.owner@example.com', 'u_staff_2', ['Decline', 'Approve']],
      ['STAFF', 'u_staff_2', 'sam.staff@example.com', 'u_staff_2', ['Withdraw offer']],
    ] as const)(
      'shows Cover offers section for %s with role-appropriate buttons and manager waiting line',
      async (caseLabel, userId, email, offererId, expectedLabels) => {
        const role: TeamRole = caseLabel.startsWith('MANAGER')
          ? 'MANAGER'
          : caseLabel === 'OWNER'
            ? 'OWNER'
            : 'STAFF';
        const offer: CoverOffer = {
          ...pendingOfferSample,
          offererUserId: offererId,
        };
        const expectedOffererEmail =
          offererId === 'u_mgr_1' ? 'maya.manager@example.com' : 'sam.staff@example.com';

        useAuthStore.setState({
          status: 'signedIn',
          user: { id: userId, email },
          accessToken: 'test-token',
          activeTeamId: 'team_harbour',
          teamSwitchEpoch: 0,
        });

        jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
          if (endpoint === '/api/v1/me') return buildMe(userId, email, role);
          if (endpoint === '/api/v1/teams/team_harbour/members') return members;
          if (endpoint === '/api/v1/teams/team_harbour/swaps') return [];
          if (endpoint === '/api/v1/teams/team_harbour/cover-offers') return [offer];
          throw new Error(`Unexpected GET ${endpoint}`);
        });

        await renderElement(<SwapsScreen />);
        expect(textForTestId(activeComponent!.root, 'swaps-cover-offers-heading')).toContain('Cover offers');
        const section = activeComponent!.root.findByProps({ testID: 'swaps-cover-offers-section' });
        const buttons = section.findAllByType(Button);
        expect(buttons.map((b) => String(b.props.children))).toEqual(expectedLabels);
        if (role !== 'STAFF') {
          expect(textForTestId(activeComponent!.root, 'cover-offer-waiting-cov_1')).toContain(
            `Waiting for approval: ${expectedOffererEmail} offered to cover`,
          );
        } else {
          expect(
            activeComponent!.root.findAllByProps({ testID: 'cover-offer-waiting-cov_1' }),
          ).toHaveLength(0);
        }
        // Does not break the existing swap empty state
        expect(textForTestId(activeComponent!.root, 'swaps-empty-state')).toContain('No pending swaps');
      },
    );

    it('hides Cover offers section when there are no offers and preserves swaps empty state', async () => {
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_owner_1', 'olivia.owner@example.com', 'OWNER');
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') return members;
        if (endpoint === '/api/v1/teams/team_harbour/swaps') return [];
        if (endpoint === '/api/v1/teams/team_harbour/cover-offers') return [];
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await renderElement(<SwapsScreen />);
      expect(
        activeComponent!.root.findAllByProps({ testID: 'swaps-cover-offers-section' }),
      ).toHaveLength(0);
      expect(textForTestId(activeComponent!.root, 'swaps-empty-state')).toContain('No pending swaps');
    });
  });

  describe('5. Query Invalidation, Offline Safety, and 402 Restricted Handling', () => {
    it('invalidates shifts, coverOffers, swaps, and activity queries after all six cover mutations', async () => {
      const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries');
      const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValue(baseShift as never);
      const deleteSpy = jest.spyOn(apiClient, 'delete').mockResolvedValue(baseShift as never);

      const expectedKeys = [
        shiftQueryKeys.teamAll('team_harbour'),
        coverQueryKeys.teamAll('team_harbour'),
        swapQueryKeys.teamAll('team_harbour'),
        activityQueryKeys.teamAll('team_harbour'),
      ];

      // 1. Ask for cover (POST /cover)
      invalidateSpy.mockClear();
      await renderElement(
        <ShiftDetailSheet
          shift={baseShift}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_staff_1"
          assigneeEmail="alex.staff@example.com"
          canManage={false}
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      await act(async () => {
        findButton(activeComponent!.root, 'shift-detail-ask-cover-button').props.onPress();
      });
      await settle();
      expect(postSpy).toHaveBeenCalledWith('/api/v1/teams/team_harbour/shifts/sh_cover_1/cover', {});
      for (const key of expectedKeys) {
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: key });
      }

      // 2. Cancel cover (DELETE /cover)
      invalidateSpy.mockClear();
      await renderElement(
        <ShiftDetailSheet
          shift={{ ...baseShift, needsCover: true }}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_staff_1"
          assigneeEmail="alex.staff@example.com"
          canManage={false}
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      await act(async () => {
        findButton(activeComponent!.root, 'shift-detail-cancel-cover-button').props.onPress();
      });
      await settle();
      expect(deleteSpy).toHaveBeenCalledWith('/api/v1/teams/team_harbour/shifts/sh_cover_1/cover');
      for (const key of expectedKeys) {
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: key });
      }

      // 3. Offer to cover (POST /cover-offers)
      invalidateSpy.mockClear();
      postSpy.mockResolvedValueOnce(pendingOfferSample as never);
      await renderElement(
        <ShiftDetailSheet
          shift={{ ...baseShift, assigneeUserId: null }}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_staff_2"
          assigneeEmail={null}
          canManage={false}
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      await act(async () => {
        findButton(activeComponent!.root, 'shift-detail-offer-cover-button').props.onPress();
      });
      await settle();
      expect(postSpy).toHaveBeenCalledWith(
        '/api/v1/teams/team_harbour/shifts/sh_cover_1/cover-offers',
        {},
      );
      for (const key of expectedKeys) {
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: key });
      }

      // 4-6. Withdraw, Approve, Decline via cover offer routes
      for (const [role, userId, email, testId, expectedPath] of [
        ['STAFF', 'u_staff_2', 'sam.staff@example.com', 'shift-detail-withdraw-offer-button', '/api/v1/teams/team_harbour/cover-offers/cov_1/withdraw'],
        ['MANAGER', 'u_mgr_1', 'maya.manager@example.com', 'shift-detail-approve-offer-button', '/api/v1/teams/team_harbour/cover-offers/cov_1/approve'],
        ['MANAGER', 'u_mgr_1', 'maya.manager@example.com', 'shift-detail-decline-offer-button', '/api/v1/teams/team_harbour/cover-offers/cov_1/decline'],
      ] as const) {
        invalidateSpy.mockClear();
        postSpy.mockResolvedValueOnce(pendingOfferSample as never);
        await renderElement(
          <ShiftDetailSheet
            shift={{
              ...baseShift,
              needsCover: true,
              pendingCoverOffer: {
                id: 'cov_1',
                offererUserId: 'u_staff_2',
                offererEmail: 'sam.staff@example.com',
                status: 'PENDING',
              },
            }}
            teamId="team_harbour"
            teamTimeZone="America/New_York"
            currentUserId={userId}
            assigneeEmail={email}
            canManage={role !== 'STAFF'}
            now={FROZEN_NOW}
            onClose={jest.fn()}
            onEdit={jest.fn()}
            onDeleted={jest.fn()}
            onNotFound={jest.fn()}
          />,
        );
        await act(async () => {
          findButton(activeComponent!.root, testId).props.onPress();
        });
        await settle();
        expect(postSpy).toHaveBeenCalledWith(expectedPath, {});
        for (const key of expectedKeys) {
          expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: key });
        }
      }
    });

    it('handles offline failures safely without corrupting state and displays 402 TEAM_RESTRICTED copy on both sheet and SwapsScreen', async () => {
      // Offline network error on ShiftDetailSheet Ask for cover
      jest.spyOn(apiClient, 'post').mockRejectedValueOnce(new Error('Network request failed'));
      const onCoverSuccess = jest.fn();
      await renderElement(
        <ShiftDetailSheet
          shift={baseShift}
          teamId="team_harbour"
          teamTimeZone="America/New_York"
          currentUserId="u_staff_1"
          assigneeEmail="alex.staff@example.com"
          canManage={false}
          now={FROZEN_NOW}
          onClose={jest.fn()}
          onEdit={jest.fn()}
          onCoverSuccess={onCoverSuccess}
          onDeleted={jest.fn()}
          onNotFound={jest.fn()}
        />,
      );
      await act(async () => {
        findButton(activeComponent!.root, 'shift-detail-ask-cover-button').props.onPress();
      });
      await settle();
      expect(onCoverSuccess).not.toHaveBeenCalled();
      expect(textForTestId(activeComponent!.root, 'shift-detail-error')).toContain(
        'Could not ask for cover. Try again.',
      );

      // 402 TEAM_RESTRICTED on ShiftDetailSheet
      jest.spyOn(apiClient, 'post').mockRejectedValueOnce(
        new ApiError({
          status: 402,
          code: 'TEAM_RESTRICTED',
          message: 'Billing restricted',
          requestId: 'req_402',
        }),
      );
      await act(async () => {
        findButton(activeComponent!.root, 'shift-detail-ask-cover-button').props.onPress();
      });
      await settle();
      expect(textForTestId(activeComponent!.root, 'shift-detail-error')).toContain(
        'This team subscription is restricted. Only billing actions are available.',
      );

      // 402 TEAM_RESTRICTED on SwapsScreen Cover offers Approve
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_owner_1', 'olivia.owner@example.com', 'OWNER');
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') return members;
        if (endpoint === '/api/v1/teams/team_harbour/swaps') return [];
        if (endpoint === '/api/v1/teams/team_harbour/cover-offers') return [pendingOfferSample];
        throw new Error(`Unexpected GET ${endpoint}`);
      });
      jest.spyOn(apiClient, 'post').mockRejectedValueOnce(
        new ApiError({
          status: 402,
          code: 'TEAM_RESTRICTED',
          message: 'Billing restricted',
          requestId: 'req_402_swaps',
        }),
      );
      await renderElement(<SwapsScreen />);
      await act(async () => {
        findButton(activeComponent!.root, 'cover-approve-cov_1').props.onPress();
      });
      await settle();
      expect(textForTestId(activeComponent!.root, 'swaps-snackbar')).toContain(
        'This team subscription is restricted. Only billing actions are available.',
      );
    });

    it('hides Approve on CoverOfferCard once startsAt <= now (in progress and ended) while keeping Decline and Withdraw offer', async () => {
      const notStarted = new Date('2026-12-09T13:00:00.000Z'); // pendingOfferSample starts at 14:00
      const startedInProgress = new Date('2026-12-09T14:00:00.000Z');
      const ended = new Date('2026-12-09T23:00:00.000Z');
      const labels = () =>
        activeComponent!.root.findAllByType(Button).map((b) => String(b.props.children));

      // Before start: Manager sees Decline + Approve; Manager-as-offerer sees Withdraw offer + Approve
      await renderElement(
        <CoverOfferCard
          offer={pendingOfferSample}
          teamTimeZone="America/New_York"
          currentUserId="u_mgr_1"
          resolveMemberEmail={(id) => `${id}@example.com`}
          canManage
          now={notStarted}
        />,
      );
      expect(labels()).toEqual(['Decline', 'Approve']);

      await renderElement(
        <CoverOfferCard
          offer={{ ...pendingOfferSample, offererUserId: 'u_mgr_1' }}
          teamTimeZone="America/New_York"
          currentUserId="u_mgr_1"
          resolveMemberEmail={(id) => `${id}@example.com`}
          canManage
          now={notStarted}
        />,
      );
      expect(labels()).toEqual(['Withdraw offer', 'Approve']);

      // Once startsAt <= now (both started in progress and ended): Approve hidden, Decline and Withdraw offer stay full width
      for (const clockTime of [startedInProgress, ended]) {
        await renderElement(
          <CoverOfferCard
            offer={pendingOfferSample}
            teamTimeZone="America/New_York"
            currentUserId="u_mgr_1"
            resolveMemberEmail={(id) => `${id}@example.com`}
            canManage
            now={clockTime}
          />,
        );
        expect(labels()).toEqual(['Decline']);
        expect(activeComponent!.root.findByType(Button).props.fullWidth).toBe(true);

        await renderElement(
          <CoverOfferCard
            offer={{ ...pendingOfferSample, offererUserId: 'u_mgr_1' }}
            teamTimeZone="America/New_York"
            currentUserId="u_mgr_1"
            resolveMemberEmail={(id) => `${id}@example.com`}
            canManage
            now={clockTime}
          />,
        );
        expect(labels()).toEqual(['Withdraw offer']);
        expect(activeComponent!.root.findByType(Button).props.fullWidth).toBe(true);

        await renderElement(
          <CoverOfferCard
            offer={pendingOfferSample}
            teamTimeZone="America/New_York"
            currentUserId="u_staff_2"
            resolveMemberEmail={(id) => `${id}@example.com`}
            canManage={false}
            now={clockTime}
          />,
        );
        expect(labels()).toEqual(['Withdraw offer']);
      }
    });
  });
});
