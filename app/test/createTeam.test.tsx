/**
 * ROTA — Create Team Screen & Post-Auth Routing Tests (Phase 13)
 * Covers:
 * - Name validation: too short, too long, trimmed spaces, valid, blur & submit error visibility.
 * - Time zone resolution: device default, empty fallback to UTC, getSupportedTimeZones.
 * - Submit locking: double-tap sends exact body { name, timeZone } once.
 * - Success: invalidates/refetches /me, updates activeTeamId, routes to /home.
 * - Error handling: 400, 401, 403 EMAIL_NOT_VERIFIED, and network failure.
 * - Routing: no memberships -> Create Team, 1+ memberships -> home, loading -> splash (never wrong screen).
 * - SelectField: search filtering, selection, minimum 48dp touch targets, accessibility.
 */

import React from 'react';
import { StyleSheet, ScrollView, Keyboard, Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { useAuthStore } from '../src/lib/authStore';
import { usePendingInviteStore } from '../src/lib/pendingInviteStore';
import { useRemovedNoticeStore } from '../src/lib/removedNoticeStore';
import { queryClient } from '../src/lib/queryClient';
import { apiClient, ApiError } from '../src/lib/apiClient';
import { ThemeProvider, lightColors } from '../src/theme';
import { TopAppBar } from '../src/components/navigation/TopAppBar';
import {
  CURATED_TIME_ZONES,
  formatFallbackTimeZoneLabel,
  getDefaultTimeZone,
  getTimeZoneOptions,
  ME_QUERY_KEY,
} from '../src/lib/teams';
import { SelectField } from '../src/components/inputs/SelectField';
import CreateTeamScreen from '../src/app/create-team';
import LoginScreen from '../src/app/login';
import SettingsScreen from '../src/app/home/settings';
import IndexScreen from '../src/app/index';

// Mock expo-router
const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
};

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({}),
  usePathname: () => '/',
}));

// Mock expo-splash-screen & notifications
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn().mockResolvedValue(true),
  hideAsync: jest.fn().mockResolvedValue(true),
}));

jest.mock('expo-notifications', () => ({
  getLastNotificationResponseAsync: jest.fn().mockResolvedValue(null),
}));

// In-memory SecureStore mock
const mockSecureStorage = new Map();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key) => mockSecureStorage.get(key) ?? null),
  setItemAsync: jest.fn(async (key, val) => {
    mockSecureStorage.set(key, val);
  }),
  deleteItemAsync: jest.fn(async (key) => {
    mockSecureStorage.delete(key);
  }),
}));

describe('Phase 13: Create Team Screen & Post-Auth Routing', () => {
  let activeComponent: renderer.ReactTestRenderer | undefined;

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
    useRemovedNoticeStore.getState().resetAll();
    usePendingInviteStore.setState({ token: null, savedAt: null, hydrated: true });

    jest.spyOn(apiClient, 'get').mockResolvedValue({
      user: { id: 'usr_owner_123', email: 'owner@example.com', emailVerifiedAt: null, createdAt: '' },
      memberships: [],
    });

    await act(async () => {
      useAuthStore.setState({
        status: 'signedIn',
        user: { id: 'usr_owner_123', email: 'owner@example.com' },
        accessToken: 'valid_access_token',
        activeTeamId: null,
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
  });

  describe('1. Name Validation & Error Display', () => {
    it('does not show error before blur or submit attempt', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CreateTeamScreen />
          </ThemeProvider>,
        );
      });

      const nameInput = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      expect(nameInput.props.error).toBeNull();
      expect(nameInput.props.supportingText).toBe('2 to 60 characters');
    });

    it('validates name too short (< 2 chars) on blur and after submit', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CreateTeamScreen />
          </ThemeProvider>,
        );
      });

      const nameInput = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      await act(async () => {
        nameInput.props.onChangeText('A');
        nameInput.props.onBlur();
      });

      const updated = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      expect(updated.props.error).toBe('Team name needs at least 2 characters.');
    });

    it('validates name too long (> 60 chars) on submit attempt', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CreateTeamScreen />
          </ThemeProvider>,
        );
      });

      const nameInput = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      await act(async () => {
        nameInput.props.onChangeText('A'.repeat(61));
      });

      const submitBtn = activeComponent!.root.findByProps({ testID: 'create-team-submit-button' });
      await act(async () => {
        submitBtn.props.onPress();
      });

      const updated = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      expect(updated.props.error).toBe('Team name can have up to 60 characters.');
    });

    it('trims leading/trailing spaces when evaluating name length', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CreateTeamScreen />
          </ThemeProvider>,
        );
      });

      const nameInput = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      // " A " trimmed is "A" (length 1 -> too short)
      await act(async () => {
        nameInput.props.onChangeText('  A  ');
        nameInput.props.onBlur();
      });

      let updated = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      expect(updated.props.error).toBe('Team name needs at least 2 characters.');

      // "  Acme Store  " trimmed is "Acme Store" (valid)
      await act(async () => {
        nameInput.props.onChangeText('  Acme Store  ');
      });

      updated = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      expect(updated.props.error).toBeNull();
    });
    it('uses the same large 56dp full-width button size as LoginScreen', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CreateTeamScreen />
          </ThemeProvider>,
        );
      });
      const createBtn = activeComponent!.root.findByProps({ testID: 'create-team-submit-button' });
      const createPressable = createBtn.findByProps({ accessibilityRole: 'button' });
      const createStyle = StyleSheet.flatten(
        typeof createPressable.props.style === 'function'
          ? createPressable.props.style({ pressed: false })
          : createPressable.props.style,
      );

      let loginTree: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        useAuthStore.setState({ status: 'signedOut', user: null, accessToken: null });
        loginTree = renderer.create(
          <ThemeProvider>
            <LoginScreen />
          </ThemeProvider>,
        );
      });
      const loginBtn = loginTree!.root.findByProps({ testID: 'login-submit-button' });
      const loginPressable = loginBtn.findByProps({ accessibilityRole: 'button' });
      const loginStyle = StyleSheet.flatten(
        typeof loginPressable.props.style === 'function'
          ? loginPressable.props.style({ pressed: false })
          : loginPressable.props.style,
      );

      expect(createBtn.props.size).toBe(loginBtn.props.size);
      expect(createBtn.props.size).toBe('large');
      expect(createBtn.props.fullWidth).toBe(true);
      expect(createStyle.height).toBe(loginStyle.height);
      expect(createStyle.height).toBe(56);

      await act(async () => {
        loginTree?.unmount();
      });
    });

    it('keeps Create team inactive when empty, active after 1 char, and tapping <2 chars shows error without sending request', async () => {
      const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValue({});

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CreateTeamScreen />
          </ThemeProvider>,
        );
      });

      const nameInput = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });

      // Empty name -> button looks inactive and is untappable
      let submitBtn = activeComponent!.root.findByProps({ testID: 'create-team-submit-button' });
      let submitPressable = submitBtn.findByProps({ accessibilityRole: 'button' });
      expect(submitBtn.props.disabled).toBe(true);
      expect(submitPressable.props.accessibilityState.disabled).toBe(true);
      expect(submitPressable.props.onPress).toBeUndefined();

      // Whitespace-only -> still inactive
      await act(async () => {
        nameInput.props.onChangeText('   ');
      });
      submitBtn = activeComponent!.root.findByProps({ testID: 'create-team-submit-button' });
      submitPressable = submitBtn.findByProps({ accessibilityRole: 'button' });
      expect(submitBtn.props.disabled).toBe(true);
      expect(submitPressable.props.accessibilityState.disabled).toBe(true);
      expect(submitPressable.props.onPress).toBeUndefined();

      // 1 non-whitespace character -> button is active and tappable
      await act(async () => {
        nameInput.props.onChangeText('A');
      });
      submitBtn = activeComponent!.root.findByProps({ testID: 'create-team-submit-button' });
      submitPressable = submitBtn.findByProps({ accessibilityRole: 'button' });
      expect(submitBtn.props.disabled).toBe(false);
      expect(submitPressable.props.accessibilityState.disabled).toBe(false);
      expect(typeof submitPressable.props.onPress).toBe('function');

      // Tapping with 1 char shows validation error and sends NO network request
      await act(async () => {
        submitPressable.props.onPress();
      });
      const updatedInput = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      expect(updatedInput.props.error).toBe('Team name needs at least 2 characters.');
      expect(postSpy).not.toHaveBeenCalled();

      postSpy.mockRestore();
    });

    it('lives inside KeyboardAwareScreen scrolling container and adds keyboard height to bottom padding', async () => {
      const listeners: Record<string, ((e: any) => void)[]> = {};
      const addListenerSpy = jest.spyOn(Keyboard, 'addListener').mockImplementation(((
        event: string,
        cb: (e: any) => void,
      ) => {
        listeners[event] = listeners[event] ?? [];
        listeners[event].push(cb);
        return { remove: jest.fn() } as any;
      }) as any);

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CreateTeamScreen />
          </ThemeProvider>,
        );
      });

      const scrollView = activeComponent!.root.findByType(ScrollView);
      expect(scrollView).toBeDefined();
      expect(scrollView.props.keyboardShouldPersistTaps).toBe('handled');
      expect(scrollView.props.scrollEnabled).toBe(true);

      const showCbs = listeners.keyboardDidShow ?? listeners.keyboardWillShow ?? [];
      expect(showCbs.length).toBeGreaterThan(0);
      await act(async () => {
        showCbs.forEach((cb) => cb({ endCoordinates: { height: 300 } }));
      });

      const footerView = activeComponent!.root.findByProps({
        testID: 'create-team-keyboard-screen-footer',
      });
      const flatFooterStyle = StyleSheet.flatten(footerView.props.style);
      expect(flatFooterStyle.paddingBottom).toBeGreaterThanOrEqual(300);

      const hideCbs = listeners.keyboardDidHide ?? listeners.keyboardWillHide ?? [];
      await act(async () => {
        hideCbs.forEach((cb) => cb({}));
      });

      const restoredFooterStyle = StyleSheet.flatten(
        activeComponent!.root.findByProps({ testID: 'create-team-keyboard-screen-footer' }).props.style,
      );
      expect(restoredFooterStyle.paddingBottom).toBe(24);

      addListenerSpy.mockRestore();
    });
  });

  describe('2. Time Zone Resolution & Curated List', () => {
    it('uses the device time zone when available', () => {
      const origDateTimeFormat = Intl.DateTimeFormat;
      Intl.DateTimeFormat = jest.fn().mockImplementation(() => ({
        resolvedOptions: () => ({ timeZone: 'Africa/Lagos' }),
      })) as unknown as typeof Intl.DateTimeFormat;

      expect(getDefaultTimeZone()).toBe('Africa/Lagos');

      Intl.DateTimeFormat = origDateTimeFormat;
    });

    it('falls back to UTC when device zone is empty or undefined', () => {
      const origDateTimeFormat = Intl.DateTimeFormat;
      Intl.DateTimeFormat = jest.fn().mockImplementation(() => ({
        resolvedOptions: () => ({ timeZone: '' }),
      })) as unknown as typeof Intl.DateTimeFormat;

      expect(getDefaultTimeZone()).toBe('UTC');

      Intl.DateTimeFormat = origDateTimeFormat;
    });

    it('curated list has at most 100 alphabetically sorted entries, no duplicate ids, valid IANA zones, required cities, and >= 1 keyword each', () => {
      expect(CURATED_TIME_ZONES.length).toBeGreaterThanOrEqual(70);
      expect(CURATED_TIME_ZONES.length).toBeLessThanOrEqual(100);

      const ids = CURATED_TIME_ZONES.map((z) => z.id);
      expect(new Set(ids).size).toBe(ids.length);

      for (const entry of CURATED_TIME_ZONES) {
        expect(() => new Intl.DateTimeFormat(undefined, { timeZone: entry.id })).not.toThrow();
        expect(Array.isArray(entry.keywords)).toBe(true);
        expect(entry.keywords.length).toBeGreaterThanOrEqual(1);
      }

      const labels = CURATED_TIME_ZONES.map((z) => z.label);
      const sortedLabels = [...labels].sort((a, b) =>
        a.localeCompare(b, 'en', { sensitivity: 'base' }),
      );
      expect(labels).toEqual(sortedLabels);

      expect(ids).toContain('Africa/Lagos');
      expect(ids).toContain('Europe/London');
      expect(ids).toContain('America/New_York');
      expect(ids).toContain('Asia/Kolkata');
      expect(ids).toContain('Australia/Sydney');
      expect(ids).toContain('Europe/Dublin');
      expect(ids).toContain('Europe/Madrid');
      expect(ids).toContain('Europe/Amsterdam');
      expect(ids).toContain('Europe/Warsaw');
      expect(ids).toContain('Asia/Kuala_Lumpur');
      expect(ids).toContain('Africa/Dar_es_Salaam');
      expect(ids).toContain('Africa/Kampala');
      expect(ids).toContain('Africa/Kinshasa');
      expect(ids).toContain('Africa/Tunis');
      expect(ids).toContain('Asia/Colombo');
      expect(ids).toContain('UTC');

      const utcEntry = CURATED_TIME_ZONES.find((z) => z.id === 'UTC');
      expect(utcEntry?.label).toBe('UTC (Coordinated Universal Time)');
    });

    it('adds a device zone outside the curated list with formatted label and keeps it selectable', () => {
      expect(formatFallbackTimeZoneLabel('Pacific/Port_Moresby')).toBe('Pacific, Port Moresby');

      const options = getTimeZoneOptions('Pacific/Port_Moresby');
      const custom = options.find((o) => o.value === 'Pacific/Port_Moresby');
      expect(custom).toBeDefined();
      expect(custom?.label).toBe('Pacific, Port Moresby');
    });

    it('search by "uk" finds London, search by "nigeria" finds Lagos, and selecting sends canonical id in POST body', async () => {
      const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
        id: 'team_tz_001',
        name: 'London Bakery',
        timeZone: 'Europe/London',
        status: 'ACTIVE',
        role: 'OWNER',
        createdAt: new Date().toISOString(),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CreateTeamScreen />
          </ThemeProvider>,
        );
      });

      const nameInput = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      await act(async () => {
        nameInput.props.onChangeText('London Bakery');
      });

      const tzInput = activeComponent!.root.findByProps({
        testID: 'create-team-timezone-select-input',
      });

      // Search by "nigeria" finds Lagos, Nigeria
      await act(async () => {
        tzInput.props.onFocus();
        tzInput.props.onChangeText('nigeria');
      });
      const lagosOpt = activeComponent!.root.findByProps({
        testID: 'create-team-timezone-select-option-Africa/Lagos',
      });
      expect(lagosOpt.props.accessibilityLabel).toBe('Lagos, Nigeria (West Africa)');

      // Search by "uk" finds London, United Kingdom
      await act(async () => {
        tzInput.props.onChangeText('uk');
      });
      const londonOpt = activeComponent!.root.findByProps({
        testID: 'create-team-timezone-select-option-Europe/London',
      });
      expect(londonOpt.props.accessibilityLabel).toBe('London, United Kingdom');

      // Select London, field displays label, POST sends canonical id 'Europe/London'
      await act(async () => {
        londonOpt.props.onPress();
      });
      const updatedTzInput = activeComponent!.root.findByProps({
        testID: 'create-team-timezone-select-input',
      });
      expect(updatedTzInput.props.value).toBe('London, United Kingdom');

      const submitBtn = activeComponent!.root.findByProps({ testID: 'create-team-submit-button' });
      await act(async () => {
        submitBtn.props.onPress();
      });

      expect(postSpy).toHaveBeenCalledWith('/api/v1/teams', {
        name: 'London Bakery',
        timeZone: 'Europe/London',
      });

      postSpy.mockRestore();
    });

    it.each([
      { query: 'ireland', expectedIds: ['Europe/Dublin'], minCount: 1 },
      { query: 'spain', expectedIds: ['Europe/Madrid'], minCount: 1 },
      { query: 'usa', expectedIds: ['America/New_York', 'America/Los_Angeles'], minCount: 7 },
      { query: 'uk', expectedIds: ['Europe/London'], minCount: 1 },
      { query: 'nigeria', expectedIds: ['Africa/Lagos'], minCount: 1 },
      { query: 'abuja', expectedIds: ['Africa/Lagos'], minCount: 1 },
      { query: 'sweden', expectedIds: ['Europe/Paris'], minCount: 1 },
      { query: 'switzerland', expectedIds: ['Europe/Paris'], minCount: 1 },
      { query: 'mumbai', expectedIds: ['Asia/Kolkata'], minCount: 1 },
      { query: 'cape town', expectedIds: ['Africa/Johannesburg'], minCount: 1 },
      { query: 'est', expectedIds: ['America/New_York'], minCount: 1 },
      { query: 'uae', expectedIds: ['Asia/Dubai'], minCount: 1 },
      { query: 'kenya', expectedIds: ['Africa/Nairobi'], minCount: 1 },
      { query: 'new y', expectedIds: ['America/New_York'], minCount: 1 },
      { query: 'south africa', expectedIds: ['Africa/Johannesburg'], minCount: 1 },
      { query: 'zzzqvoxnonsense', expectedIds: [], minCount: 0 },
    ])(
      'table-driven time zone search for "$query"',
      async ({ query, expectedIds, minCount }) => {
        await act(async () => {
          activeComponent = renderer.create(
            <ThemeProvider>
              <SelectField
                testID="table-tz-select"
                label="Time zone"
                options={getTimeZoneOptions('UTC')}
                value="UTC"
                searchable
              />
            </ThemeProvider>,
          );
        });

        const input = activeComponent!.root.findByProps({ testID: 'table-tz-select-input' });
        await act(async () => {
          input.props.onFocus();
          input.props.onChangeText(query);
        });

        if (minCount === 0) {
          expect(
            activeComponent!.root.findAllByProps({ testID: 'table-tz-select-no-matches' }).length,
          ).toBeGreaterThan(0);
        } else {
          for (const id of expectedIds) {
            expect(
              activeComponent!.root.findAllByProps({ testID: `table-tz-select-option-${id}` })
                .length,
            ).toBeGreaterThan(0);
          }
          // Count unique option testIDs rendered inside dropdown
          const dropdown = activeComponent!.root.findByProps({ testID: 'table-tz-select-dropdown' });
          const matchedOptionIds = new Set(
            dropdown
              .findAll(
                (n) =>
                  typeof n.props.testID === 'string' &&
                  n.props.testID.startsWith('table-tz-select-option-'),
              )
              .map((n) => n.props.testID as string),
          );
          expect(matchedOptionIds.size).toBeGreaterThanOrEqual(minCount);
        }
      },
    );

    it('Accra label contains GMT without West Africa, and Havana label is Havana, Cuba', () => {
      const accra = CURATED_TIME_ZONES.find((z) => z.id === 'Africa/Accra');
      expect(accra?.label).toContain('GMT');
      expect(accra?.label).not.toContain('West Africa');
      expect(accra?.keywords).not.toContain('wat');
      expect(accra?.keywords).not.toContain('west africa');

      const havana = CURATED_TIME_ZONES.find((z) => z.id === 'America/Havana');
      expect(havana?.label).toBe('Havana, Cuba');

      const jerusalem = CURATED_TIME_ZONES.find((z) => z.id === 'Asia/Jerusalem');
      expect(jerusalem?.keywords).not.toContain('palestine');
      expect(jerusalem?.keywords).not.toContain('ramallah');

      const ids = CURATED_TIME_ZONES.map((z) => z.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(CURATED_TIME_ZONES.length).toBeLessThanOrEqual(100);
    });

    it.each([
      { entryId: 'America/Caracas', keyword: 'puerto rico', realId: 'America/Puerto_Rico' },
      { entryId: 'America/Caracas', keyword: 'dominican republic', realId: 'America/Santo_Domingo' },
      { entryId: 'America/Caracas', keyword: 'santo domingo', realId: 'America/Santo_Domingo' },
      { entryId: 'America/Caracas', keyword: 'trinidad', realId: 'America/Port_of_Spain' },
      { entryId: 'America/Caracas', keyword: 'barbados', realId: 'America/Barbados' },
      { entryId: 'America/Bogota', keyword: 'jamaica', realId: 'America/Jamaica' },
      { entryId: 'America/Bogota', keyword: 'kingston', realId: 'America/Jamaica' },
      { entryId: 'America/New_York', keyword: 'haiti', realId: 'America/Port-au-Prince' },
      { entryId: 'America/New_York', keyword: 'port au prince', realId: 'America/Port-au-Prince' },
      { entryId: 'America/New_York', keyword: 'bahamas', realId: 'America/Nassau' },
      { entryId: 'America/New_York', keyword: 'nassau', realId: 'America/Nassau' },
      { entryId: 'America/Mexico_City', keyword: 'saskatchewan', realId: 'America/Regina' },
      { entryId: 'America/Mexico_City', keyword: 'regina', realId: 'America/Regina' },
      { entryId: 'Europe/Moscow', keyword: 'belarus', realId: 'Europe/Minsk' },
      { entryId: 'Europe/Moscow', keyword: 'minsk', realId: 'Europe/Minsk' },
      { entryId: 'Africa/Johannesburg', keyword: 'kaliningrad', realId: 'Europe/Kaliningrad' },
      { entryId: 'Africa/Johannesburg', keyword: 'libya', realId: 'Africa/Tripoli' },
      { entryId: 'Africa/Johannesburg', keyword: 'tripoli', realId: 'Africa/Tripoli' },
      { entryId: 'Africa/Johannesburg', keyword: 'sudan', realId: 'Africa/Khartoum' },
      { entryId: 'Africa/Johannesburg', keyword: 'khartoum', realId: 'Africa/Khartoum' },
      { entryId: 'Africa/Johannesburg', keyword: 'south sudan', realId: 'Africa/Juba' },
      { entryId: 'Africa/Johannesburg', keyword: 'juba', realId: 'Africa/Juba' },
      { entryId: 'Europe/Athens', keyword: 'lebanon', realId: 'Asia/Beirut' },
      { entryId: 'Europe/Athens', keyword: 'beirut', realId: 'Asia/Beirut' },
      { entryId: 'Europe/Lisbon', keyword: 'canary islands', realId: 'Atlantic/Canary' },
      { entryId: 'Europe/Lisbon', keyword: 'las palmas', realId: 'Atlantic/Canary' },
      { entryId: 'Europe/Lisbon', keyword: 'tenerife', realId: 'Atlantic/Canary' },
      { entryId: 'Asia/Amman', keyword: 'damascus', realId: 'Asia/Damascus' },
      { entryId: 'Asia/Dubai', keyword: 'samara', realId: 'Europe/Samara' },
    ])(
      'keyword "$keyword" on $entryId matches $realId UTC offset across Jan 1, Apr 1, Jul 1, and Oct 1 of 2027',
      ({ entryId, keyword, realId }) => {
        const entry = CURATED_TIME_ZONES.find((z) => z.id === entryId);
        expect(entry).toBeDefined();
        expect(entry!.keywords).toContain(keyword);

        const sampleDates = [
          new Date('2027-01-01T12:00:00Z'),
          new Date('2027-04-01T12:00:00Z'),
          new Date('2027-07-01T12:00:00Z'),
          new Date('2027-10-01T12:00:00Z'),
        ];

        const readOffset = (timeZone: string, date: Date): string | undefined => {
          const parts = new Intl.DateTimeFormat('en-US', {
            timeZone,
            timeZoneName: 'shortOffset',
          }).formatToParts(date);
          return parts.find((p) => p.type === 'timeZoneName')?.value;
        };

        for (const d of sampleDates) {
          const entryOffset = readOffset(entryId, d);
          const realOffset = readOffset(realId, d);
          expect(entryOffset).toBeDefined();
          expect(realOffset).toBe(entryOffset);
        }
      },
    );
  });

  describe('3. Submit Locking & Double-tap Prevention', () => {
    it('sends the exact body { name, timeZone } once even after rapid double tap', async () => {
      let postResolve: (val: unknown) => void;
      const postPromise = new Promise((resolve) => {
        postResolve = resolve;
      });

      const postSpy = jest.spyOn(apiClient, 'post').mockImplementation(() => postPromise as any);

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CreateTeamScreen />
          </ThemeProvider>,
        );
      });

      const nameInput = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      await act(async () => {
        nameInput.props.onChangeText('  Harbour Street Café  ');
      });

      const submitBtn = activeComponent!.root.findByProps({ testID: 'create-team-submit-button' });

      // First tap
      await act(async () => {
        submitBtn.props.onPress();
      });

      // Second immediate tap while in flight
      await act(async () => {
        submitBtn.props.onPress();
      });

      // Expect exactly one network call
      expect(postSpy).toHaveBeenCalledTimes(1);
      expect(postSpy).toHaveBeenCalledWith('/api/v1/teams', {
        name: 'Harbour Street Café',
        timeZone: expect.any(String),
      });

      // Resolve API response
      await act(async () => {
        postResolve!({
          id: 'team_xyz123',
          name: 'Harbour Street Café',
          timeZone: 'UTC',
          status: 'ACTIVE',
          role: 'OWNER',
          createdAt: new Date().toISOString(),
        });
      });

      postSpy.mockRestore();
    });
  });

  describe('4. Success Flow', () => {
    it('refetches /me, sets active team in store, and routes to /home', async () => {
      const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries');
      jest.spyOn(apiClient, 'post').mockResolvedValueOnce({
        id: 'team_success_001',
        name: 'Coffee Haven',
        timeZone: 'Europe/London',
        status: 'ACTIVE',
        role: 'OWNER',
        createdAt: new Date().toISOString(),
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CreateTeamScreen />
          </ThemeProvider>,
        );
      });

      const nameInput = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      await act(async () => {
        nameInput.props.onChangeText('Coffee Haven');
      });

      const submitBtn = activeComponent!.root.findByProps({ testID: 'create-team-submit-button' });
      await act(async () => {
        submitBtn.props.onPress();
      });

      expect(useAuthStore.getState().activeTeamId).toBe('team_success_001');
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ME_QUERY_KEY });
      expect(mockRouter.replace).toHaveBeenCalledWith('/home');

      invalidateSpy.mockRestore();
    });
  });

  describe('5. Error Handling', () => {
    it('handles 400 validation error naming a field by displaying under field', async () => {
      jest.spyOn(apiClient, 'post').mockRejectedValueOnce(
        new ApiError({
          code: 'VALIDATION_ERROR',
          message: 'Team name must be between 2 and 60 characters',
          status: 400,
        }),
      );

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CreateTeamScreen />
          </ThemeProvider>,
        );
      });

      const nameInput = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      await act(async () => {
        nameInput.props.onChangeText('Test Team');
      });

      const submitBtn = activeComponent!.root.findByProps({ testID: 'create-team-submit-button' });
      await act(async () => {
        submitBtn.props.onPress();
      });

      const updatedInput = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      expect(updatedInput.props.error).toBe('Team name must be between 2 and 60 characters');
    });

    it('handles 400 general error without field name by showing generic alert', async () => {
      jest.spyOn(apiClient, 'post').mockRejectedValueOnce(
        new ApiError({
          code: 'VALIDATION_ERROR',
          message: 'Invalid payload keys',
          status: 400,
        }),
      );

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CreateTeamScreen />
          </ThemeProvider>,
        );
      });

      const nameInput = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      await act(async () => {
        nameInput.props.onChangeText('Valid Name');
      });

      const submitBtn = activeComponent!.root.findByProps({ testID: 'create-team-submit-button' });
      await act(async () => {
        submitBtn.props.onPress();
      });

      const alert = activeComponent!.root.findByProps({ testID: 'create-team-alert' });
      expect(alert).toBeDefined();
      expect(JSON.stringify(alert.props.children)).toContain('Invalid payload keys');
    });

    it('handles 403 EMAIL_NOT_VERIFIED by routing to /verify-email-needed', async () => {
      jest.spyOn(apiClient, 'post').mockRejectedValueOnce(
        new ApiError({
          code: 'EMAIL_NOT_VERIFIED',
          message: 'Email must be verified to create a team',
          status: 403,
        }),
      );

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CreateTeamScreen />
          </ThemeProvider>,
        );
      });

      const nameInput = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      await act(async () => {
        nameInput.props.onChangeText('My Team');
      });

      const submitBtn = activeComponent!.root.findByProps({ testID: 'create-team-submit-button' });
      await act(async () => {
        submitBtn.props.onPress();
      });

      expect(mockRouter.push).toHaveBeenCalledWith('/verify-email-needed');
    });

    it('handles network failure with standard offline message', async () => {
      jest.spyOn(apiClient, 'post').mockRejectedValueOnce(new TypeError('Failed to fetch'));

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CreateTeamScreen />
          </ThemeProvider>,
        );
      });

      const nameInput = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      await act(async () => {
        nameInput.props.onChangeText('My Team');
      });

      const submitBtn = activeComponent!.root.findByProps({ testID: 'create-team-submit-button' });
      await act(async () => {
        submitBtn.props.onPress();
      });

      const alert = activeComponent!.root.findByProps({ testID: 'create-team-alert' });
      expect(JSON.stringify(alert.props.children)).toContain(
        'Unable to connect to server. Please check your internet connection.',
      );
    });

    it('handles 401 response on create team quietly without throwing or showing an alert', async () => {
      jest.spyOn(apiClient, 'post').mockRejectedValueOnce(
        new ApiError({
          code: 'UNAUTHENTICATED',
          message: 'Access token expired or invalid',
          status: 401,
        }),
      );

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CreateTeamScreen />
          </ThemeProvider>,
        );
      });

      const nameInput = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      await act(async () => {
        nameInput.props.onChangeText('Acme Corp');
      });

      const submitBtn = activeComponent!.root.findByProps({ testID: 'create-team-submit-button' });
      await act(async () => {
        await expect(submitBtn.props.onPress()).resolves.toBeUndefined();
      });

      // No local error alert or field error displayed; session terminator handles sign-out
      const alerts = activeComponent!.root.findAllByProps({ testID: 'create-team-alert' });
      expect(alerts.length).toBe(0);
      const updatedInput = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      expect(updatedInput.props.error).toBeNull();
    });
  });

  describe('6. Post-Auth Team Routing', () => {
    it('redirects user who already has a team away from /create-team to /home', async () => {
      queryClient.setQueryData(ME_QUERY_KEY, {
        user: { id: 'u1', email: 'owner@example.com' },
        memberships: [
          {
            id: 'm1',
            teamId: 't1',
            role: 'OWNER',
            team: { id: 't1', name: 'Existing Team', timeZone: 'UTC', status: 'ACTIVE' },
          },
        ],
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CreateTeamScreen />
          </ThemeProvider>,
        );
      });

      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
    });

    it('renders Settings normally on /home when memberships is empty and user skipped first-run', async () => {
      queryClient.setQueryData(ME_QUERY_KEY, {
        user: { id: 'u1', email: 'owner@example.com' },
        memberships: [],
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <SettingsScreen />
          </ThemeProvider>,
        );
      });

      expect(mockRouter.replace).not.toHaveBeenCalledWith('/create-team');
      expect(mockRouter.replace).not.toHaveBeenCalledWith('/start');
      expect(activeComponent!.root.findByProps({ testID: 'home-logout-button' })).toBeDefined();
    });

    it('displays team name and user role on /home when memberships exist', async () => {
      queryClient.setQueryData(ME_QUERY_KEY, {
        user: { id: 'usr_staff_456', email: 'staff@example.com' },
        memberships: [
          {
            id: 'mem_10',
            teamId: 'team_alpha',
            role: 'MANAGER',
            team: {
              id: 'team_alpha',
              name: 'Alpha Clinic',
              timeZone: 'Europe/Paris',
              status: 'ACTIVE',
            },
          },
        ],
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <SettingsScreen />
          </ThemeProvider>,
        );
      });

      const json = JSON.stringify(activeComponent!.toJSON());
      expect(json).toContain('Alpha Clinic');
      expect(json).toContain('MANAGER');
      expect(useAuthStore.getState().activeTeamId).toBe('team_alpha');
    });

    it('routes to /start from IndexRoute when memberships is empty', async () => {
      jest.useFakeTimers();
      queryClient.setQueryData(ME_QUERY_KEY, {
        user: { id: 'u1', email: 'new@example.com' },
        memberships: [],
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <IndexScreen />
          </ThemeProvider>,
        );
      });

      act(() => {
        jest.advanceTimersByTime(600);
      });

      expect(mockRouter.replace).toHaveBeenCalledWith('/start');
      await act(async () => {
        activeComponent?.unmount();
      });
      activeComponent = undefined;
      jest.useRealTimers();
    });

    it('routes to /home from IndexRoute when memberships exist', async () => {
      jest.useFakeTimers();
      queryClient.setQueryData(ME_QUERY_KEY, {
        user: { id: 'u1', email: 'existing@example.com' },
        memberships: [
          {
            id: 'm1',
            teamId: 'team_beta',
            role: 'STAFF',
            team: { id: 'team_beta', name: 'Beta Retail', timeZone: 'UTC', status: 'ACTIVE' },
          },
        ],
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <IndexScreen />
          </ThemeProvider>,
        );
      });

      act(() => {
        jest.advanceTimersByTime(600);
      });

      expect(mockRouter.replace).toHaveBeenCalledWith('/home');
      expect(useAuthStore.getState().activeTeamId).toBe('team_beta');
      await act(async () => {
        activeComponent?.unmount();
      });
      activeComponent = undefined;
      jest.useRealTimers();
    });

    it('renders splash screen while /me query is loading (never flashes wrong screen)', async () => {
      jest.useFakeTimers();
      // Simulate /me query loading (no query data set, default initial state)
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <IndexScreen />
          </ThemeProvider>,
        );
      });

      const splash = activeComponent!.root.findByProps({ testID: 'auth-gate-splash' });
      expect(splash).toBeDefined();
      expect(mockRouter.replace).not.toHaveBeenCalled();
      await act(async () => {
        activeComponent?.unmount();
      });
      activeComponent = undefined;
      jest.useRealTimers();
    });

    it('clears /me query cache on logout so a second user signing in never sees first user team', async () => {
      // User 1 signs in and caches their team in queryClient
      queryClient.setQueryData(ME_QUERY_KEY, {
        user: { id: 'usr_user_1', email: 'user1@example.com' },
        memberships: [
          {
            id: 'mem_1',
            teamId: 'team_user_1',
            role: 'OWNER',
            team: { id: 'team_user_1', name: 'User 1 Bakery', timeZone: 'UTC', status: 'ACTIVE' },
          },
        ],
      });
      useAuthStore.setState({
        status: 'signedIn',
        user: { id: 'usr_user_1', email: 'user1@example.com' },
        activeTeamId: 'team_user_1',
      });

      // Verify User 1 data is in query cache and store
      expect(queryClient.getQueryData(ME_QUERY_KEY)).toBeDefined();
      expect(useAuthStore.getState().activeTeamId).toBe('team_user_1');

      // User 1 logs out
      await act(async () => {
        await useAuthStore.getState().logout();
      });

      // QueryClient is wiped and activeTeamId reset to null
      expect(queryClient.getQueryData(ME_QUERY_KEY)).toBeUndefined();
      expect(useAuthStore.getState().activeTeamId).toBeNull();
      expect(useAuthStore.getState().status).toBe('signedOut');

      // User 2 signs in with no team memberships
      queryClient.setQueryData(ME_QUERY_KEY, {
        user: { id: 'usr_user_2', email: 'user2@example.com' },
        memberships: [],
      });
      useAuthStore.setState({
        status: 'signedIn',
        user: { id: 'usr_user_2', email: 'user2@example.com' },
        activeTeamId: null,
      });

      // Render IndexScreen for User 2
      jest.useFakeTimers();
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <IndexScreen />
          </ThemeProvider>,
        );
      });

      act(() => {
        jest.advanceTimersByTime(600);
      });

      // User 2 is routed to /start and never sees User 1's team
      expect(mockRouter.replace).toHaveBeenCalledWith('/start');
      expect(useAuthStore.getState().activeTeamId).toBeNull();
      await act(async () => {
        activeComponent?.unmount();
      });
      activeComponent = undefined;
      jest.useRealTimers();
    });
  });

  describe('7. SelectField Component', () => {
    it('search filters the options list and selecting an option updates value', async () => {
      const handleChange = jest.fn();
      const options = [
        { value: 'Africa/Lagos', label: 'Africa/Lagos' },
        { value: 'America/New_York', label: 'America/New York' },
        { value: 'Europe/London', label: 'Europe/London' },
      ];

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <SelectField
              testID="test-tz-select"
              label="Time zone"
              options={options}
              value="Africa/Lagos"
              onChange={handleChange}
              searchable
            />
          </ThemeProvider>,
        );
      });

      // Find the text input inside SelectField
      const input = activeComponent!.root.findByProps({ testID: 'test-tz-select-input' });

      // Focus and type to filter
      await act(async () => {
        input.props.onFocus();
        input.props.onChangeText('London');
      });

      // The dropdown should now show Europe/London and not America/New_York
      const londonOption = activeComponent!.root.findByProps({
        testID: 'test-tz-select-option-Europe/London',
      });
      expect(londonOption).toBeDefined();

      const newYorkOption = activeComponent!.root.findAllByProps({
        testID: 'test-tz-select-option-America/New_York',
      });
      expect(newYorkOption.length).toBe(0);

      // Select Europe/London
      await act(async () => {
        londonOption.props.onPress();
      });

      expect(handleChange).toHaveBeenCalledWith('Europe/London');
    });

    it('enforces minimum 48dp touch targets on option items', async () => {
      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <SelectField
              testID="tz-target-select"
              label="Time zone"
              options={['UTC', 'Africa/Lagos']}
              value="UTC"
            />
          </ThemeProvider>,
        );
      });

      // Open dropdown via trigger
      const trigger = activeComponent!.root.findByProps({ testID: 'tz-target-select-trigger' });
      await act(async () => {
        trigger.props.onPress();
      });

      const option = activeComponent!.root.findByProps({ testID: 'tz-target-select-option-UTC' });
      // Evaluates style function/array and asserts minHeight >= 48
      const rawStyle =
        typeof option.props.style === 'function'
          ? option.props.style({ pressed: false })
          : option.props.style;
      const flattened = StyleSheet.flatten(rawStyle);

      expect(flattened.minHeight).toBeGreaterThanOrEqual(48);
    });
  });

  describe('8. Create Team Gradient Header, Pinned Footer & Removed Dialog', () => {
    it('renders GradientBackground without TopAppBar, right circular close X returning to /start, onPrimaryContainer subtitle, and pinned button lifting with keyboard', async () => {
      const keyboardListeners: Record<string, ((e: { endCoordinates: { height: number } }) => void)[]> = {};
      const kbSpy = jest.spyOn(Keyboard, 'addListener').mockImplementation(((
        evt: string,
        cb: (e: { endCoordinates: { height: number } }) => void,
      ) => {
        keyboardListeners[evt] = keyboardListeners[evt] ?? [];
        keyboardListeners[evt].push(cb);
        return { remove: jest.fn() } as unknown as ReturnType<typeof Keyboard.addListener>;
      }) as typeof Keyboard.addListener);

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CreateTeamScreen />
          </ThemeProvider>,
        );
      });

      expect(activeComponent!.root.findAllByType(TopAppBar)).toHaveLength(0);
      expect(activeComponent!.root.findByProps({ testID: 'gradient-background-svg' })).toBeDefined();
      expect(
        activeComponent!.root.findAllByProps({ testID: 'create-team-invite-helper' }),
      ).toHaveLength(0);
      expect(
        activeComponent!.root.findAllByProps({ testID: 'create-team-signout-button' }),
      ).toHaveLength(0);

      const subtitleNode = activeComponent!.root.findByProps({ testID: 'create-team-subtitle' });
      expect(StyleSheet.flatten(subtitleNode.props.style).color).toBe(lightColors.onPrimaryContainer);

      const nameInput = activeComponent!.root.findByProps({ testID: 'create-team-name-input' });
      const tzSelect = activeComponent!.root.findByProps({ testID: 'create-team-timezone-select' });
      expect(nameInput.props.onGradient).toBe(true);
      expect(tzSelect.props.onGradient).toBe(true);

      const footer = activeComponent!.root.findByProps({
        testID: 'create-team-keyboard-screen-footer',
      });
      const submitInFooter = footer.findByProps({ testID: 'create-team-submit-button' });
      expect(submitInFooter).toBeDefined();
      expect(StyleSheet.flatten(footer.props.style).paddingBottom).toBe(24);

      const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
      await act(async () => {
        for (const cb of keyboardListeners[showEvt] ?? []) {
          cb({ endCoordinates: { height: 280 } });
        }
      });
      expect(StyleSheet.flatten(footer.props.style).paddingBottom).toBe(296);

      const closeBtn = activeComponent!.root.findByProps({
        testID: 'create-team-close-button',
      });
      expect(closeBtn.props.accessibilityLabel).toBe('Close');
      const closeRowStyle = StyleSheet.flatten(closeBtn.parent?.props.style);
      expect(closeRowStyle.flexDirection).toBe('row');
      expect(closeRowStyle.justifyContent).toBe('flex-end');
      const closeBtnStyle = StyleSheet.flatten(closeBtn.props.style({ pressed: false }));
      expect(closeBtnStyle.width).toBe(48);
      expect(closeBtnStyle.height).toBe(48);
      expect(closeBtnStyle.backgroundColor).toBe(lightColors.cardSurface);
      expect(closeBtnStyle.borderColor).toBe(lightColors.outlineVariant);

      await act(async () => {
        closeBtn.props.onPress();
      });
      expect(mockRouter.replace).toHaveBeenCalledWith('/start');
      kbSpy.mockRestore();
    });

    it('renders RemovedFromTeamDialog cleanly alongside the Create team form', async () => {
      useRemovedNoticeStore.getState().showNotice({
        removedTeamName: 'Harbour Cafe',
        nextTeamName: null,
      });

      await act(async () => {
        activeComponent = renderer.create(
          <ThemeProvider>
            <CreateTeamScreen />
          </ThemeProvider>,
        );
      });

      const dialog = activeComponent!.root.findByProps({ testID: 'removed-from-team-dialog' });
      expect(dialog.props.open).toBe(true);
      expect(dialog.props.title).toBe('You are no longer a member of Harbour Cafe');

      const confirmBtn = activeComponent!.root.findByProps({
        testID: 'removed-from-team-dialog-confirm',
      });
      await act(async () => {
        confirmBtn.props.onPress();
      });
      expect(useRemovedNoticeStore.getState().notice).toBeNull();
      expect(
        activeComponent!.root.findAllByProps({ testID: 'removed-from-team-dialog' }),
      ).toHaveLength(0);
    });
  });
});
