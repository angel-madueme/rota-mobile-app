/**
 * ROTA — Phase 17b: Member Role Change, Member Removal, Team-Full Copy & Removed-Member Flow Tests
 * Covers:
 * - Role permission gating for tapping roster rows (Owner-only non-Owner rows; no Owner/Manager/Staff tap or chevrons)
 * - ManageMemberSheet: pre-selected role, Manager/Staff only (no Owner), disabled Save until changed, loading + double-tap lock, PATCH + roster refresh + snackbar
 * - Remove member confirmation dialog: Keep member stays in sheet with no API call; Remove loading + double-tap lock, DELETE + roster & invites refresh + snackbar
 * - Error mapping: 401 quiet, 404/403 close dialog+sheet+refresh+snackbar, 429 with/without Retry-After keeps open, network/timeout/503/500/400 keep open
 * - Removed-member 404 flow on roster/invites & Team tab focus refetch: refetches /me, other team vs zero teams (/create-team + Snackbar), non-removed race guard
 * - Updated 409 team-full error copy (with and without pending invites)
 * - Long email wrapping, accessibility labels, touch targets (>= 48dp), and fontScale >= 1.3 rendering
 */

import React from 'react';
import { Modal, PixelRatio, StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { ThemeProvider } from '../src/theme';
import { Icon } from '../src/components/core/Icon';
import { useAuthStore } from '../src/lib/authStore';
import { queryClient } from '../src/lib/queryClient';
import { apiClient, ApiError } from '../src/lib/apiClient';
import {
  resetRemovedNoticeStore,
  showRemovedFromTeamNotice,
  useRemovedNoticeStore,
} from '../src/lib/removedNoticeStore';
import { clearToast, useToastStore } from '../src/lib/toastStore';
import { mapInviteError } from '../src/lib/inviteErrors';
import { mapMemberManageError } from '../src/lib/memberErrors';
import {
  teamQueryKeys,
  type MeData,
  type PendingInvite,
  type TeamMember,
  type TeamMembership,
  type TeamRole,
} from '../src/lib/teams';
import TeamScreen from '../src/app/home/team';
import CreateTeamScreen from '../src/app/create-team';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
};

const registeredFocusEffects: (() => void)[] = [];

jest.mock('expo-router', () => {
  const mockReact = jest.requireActual<typeof import('react')>('react');
  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => ({}),
    usePathname: () => '/home/team',
    useFocusEffect: (cb: () => void) => {
      mockReact.useEffect(() => {
        registeredFocusEffects.push(cb);
        cb();
        return () => {
          const idx = registeredFocusEffects.indexOf(cb);
          if (idx >= 0) {
            registeredFocusEffects.splice(idx, 1);
          }
        };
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
  userId = 'u_user',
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

describe('Phase 17b: Member role change, removal, and removed-member experience', () => {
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
      id: 'm_owner',
      userId: 'u_owner_1',
      role: 'OWNER',
      createdAt: '2026-11-24T14:00:00.000Z',
      user: { id: 'u_owner_1', email: 'olivia.owner@example.com' },
    },
    {
      id: 'm_mgr',
      userId: 'u_mgr_1',
      role: 'MANAGER',
      createdAt: '2026-11-24T14:30:00.000Z',
      user: { id: 'u_mgr_1', email: 'maya.manager@example.com' },
    },
    {
      id: 'm_staff',
      userId: 'u_staff_1',
      role: 'STAFF',
      createdAt: '2026-11-24T15:00:00.000Z',
      user: { id: 'u_staff_1', email: 'alex.staff@example.com' },
    },
  ];

  const sampleInvites: PendingInvite[] = [
    {
      id: 'inv_1',
      teamId: 'team_harbour',
      email: 'pending.one@example.com',
      role: 'STAFF',
      expiresAt: '2026-12-10T12:00:00.000Z',
      createdAt: '2026-12-01T12:00:00.000Z',
    },
  ];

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
      user: {
        id: userId,
        email,
      },
      accessToken: 'test-access-token',
      activeTeamId,
    });
  }

  function renderScreen(node: React.ReactElement) {
    return renderer.create(<ThemeProvider>{node}</ThemeProvider>);
  }

  beforeEach(() => {
    jest.clearAllMocks();
    registeredFocusEffects.length = 0;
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

  describe('Permission gating & roster row affordances', () => {
    it('lets Owner tap only non-Owner rows (with chevron + accessibility label), while Owner self row has no tap/chevron', async () => {
      setSignedIn('u_owner_1', 'olivia.owner@example.com', 'team_harbour');

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_owner_1', 'olivia.owner@example.com', [
            buildMembership('team_harbour', 'Harbour Cafe', 'OWNER', 'u_owner_1'),
          ]);
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') return sampleMembers;
        if (endpoint === '/api/v1/teams/team_harbour/invites') return sampleInvites;
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderScreen(<TeamScreen />);
      });
      await settle();

      const ownerRow = findHostNode(activeComponent!.root, 'member-row-u_owner_1');
      expect(ownerRow.props.accessibilityRole).toBeUndefined();
      expect(ownerRow.props.onPress).toBeUndefined();
      expect(ownerRow.findAllByType(Icon).filter((i) => i.props.name === 'chevron-right').length).toBe(0);

      const managerRow = findHostNode(activeComponent!.root, 'member-row-u_mgr_1');
      expect(managerRow.props.accessibilityRole).toBe('button');
      expect(managerRow.props.accessibilityLabel).toBe('Manage member maya.manager@example.com');
      const managerRowStyle = StyleSheet.flatten(
        typeof managerRow.props.style === 'function'
          ? managerRow.props.style({ pressed: false })
          : managerRow.props.style,
      );
      expect(managerRowStyle.minHeight).toBeGreaterThanOrEqual(48);
      expect(managerRow.findAllByType(Icon).filter((i) => i.props.name === 'chevron-right').length).toBe(1);
      expect(findTestNode(activeComponent!.root, 'member-role-badge-u_mgr_1')).toBeDefined();

      const staffRow = findHostNode(activeComponent!.root, 'member-row-u_staff_1');
      expect(staffRow.props.accessibilityRole).toBe('button');
      expect(staffRow.props.accessibilityLabel).toBe('Manage member alex.staff@example.com');
      expect(staffRow.findAllByType(Icon).filter((i) => i.props.name === 'chevron-right').length).toBe(1);
      expect(findTestNode(activeComponent!.root, 'member-role-badge-u_staff_1')).toBeDefined();
    });

    it.each<['MANAGER' | 'STAFF', string, string]>([
      ['MANAGER', 'u_mgr_1', 'maya.manager@example.com'],
      ['STAFF', 'u_staff_1', 'alex.staff@example.com'],
    ])(
      '%s viewer sees no tappable member rows and no chevrons',
      async (role, viewerId, viewerEmail) => {
        setSignedIn(viewerId, viewerEmail, 'team_harbour');

        jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
          if (endpoint === '/api/v1/me') {
            return buildMe(viewerId, viewerEmail, [
              buildMembership('team_harbour', 'Harbour Cafe', role, viewerId),
            ]);
          }
          if (endpoint === '/api/v1/teams/team_harbour/members') return sampleMembers;
          throw new Error(`Unexpected GET ${endpoint}`);
        });

        await act(async () => {
          activeComponent = renderScreen(<TeamScreen />);
        });
        await settle();

        for (const m of sampleMembers) {
          const row = findHostNode(activeComponent!.root, `member-row-${m.userId}`);
          expect(row.props.accessibilityRole).toBeUndefined();
          expect(row.props.onPress).toBeUndefined();
          expect(row.findAllByType(Icon).filter((i) => i.props.name === 'chevron-right').length).toBe(0);
        }
        expect(isModalOpen(activeComponent!.root, 'manage-member-sheet')).toBe(false);
      },
    );
  });

  describe('ManageMemberSheet & Role change flow', () => {
    it('opens sheet pre-filled, lists only Manager/Staff, disables Save until changed, locks double-tap on PATCH, refreshes roster & shows snackbar', async () => {
      setSignedIn('u_owner_1', 'olivia.owner@example.com', 'team_harbour');

      let currentMembers = [...sampleMembers];
      let membersGetCount = 0;

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_owner_1', 'olivia.owner@example.com', [
            buildMembership('team_harbour', 'Harbour Cafe', 'OWNER', 'u_owner_1'),
          ]);
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          membersGetCount += 1;
          return currentMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/invites') return [];
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      let resolvePatch!: (value: unknown) => void;
      const patchSpy = jest.spyOn(apiClient, 'patch').mockImplementation(
        () =>
          new Promise((resolve) => {
            resolvePatch = resolve;
          }),
      );

      await act(async () => {
        activeComponent = renderScreen(<TeamScreen />);
      });
      await settle();
      const initialMembersCalls = membersGetCount;

      const staffRow = findTestNode(activeComponent!.root, 'member-row-u_staff_1');
      await act(async () => {
        staffRow.props.onPress();
      });

      findTestNode(activeComponent!.root, 'manage-member-sheet');
      expect(collectText(activeComponent!.toJSON())).toContain('Manage member');
      expect(findTestNode(activeComponent!.root, 'manage-member-email').props.children).toBe(
        'alex.staff@example.com',
      );

      // SegmentedButton only has Manager and Staff (never Owner)
      const segmented = findTestNode(activeComponent!.root, 'manage-member-role-segmented');
      expect(segmented.props.options.map((o: { label: string }) => o.label)).toEqual([
        'Manager',
        'Staff',
      ]);
      expect(segmented.props.value).toBe('STAFF');

      // Save changes disabled until a different role is selected
      let saveBtn = findTestNode(activeComponent!.root, 'manage-member-save-button');
      expect(saveBtn.props.disabled).toBe(true);

      // Destructive Remove from team button rendered in body with >=48dp touch height
      const removeBtn = findTestNode(activeComponent!.root, 'manage-member-remove-button');
      expect(removeBtn.props.destructive).toBe(true);
      expect(removeBtn.props.variant).toBe('outlined');
      expect(removeBtn.props.size).toBe('sheet');
      expect(removeBtn.props.leadingIcon).toBe('delete');

      // Change role to Manager -> Save changes becomes enabled
      await act(async () => {
        findTestNode(activeComponent!.root, 'manage-member-role-manager').props.onPress();
      });
      saveBtn = findTestNode(activeComponent!.root, 'manage-member-save-button');
      expect(saveBtn.props.disabled).toBe(false);
      expect(saveBtn.props.size).toBe('sheet');

      // Changing back to Staff disables Save changes again
      await act(async () => {
        findTestNode(activeComponent!.root, 'manage-member-role-staff').props.onPress();
      });
      expect(findTestNode(activeComponent!.root, 'manage-member-save-button').props.disabled).toBe(true);

      // Select Manager and rapid double-tap Save changes
      await act(async () => {
        findTestNode(activeComponent!.root, 'manage-member-role-manager').props.onPress();
      });
      await act(async () => {
        const btn = findTestNode(activeComponent!.root, 'manage-member-save-button');
        btn.props.onPress();
        btn.props.onPress();
      });

      expect(patchSpy).toHaveBeenCalledTimes(1);
      expect(patchSpy).toHaveBeenCalledWith(
        '/api/v1/teams/team_harbour/members/u_staff_1',
        { role: 'MANAGER' },
      );
      expect(findTestNode(activeComponent!.root, 'manage-member-save-button').props.loading).toBe(
        true,
      );

      // Server updates role and returns 200
      currentMembers = currentMembers.map((m) =>
        m.userId === 'u_staff_1' ? { ...m, role: 'MANAGER' } : m,
      );
      await act(async () => {
        resolvePatch({
          membership: {
            id: 'm_staff',
            teamId: 'team_harbour',
            userId: 'u_staff_1',
            role: 'MANAGER',
            createdAt: '2026-11-24T15:00:00.000Z',
          },
        });
      });
      await settle();

      // Sheet closed, roster refreshed, snackbar shown
      expect(isModalOpen(activeComponent!.root, 'manage-member-sheet')).toBe(false);
      expect(membersGetCount).toBeGreaterThan(initialMembersCalls);
      expect(findTestNode(activeComponent!.root, 'member-role-badge-u_staff_1').props.status).toBe(
        'manager',
      );
      expect(findTestNode(activeComponent!.root, 'team-snackbar').props.message).toBe(
        'Role updated.',
      );

      // Demote Manager -> Staff works the other way and pre-selects Manager
      patchSpy.mockClear();
      let resolveDemote!: (value: unknown) => void;
      patchSpy.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveDemote = resolve;
          }),
      );
      await act(async () => {
        findHostNode(activeComponent!.root, 'member-row-u_mgr_1').props.onPress();
      });
      expect(findTestNode(activeComponent!.root, 'manage-member-role-segmented').props.value).toBe(
        'MANAGER',
      );
      expect(findTestNode(activeComponent!.root, 'manage-member-save-button').props.disabled).toBe(
        true,
      );
      await act(async () => {
        findTestNode(activeComponent!.root, 'manage-member-role-staff').props.onPress();
      });
      await act(async () => {
        findTestNode(activeComponent!.root, 'manage-member-save-button').props.onPress();
      });
      expect(patchSpy).toHaveBeenCalledWith(
        '/api/v1/teams/team_harbour/members/u_mgr_1',
        { role: 'STAFF' },
      );
      currentMembers = currentMembers.map((m) =>
        m.userId === 'u_mgr_1' ? { ...m, role: 'STAFF' } : m,
      );
      await act(async () => {
        resolveDemote({
          membership: {
            id: 'm_mgr',
            teamId: 'team_harbour',
            userId: 'u_mgr_1',
            role: 'STAFF',
            createdAt: '2026-11-24T14:30:00.000Z',
          },
        });
      });
      await settle();
      expect(findTestNode(activeComponent!.root, 'member-role-badge-u_mgr_1').props.status).toBe(
        'staff',
      );
    });
  });

  describe('Remove confirmation Dialog & DELETE flow', () => {
    it('Keep member closes dialog only without DELETE and keeps sheet open; Remove locks double-tap, deletes member, refreshes roster+invites & shows snackbar', async () => {
      setSignedIn('u_owner_1', 'olivia.owner@example.com', 'team_harbour');

      let currentMembers = [...sampleMembers];
      let membersGetCount = 0;
      let invitesGetCount = 0;

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_owner_1', 'olivia.owner@example.com', [
            buildMembership('team_harbour', 'Harbour Cafe', 'OWNER', 'u_owner_1'),
          ]);
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          membersGetCount += 1;
          return currentMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/invites') {
          invitesGetCount += 1;
          return sampleInvites;
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      let resolveDelete!: (value: unknown) => void;
      const deleteSpy = jest.spyOn(apiClient, 'delete').mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveDelete = resolve;
          }),
      );

      await act(async () => {
        activeComponent = renderScreen(<TeamScreen />);
      });
      await settle();
      const baseMembersCalls = membersGetCount;
      const baseInvitesCalls = invitesGetCount;

      // Open sheet for Maya Manager
      await act(async () => {
        findTestNode(activeComponent!.root, 'member-row-u_mgr_1').props.onPress();
      });
      await act(async () => {
        findTestNode(activeComponent!.root, 'manage-member-remove-button').props.onPress();
      });

      const dialog = findTestNode(activeComponent!.root, 'remove-member-dialog');
      expect(dialog.props.title).toBe('Remove maya.manager@example.com?');
      expect(dialog.props.confirmLabel).toBe('Remove');
      expect(dialog.props.dismissLabel).toBe('Keep member');
      expect(dialog.props.destructive).toBe(true);
      expect(collectText(activeComponent!.toJSON())).toContain(
        'This member will lose access to Harbour Cafe. They can be invited again.',
      );

      // Press Keep member -> closes dialog ONLY, sheet stays open, no DELETE called
      await act(async () => {
        findTestNode(activeComponent!.root, 'remove-member-dialog-dismiss').props.onPress();
      });
      expect(deleteSpy).not.toHaveBeenCalled();
      expect(isModalOpen(activeComponent!.root, 'remove-member-dialog')).toBe(false);
      expect(isModalOpen(activeComponent!.root, 'manage-member-sheet')).toBe(true);

      // Open remove dialog again and rapid double-tap Remove
      await act(async () => {
        findTestNode(activeComponent!.root, 'manage-member-remove-button').props.onPress();
      });
      await act(async () => {
        const confirmBtn = findTestNode(activeComponent!.root, 'remove-member-dialog-confirm');
        confirmBtn.props.onPress();
        confirmBtn.props.onPress();
      });

      expect(deleteSpy).toHaveBeenCalledTimes(1);
      expect(deleteSpy).toHaveBeenCalledWith(
        '/api/v1/teams/team_harbour/members/u_mgr_1',
      );
      expect(findTestNode(activeComponent!.root, 'remove-member-dialog').props.confirmLoading).toBe(
        true,
      );

      currentMembers = currentMembers.filter((m) => m.userId !== 'u_mgr_1');
      await act(async () => {
        resolveDelete({
          id: 'm_mgr',
          userId: 'u_mgr_1',
          removed: true,
        });
      });
      await settle();

      // Dialog AND sheet closed, both roster & invites refreshed, member gone, snackbar shown
      expect(isModalOpen(activeComponent!.root, 'remove-member-dialog')).toBe(false);
      expect(isModalOpen(activeComponent!.root, 'manage-member-sheet')).toBe(false);
      expect(membersGetCount).toBeGreaterThan(baseMembersCalls);
      expect(invitesGetCount).toBeGreaterThan(baseInvitesCalls);
      expect(activeComponent!.root.findAllByProps({ testID: 'member-row-u_mgr_1' }).length).toBe(0);
      expect(findTestNode(activeComponent!.root, 'team-snackbar').props.message).toBe(
        'maya.manager@example.com removed.',
      );
    });
  });

  describe('Error handling on save and remove (Section D)', () => {
    it('maps every error code and retry-after branch accurately in mapMemberManageError', () => {
      expect(
        mapMemberManageError(
          new ApiError({ code: 'UNAUTHENTICATED', message: 'Expired', status: 401 }),
          'save',
        ),
      ).toEqual({ action: 'quiet' });

      expect(
        mapMemberManageError(
          new ApiError({ code: 'NOT_FOUND', message: 'Missing', status: 404 }),
          'remove',
        ),
      ).toEqual({
        action: 'close_refresh_snackbar',
        message: 'That member is no longer on the team.',
      });

      expect(
        mapMemberManageError(
          new ApiError({ code: 'FORBIDDEN', message: 'Denied', status: 403 }),
          'save',
        ),
      ).toEqual({
        action: 'close_refresh_snackbar',
        message: "You can't change this member.",
      });

      expect(
        mapMemberManageError(
          new ApiError({
            code: 'RATE_LIMITED',
            message: 'Slow down',
            status: 429,
            retryAfter: 90,
          }),
          'save',
        ),
      ).toEqual({
        action: 'show',
        message: 'Too many attempts. Try again in 2 minutes.',
      });

      expect(
        mapMemberManageError(
          new ApiError({
            code: 'RATE_LIMITED',
            message: 'Slow down',
            status: 429,
            retryAfter: 0,
          }),
          'remove',
        ),
      ).toEqual({
        action: 'show',
        message: 'Too many attempts. Try again in a moment.',
      });

      expect(
        mapMemberManageError(
          new ApiError({ code: 'RATE_LIMITED', message: 'Slow down', status: 429 }),
          'save',
        ),
      ).toEqual({
        action: 'show',
        message: 'Too many attempts. Try again in a moment.',
      });

      const timeoutErr = new Error('Aborted');
      timeoutErr.name = 'AbortError';
      expect(mapMemberManageError(timeoutErr, 'save')).toEqual({
        action: 'show',
        message: 'Could not update the role. Try again.',
      });
      expect(mapMemberManageError(new Error('Network error'), 'remove')).toEqual({
        action: 'show',
        message: 'Could not remove the member. Try again.',
      });
      expect(
        mapMemberManageError(
          new ApiError({ code: 'INTERNAL', message: 'Down', status: 503 }),
          'save',
        ),
      ).toEqual({
        action: 'show',
        message: 'Could not update the role. Try again.',
      });
      expect(
        mapMemberManageError(
          new ApiError({ code: 'VALIDATION_ERROR', message: 'Bad', status: 400 }),
          'remove',
        ),
      ).toEqual({
        action: 'show',
        message: 'Could not remove the member. Try again.',
      });
    });

    it('UI handles 401 quiet, 404/403 close+refresh+snackbar, 429 Retry-After, and 500/network errors keeping sheet/dialog open', async () => {
      setSignedIn('u_owner_1', 'olivia.owner@example.com', 'team_harbour');

      let membersGetCount = 0;
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_owner_1', 'olivia.owner@example.com', [
            buildMembership('team_harbour', 'Harbour Cafe', 'OWNER', 'u_owner_1'),
          ]);
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          membersGetCount += 1;
          return sampleMembers;
        }
        if (endpoint === '/api/v1/teams/team_harbour/invites') return [];
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      const patchSpy = jest.spyOn(apiClient, 'patch');
      const deleteSpy = jest.spyOn(apiClient, 'delete');

      await act(async () => {
        activeComponent = renderScreen(<TeamScreen />);
      });
      await settle();

      // Open ManageMemberSheet for Staff
      await act(async () => {
        findTestNode(activeComponent!.root, 'member-row-u_staff_1').props.onPress();
      });
      await act(async () => {
        findTestNode(activeComponent!.root, 'manage-member-role-manager').props.onPress();
      });

      // 1) 401 UNAUTHENTICATED on save -> stays quiet
      patchSpy.mockRejectedValueOnce(
        new ApiError({ code: 'UNAUTHENTICATED', message: 'Unauthorized', status: 401 }),
      );
      await act(async () => {
        findTestNode(activeComponent!.root, 'manage-member-save-button').props.onPress();
      });
      await settle();
      expect(activeComponent!.root.findAllByProps({ testID: 'manage-member-error' })).toHaveLength(0);
      expect(activeComponent!.root.findAllByProps({ testID: 'team-snackbar' })).toHaveLength(0);

      // 2) 429 with Retry-After on save -> sheet stays open with Retry-After message
      patchSpy.mockRejectedValueOnce(
        new ApiError({
          code: 'RATE_LIMITED',
          message: 'Too many requests',
          status: 429,
          retryAfter: 45,
        }),
      );
      await act(async () => {
        findTestNode(activeComponent!.root, 'manage-member-save-button').props.onPress();
      });
      await settle();
      expect(findTestNode(activeComponent!.root, 'manage-member-sheet')).toBeDefined();
      expect(findTestNode(activeComponent!.root, 'manage-member-error').props.title).toBe(
        'Too many attempts. Try again in 45 seconds.',
      );

      // 3) 500 on save -> sheet stays open with generic save error
      patchSpy.mockRejectedValueOnce(
        new ApiError({ code: 'INTERNAL', message: 'Server error', status: 500 }),
      );
      await act(async () => {
        findTestNode(activeComponent!.root, 'manage-member-save-button').props.onPress();
      });
      await settle();
      expect(findTestNode(activeComponent!.root, 'manage-member-sheet')).toBeDefined();
      expect(findTestNode(activeComponent!.root, 'manage-member-error').props.title).toBe(
        'Could not update the role. Try again.',
      );

      // 4) 404 on save -> closes sheet, refreshes roster, shows snackbar
      const callsBefore404 = membersGetCount;
      patchSpy.mockRejectedValueOnce(
        new ApiError({ code: 'NOT_FOUND', message: 'Missing', status: 404 }),
      );
      await act(async () => {
        findTestNode(activeComponent!.root, 'manage-member-save-button').props.onPress();
      });
      await settle();
      expect(isModalOpen(activeComponent!.root, 'manage-member-sheet')).toBe(false);
      expect(membersGetCount).toBeGreaterThan(callsBefore404);
      expect(findTestNode(activeComponent!.root, 'team-snackbar').props.message).toBe(
        'That member is no longer on the team.',
      );

      // Open remove dialog and test remove errors
      await act(async () => {
        findTestNode(activeComponent!.root, 'member-row-u_mgr_1').props.onPress();
      });
      await act(async () => {
        findTestNode(activeComponent!.root, 'manage-member-remove-button').props.onPress();
      });

      // 5) 429 without Retry-After on remove -> keeps dialog and sheet open
      deleteSpy.mockRejectedValueOnce(
        new ApiError({ code: 'RATE_LIMITED', message: 'Too many requests', status: 429 }),
      );
      await act(async () => {
        findTestNode(activeComponent!.root, 'remove-member-dialog-confirm').props.onPress();
      });
      await settle();
      expect(findTestNode(activeComponent!.root, 'remove-member-dialog')).toBeDefined();
      expect(findTestNode(activeComponent!.root, 'manage-member-sheet')).toBeDefined();
      expect(findTestNode(activeComponent!.root, 'remove-member-error').props.title).toBe(
        'Too many attempts. Try again in a moment.',
      );

      // 6) Network failure on remove -> keeps dialog and sheet open
      deleteSpy.mockRejectedValueOnce(new Error('Network request failed'));
      await act(async () => {
        findTestNode(activeComponent!.root, 'remove-member-dialog-confirm').props.onPress();
      });
      await settle();
      expect(findTestNode(activeComponent!.root, 'remove-member-dialog')).toBeDefined();
      expect(findTestNode(activeComponent!.root, 'manage-member-sheet')).toBeDefined();
      expect(findTestNode(activeComponent!.root, 'remove-member-error').props.title).toBe(
        'Could not remove the member. Try again.',
      );

      // 7) 403 on remove -> closes dialog and sheet, refreshes roster, shows snackbar
      const callsBefore403 = membersGetCount;
      deleteSpy.mockRejectedValueOnce(
        new ApiError({ code: 'FORBIDDEN', message: 'Forbidden', status: 403 }),
      );
      await act(async () => {
        findTestNode(activeComponent!.root, 'remove-member-dialog-confirm').props.onPress();
      });
      await settle();
      expect(isModalOpen(activeComponent!.root, 'remove-member-dialog')).toBe(false);
      expect(isModalOpen(activeComponent!.root, 'manage-member-sheet')).toBe(false);
      expect(membersGetCount).toBeGreaterThan(callsBefore403);
      expect(findTestNode(activeComponent!.root, 'team-snackbar').props.message).toBe(
        "You can't change this member.",
      );

      // 8) 404 on remove -> closes dialog and sheet, refreshes roster, shows snackbar
      await act(async () => {
        findHostNode(activeComponent!.root, 'member-row-u_staff_1').props.onPress();
      });
      await act(async () => {
        findTestNode(activeComponent!.root, 'manage-member-remove-button').props.onPress();
      });
      const callsBeforeRemove404 = membersGetCount;
      deleteSpy.mockRejectedValueOnce(
        new ApiError({ code: 'NOT_FOUND', message: 'Not found', status: 404 }),
      );
      await act(async () => {
        findTestNode(activeComponent!.root, 'remove-member-dialog-confirm').props.onPress();
      });
      await settle();
      expect(isModalOpen(activeComponent!.root, 'remove-member-dialog')).toBe(false);
      expect(isModalOpen(activeComponent!.root, 'manage-member-sheet')).toBe(false);
      expect(membersGetCount).toBeGreaterThan(callsBeforeRemove404);
      expect(findTestNode(activeComponent!.root, 'team-snackbar').props.message).toBe(
        'That member is no longer on the team.',
      );

      // 9) 403 on save -> closes sheet, refreshes roster, shows snackbar
      await act(async () => {
        findHostNode(activeComponent!.root, 'member-row-u_staff_1').props.onPress();
      });
      await act(async () => {
        findTestNode(activeComponent!.root, 'manage-member-role-manager').props.onPress();
      });
      const callsBeforeSave403 = membersGetCount;
      patchSpy.mockRejectedValueOnce(
        new ApiError({ code: 'FORBIDDEN', message: 'Forbidden', status: 403 }),
      );
      await act(async () => {
        findTestNode(activeComponent!.root, 'manage-member-save-button').props.onPress();
      });
      await settle();
      expect(isModalOpen(activeComponent!.root, 'manage-member-sheet')).toBe(false);
      expect(membersGetCount).toBeGreaterThan(callsBeforeSave403);
      expect(findTestNode(activeComponent!.root, 'team-snackbar').props.message).toBe(
        "You can't change this member.",
      );
    });
  });

  describe('Removed person experience & focus refetch (Section E & Decision 0045)', () => {
    it('focus refetch reloads roster when returning to Team tab, and if 404 + user still has another team, switches to it with persistent Dialog until Continue', async () => {
      setSignedIn('u_staff_1', 'alex.staff@example.com', 'team_harbour');

      let removedFromHarbour = false;
      let harbourMembersFetches = 0;

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe(
            'u_staff_1',
            'alex.staff@example.com',
            removedFromHarbour
              ? [buildMembership('team_bakery', 'Corner Bakery', 'MANAGER', 'u_staff_1')]
              : [
                  buildMembership('team_harbour', 'Harbour Cafe', 'STAFF', 'u_staff_1'),
                  buildMembership('team_bakery', 'Corner Bakery', 'MANAGER', 'u_staff_1'),
                ],
          );
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          harbourMembersFetches += 1;
          if (removedFromHarbour) {
            throw new ApiError({ code: 'NOT_FOUND', message: 'Team not found', status: 404 });
          }
          return sampleMembers;
        }
        if (endpoint === '/api/v1/teams/team_bakery/members') {
          return [
            {
              id: 'm_bakery_mgr',
              userId: 'u_staff_1',
              role: 'MANAGER',
              createdAt: '2026-11-24T15:00:00.000Z',
              user: { id: 'u_staff_1', email: 'alex.staff@example.com' },
            },
          ];
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderScreen(<TeamScreen />);
      });
      await settle();

      expect(harbourMembersFetches).toBe(1);
      expect(registeredFocusEffects.length).toBeGreaterThan(0);

      // User is removed while on another tab, then focuses Team tab again
      removedFromHarbour = true;
      await act(async () => {
        registeredFocusEffects[registeredFocusEffects.length - 1]();
      });
      await settle(6);

      expect(harbourMembersFetches).toBe(2);
      // Switched active team to Corner Bakery, cleared old Harbour queries, routed /home/team, opened dialog (no toast)
      expect(useAuthStore.getState().activeTeamId).toBe('team_bakery');
      expect(queryClient.getQueryData(teamQueryKeys.members('team_harbour'))).toBeUndefined();
      expect(queryClient.getQueryData(teamQueryKeys.invites('team_harbour'))).toBeUndefined();
      expect(mockRouter.replace).toHaveBeenCalledWith('/home/team');
      expect(useToastStore.getState().message).toBeNull();
      expect(activeComponent!.root.findAllByProps({ testID: 'team-snackbar' })).toHaveLength(0);

      expect(useRemovedNoticeStore.getState().notice).toEqual({
        removedTeamName: 'Harbour Cafe',
        nextTeamName: 'Corner Bakery',
      });
      expect(isModalOpen(activeComponent!.root, 'removed-from-team-dialog')).toBe(true);
      const dialog = findTestNode(activeComponent!.root, 'removed-from-team-dialog');
      expect(dialog.props.title).toBe('You are no longer a member of Harbour Cafe');
      expect(collectText(dialog)).toContain('You are now in Corner Bakery.');
      expect(collectText(dialog)).toContain('Continue');
      expect(
        activeComponent!.root.findAllByProps({ testID: 'removed-from-team-dialog-dismiss' }),
      ).toHaveLength(0);

      // Outside backdrop tap and hardware back press do not dismiss it.
      const backdrop = findTestNode(
        activeComponent!.root,
        'removed-from-team-dialog-backdrop',
      );
      expect(backdrop.props.onPress).toBeUndefined();
      const modal = activeComponent!.root.findByType(Modal);
      await act(async () => {
        modal.props.onRequestClose?.();
      });
      expect(isModalOpen(activeComponent!.root, 'removed-from-team-dialog')).toBe(true);

      // Stays open across > 10 seconds of timers (no timeout) AND across TeamScreenContent remount.
      jest.useFakeTimers();
      try {
        await act(async () => {
          jest.advanceTimersByTime(10_500);
        });
      } finally {
        jest.useRealTimers();
      }
      expect(isModalOpen(activeComponent!.root, 'removed-from-team-dialog')).toBe(true);

      await act(async () => {
        useAuthStore.getState().setActiveTeamId('team_other_remount');
      });
      expect(isModalOpen(activeComponent!.root, 'removed-from-team-dialog')).toBe(true);

      // Tapping Continue clears the notice permanently and it does not return.
      await act(async () => {
        findTestNode(activeComponent!.root, 'removed-from-team-dialog-confirm').props.onPress();
      });
      await settle(2);

      expect(useRemovedNoticeStore.getState().notice).toBeNull();
      expect(isModalOpen(activeComponent!.root, 'removed-from-team-dialog')).toBe(false);
    });

    it('when 404 + /me returns zero memberships, clears team state, closes sheets, routes to /create-team, and shows dialog on CreateTeamScreen with no create-team-snackbar', async () => {
      setSignedIn('u_owner_1', 'olivia.owner@example.com', 'team_harbour');

      let membershipRemoved = false;

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe(
            'u_owner_1',
            'olivia.owner@example.com',
            membershipRemoved
              ? []
              : [buildMembership('team_harbour', 'Harbour Cafe', 'OWNER', 'u_owner_1')],
          );
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') return sampleMembers;
        if (endpoint === '/api/v1/teams/team_harbour/invites') {
          if (membershipRemoved) {
            throw new ApiError({ code: 'NOT_FOUND', message: 'Not found', status: 404 });
          }
          return sampleInvites;
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderScreen(<TeamScreen />);
      });
      await settle();

      // Simulate an open sheet before removal triggers on invites 404
      await act(async () => {
        findTestNode(activeComponent!.root, 'member-row-u_staff_1').props.onPress();
      });
      expect(findTestNode(activeComponent!.root, 'manage-member-sheet')).toBeDefined();

      membershipRemoved = true;
      await act(async () => {
        await queryClient.refetchQueries({
          queryKey: teamQueryKeys.invites('team_harbour'),
        });
      });
      await settle(6);

      expect(isModalOpen(activeComponent!.root, 'manage-member-sheet')).toBe(false);
      expect(useAuthStore.getState().activeTeamId).toBeNull();
      expect(queryClient.getQueryData(teamQueryKeys.members('team_harbour'))).toBeUndefined();
      expect(queryClient.getQueryData(teamQueryKeys.invites('team_harbour'))).toBeUndefined();
      expect(mockRouter.replace).toHaveBeenCalledWith('/create-team');
      expect(useToastStore.getState().message).toBeNull();
      expect(useRemovedNoticeStore.getState().notice).toEqual({
        removedTeamName: 'Harbour Cafe',
        nextTeamName: null,
      });

      // Verify CreateTeamScreen displays the persistent dialog and does NOT render create-team-snackbar.
      await act(async () => {
        activeComponent?.unmount();
      });
      activeComponent = undefined;

      await act(async () => {
        activeComponent = renderScreen(<CreateTeamScreen />);
      });
      await settle();

      expect(
        activeComponent!.root.findAllByProps({ testID: 'create-team-snackbar' }),
      ).toHaveLength(0);
      expect(isModalOpen(activeComponent!.root, 'removed-from-team-dialog')).toBe(true);
      const createDialog = findTestNode(activeComponent!.root, 'removed-from-team-dialog');
      expect(createDialog.props.title).toBe('You are no longer a member of Harbour Cafe');
      expect(collectText(createDialog)).toContain(
        'You can create a team, or wait for a new invite.',
      );
      expect(collectText(createDialog)).toContain('Continue');

      await act(async () => {
        findTestNode(activeComponent!.root, 'removed-from-team-dialog-confirm').props.onPress();
      });
      expect(useRemovedNoticeStore.getState().notice).toBeNull();
      expect(isModalOpen(activeComponent!.root, 'removed-from-team-dialog')).toBe(false);
    });

    it('when 404 happens on members but /me still includes the team, does not loop, switch, or show dialog and keeps error UI', async () => {
      setSignedIn('u_staff_1', 'alex.staff@example.com', 'team_harbour');

      let meCalls = 0;
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          meCalls += 1;
          return buildMe('u_staff_1', 'alex.staff@example.com', [
            buildMembership('team_harbour', 'Harbour Cafe', 'STAFF', 'u_staff_1'),
          ]);
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') {
          throw new ApiError({ code: 'NOT_FOUND', message: 'Temporary 404', status: 404 });
        }
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderScreen(<TeamScreen />);
      });
      await settle(6);

      // /me fetched at initial load + once on 404 check, no loop, no dialog
      expect(meCalls).toBe(2);
      expect(useAuthStore.getState().activeTeamId).toBe('team_harbour');
      expect(useToastStore.getState().message).toBeNull();
      expect(useRemovedNoticeStore.getState().notice).toBeNull();
      expect(isModalOpen(activeComponent!.root, 'removed-from-team-dialog')).toBe(false);
      expect(mockRouter.replace).not.toHaveBeenCalled();
      expect(findTestNode(activeComponent!.root, 'team-error-state')).toBeDefined();
    });

    it('shows at most one removal dialog displaying only the latest notice', async () => {
      setSignedIn('u_staff_1', 'alex.staff@example.com', 'team_harbour');
      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_staff_1', 'alex.staff@example.com', [
            buildMembership('team_harbour', 'Harbour Cafe', 'STAFF', 'u_staff_1'),
          ]);
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') return sampleMembers;
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderScreen(<TeamScreen />);
      });
      await settle();

      await act(async () => {
        showRemovedFromTeamNotice({
          removedTeamName: 'First Team',
          nextTeamName: 'Second Team',
        });
        showRemovedFromTeamNotice({
          removedTeamName: 'Second Team',
          nextTeamName: 'Harbour Cafe',
        });
      });

      expect(activeComponent!.root.findAllByType(Modal)).toHaveLength(1);
      const dialog = findTestNode(activeComponent!.root, 'removed-from-team-dialog');
      expect(dialog.props.title).toBe('You are no longer a member of Second Team');
      expect(collectText(dialog)).toContain('You are now in Harbour Cafe.');
      expect(collectText(dialog)).not.toContain('First Team');
    });
  });

  describe('Team-full invite errors & fontScale >= 1.3 accessibility', () => {
    it('returns exact updated 409 team-full messages with and without pending invites', () => {
      const seatLimitError = new ApiError({
        code: 'SEAT_LIMIT_REACHED',
        message: 'Seat limit reached',
        status: 409,
      });

      expect(mapInviteError(seatLimitError, { hasPendingInvites: true })).toEqual({
        action: 'show',
        message: 'Your team is full. Cancel an invite or remove a member to make room.',
      });
      expect(mapInviteError(seatLimitError, { hasPendingInvites: false })).toEqual({
        action: 'show',
        message: 'Your team is full. Remove a member to make room.',
      });
    });

    it('renders long member emails, ManageMemberSheet, and Remove Dialog cleanly at fontScale >= 1.3', async () => {
      jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(1.4);
      setSignedIn('u_owner_1', 'olivia.owner@example.com', 'team_harbour');

      const longEmail = 'very.long.hospitality.team.member.address@long-domain-example.com';
      const membersWithLongEmail: TeamMember[] = [
        sampleMembers[0],
        {
          id: 'm_long',
          userId: 'u_long_1',
          role: 'STAFF',
          createdAt: '2026-11-24T15:00:00.000Z',
          user: { id: 'u_long_1', email: longEmail },
        },
      ];

      jest.spyOn(apiClient, 'get').mockImplementation(async (endpoint) => {
        if (endpoint === '/api/v1/me') {
          return buildMe('u_owner_1', 'olivia.owner@example.com', [
            buildMembership('team_harbour', 'Harbour Cafe', 'OWNER', 'u_owner_1'),
          ]);
        }
        if (endpoint === '/api/v1/teams/team_harbour/members') return membersWithLongEmail;
        if (endpoint === '/api/v1/teams/team_harbour/invites') return [];
        throw new Error(`Unexpected GET ${endpoint}`);
      });

      await act(async () => {
        activeComponent = renderScreen(<TeamScreen />);
      });
      await settle();

      const longRow = findTestNode(activeComponent!.root, 'member-row-u_long_1');
      await act(async () => {
        longRow.props.onPress();
      });

      const emailNode = findTestNode(activeComponent!.root, 'manage-member-email');
      expect(emailNode.props.children).toBe(longEmail);
      // Must NOT clip long email with numberOfLines
      expect(emailNode.props.numberOfLines).toBeUndefined();

      // Sheet actions keep a 48dp minimum and grow with large text.
      const segGroup = findHostNode(activeComponent!.root, 'manage-member-role-segmented');
      const segStyle = StyleSheet.flatten(segGroup.props.style);
      expect(segStyle.minHeight).toBeGreaterThanOrEqual(48);

      const saveBtnHost = findHostNode(activeComponent!.root, 'manage-member-save-button');
      const saveBtnStyle = StyleSheet.flatten(
        typeof saveBtnHost.props.style === 'function'
          ? saveBtnHost.props.style({ pressed: false })
          : saveBtnHost.props.style,
      );
      expect(saveBtnStyle.minHeight).toBe(48);
      expect(saveBtnStyle.height).toBeUndefined();

      const removeBtnHost = findHostNode(activeComponent!.root, 'manage-member-remove-button');
      const removeBtnStyle = StyleSheet.flatten(
        typeof removeBtnHost.props.style === 'function'
          ? removeBtnHost.props.style({ pressed: false })
          : removeBtnHost.props.style,
      );
      expect(removeBtnStyle.minHeight).toBe(48);
      expect(removeBtnStyle.height).toBeUndefined();

      const sheetText = collectText(activeComponent!.toJSON());
      expect(sheetText).toContain('Manage member');
      expect(sheetText).toContain(longEmail);
      expect(sheetText).toContain('Manager');
      expect(sheetText).toContain('Staff');
      expect(sheetText).toContain('Remove from team');
      expect(sheetText).toContain('Save changes');

      await act(async () => {
        findTestNode(activeComponent!.root, 'manage-member-remove-button').props.onPress();
      });

      const dialog = findTestNode(activeComponent!.root, 'remove-member-dialog');
      expect(dialog.props.title).toBe(`Remove ${longEmail}?`);
      const dialogText = collectText(activeComponent!.toJSON());
      expect(dialogText).toContain(`Remove ${longEmail}?`);
      expect(dialogText).toContain(
        'This member will lose access to Harbour Cafe. They can be invited again.',
      );
      expect(dialogText).toContain('Keep member');
      expect(dialogText).toContain('Remove');
    });
  });
});
