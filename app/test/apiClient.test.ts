/**
 * Unit tests for apiClient module.
 * Mocked fetch and secureStore; no live server calls.
 */

import {
  apiClient,
  setAccessTokenGetter,
  setAccessTokenSetter,
  setSessionTerminator,
  invalidateInFlightRefresh,
} from '../src/lib/apiClient';
import { secureStore } from '../src/lib/secureStore';
import { queryClient } from '../src/lib/queryClient';

// In-memory mock store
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

describe('apiClient Module', () => {
  let mockFetch: jest.Mock;
  let inMemoryAccessToken: string | null = null;
  let sessionTerminated = false;

  beforeAll(() => {
    process.env.EXPO_PUBLIC_API_URL = 'https://api.rota.test';
  });

  beforeEach(() => {
    mockSecureStorage.clear();
    queryClient.clear();
    inMemoryAccessToken = 'valid_initial_access_token';
    sessionTerminated = false;
    invalidateInFlightRefresh();

    setAccessTokenGetter(() => inMemoryAccessToken);
    setAccessTokenSetter((token) => {
      inMemoryAccessToken = token;
    });
    setSessionTerminator(() => {
      sessionTerminated = true;
      inMemoryAccessToken = null;
    });

    mockFetch = jest.fn();
    global.fetch = mockFetch;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('unwraps success envelope { data } correctly', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ 'Content-Type': 'application/json', 'X-Request-Id': 'req_1' }),
      json: async () => ({ data: { id: 'team_1', name: 'Kitchen Crew' } }),
    });

    const result = await apiClient.get<{ id: string; name: string }>('/api/v1/teams/team_1');
    expect(result).toEqual({ id: 'team_1', name: 'Kitchen Crew' });
  });

  it('branches on HTTP status: 503 surfaces as temporary service unavailable', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
      headers: new Headers({ 'Content-Type': 'application/json', 'X-Request-Id': 'req_503' }),
      json: async () => ({ error: { code: 'INTERNAL', message: 'Service temporarily unavailable' } }),
    });

    await expect(apiClient.get('/api/v1/shifts')).rejects.toMatchObject({
      name: 'ApiError',
      code: 'INTERNAL',
      status: 503,
      message: 'Service temporarily unavailable',
    });
  });

  it('branches on HTTP status: 500 surfaces as internal server error', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      headers: new Headers({ 'Content-Type': 'application/json', 'X-Request-Id': 'req_500' }),
      json: async () => ({ error: { code: 'INTERNAL', message: 'Unhandled database exception' } }),
    });

    await expect(apiClient.get('/api/v1/shifts')).rejects.toMatchObject({
      name: 'ApiError',
      code: 'INTERNAL',
      status: 500,
    });
  });

  it('reads Retry-After on 429 RATE_LIMITED', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 429,
      headers: new Headers({
        'Content-Type': 'application/json',
        'Retry-After': '45',
        'X-Request-Id': 'req_rate_limit',
      }),
      json: async () => ({ error: { code: 'RATE_LIMITED', message: 'Too many requests' } }),
    });

    await expect(apiClient.get('/api/v1/teams')).rejects.toMatchObject({
      name: 'ApiError',
      code: 'RATE_LIMITED',
      status: 429,
      retryAfter: 45,
    });
  });

  it('does NOT trigger refresh on auth route 401 (e.g. /auth/login)', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      headers: new Headers({ 'Content-Type': 'application/json' }),
      json: async () => ({ error: { code: 'UNAUTHENTICATED', message: 'Email or password is incorrect' } }),
    });

    await expect(
      apiClient.post('/api/v1/auth/login', { email: 'a@b.com', password: 'password123' })
    ).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });

    // Exactly 1 fetch call: no refresh attempted
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('serializes refresh: 3 parallel requests getting 401 cause exactly 1 refresh call and retry once', async () => {
    await secureStore.setRefreshToken('valid_stored_refresh_token');

    let refreshCallCount = 0;

    mockFetch.mockImplementation(async (url: string) => {
      if (url.includes('/auth/refresh')) {
        refreshCallCount++;
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'Content-Type': 'application/json', 'X-Request-Id': 'req_refresh' }),
          json: async () => ({
            data: {
              accessToken: 'newly_minted_access_token',
              refreshToken: 'rotated_new_refresh_token',
            },
          }),
        };
      }

      // Initial protected calls return 401; retried calls with new token succeed
      const authHeader = (mockFetch.mock.calls[mockFetch.mock.calls.length - 1][1] as RequestInit)
        ?.headers as Record<string, string>;

      if (authHeader?.Authorization === 'Bearer newly_minted_access_token') {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'Content-Type': 'application/json' }),
          json: async () => ({ data: { success: true } }),
        };
      }

      return {
        ok: false,
        status: 401,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ error: { code: 'UNAUTHENTICATED', message: 'Expired access token' } }),
      };
    });

    // Fire 3 parallel requests
    const [res1, res2, res3] = await Promise.all([
      apiClient.get('/api/v1/shifts/1'),
      apiClient.get('/api/v1/shifts/2'),
      apiClient.get('/api/v1/shifts/3'),
    ]);

    expect(res1).toEqual({ success: true });
    expect(res2).toEqual({ success: true });
    expect(res3).toEqual({ success: true });

    // Assert exactly 1 refresh call was made
    expect(refreshCallCount).toBe(1);

    // Stored refresh token rotated
    expect(await secureStore.getRefreshToken()).toBe('rotated_new_refresh_token');
    expect(inMemoryAccessToken).toBe('newly_minted_access_token');
  });

  it('TOKEN_REUSED on refresh wipes secure store, auth state, and query cache', async () => {
    await secureStore.setRefreshToken('stolen_reused_token');
    await secureStore.setUser({ id: 'u1', email: 'u1@test.com' });
    queryClient.setQueryData(['test_key'], { data: 123 });

    mockFetch.mockImplementation(async (url: string) => {
      if (url.includes('/auth/refresh')) {
        return {
          ok: false,
          status: 401,
          headers: new Headers({ 'Content-Type': 'application/json' }),
          json: async () => ({ error: { code: 'TOKEN_REUSED', message: 'Token has already been used' } }),
        };
      }
      return {
        ok: false,
        status: 401,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ error: { code: 'UNAUTHENTICATED', message: 'Invalid token' } }),
      };
    });

    await expect(apiClient.get('/api/v1/protected')).rejects.toMatchObject({
      status: 401,
      code: 'TOKEN_REUSED',
    });

    expect(await secureStore.getRefreshToken()).toBeNull();
    expect(await secureStore.getUser()).toBeNull();
    expect(sessionTerminated).toBe(true);
    expect(queryClient.getQueryData(['test_key'])).toBeUndefined();
  });

  it('a plain 401 UNAUTHENTICATED on refresh wipes secure store, auth state and query cache', async () => {
    await secureStore.setRefreshToken('expired_refresh_token');
    await secureStore.setUser({ id: 'u1', email: 'u1@test.com' });
    queryClient.setQueryData(['cached_shifts'], { shifts: ['s1'] });

    mockFetch.mockImplementation(async (url: string) => {
      if (url.includes('/auth/refresh')) {
        return {
          ok: false,
          status: 401,
          headers: new Headers({ 'Content-Type': 'application/json' }),
          json: async () => ({ error: { code: 'UNAUTHENTICATED', message: 'Session expired or revoked' } }),
        };
      }
      return {
        ok: false,
        status: 401,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ error: { code: 'UNAUTHENTICATED', message: 'Access token expired' } }),
      };
    });

    await expect(apiClient.get('/api/v1/shifts')).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
    });

    expect(await secureStore.getRefreshToken()).toBeNull();
    expect(await secureStore.getUser()).toBeNull();
    expect(sessionTerminated).toBe(true);
    expect(queryClient.getQueryData(['cached_shifts'])).toBeUndefined();
  });

  it('a 429, 500 and 503 on refresh each leave everything intact', async () => {
    const errorStatuses = [
      { status: 429, code: 'RATE_LIMITED', message: 'Too many requests' },
      { status: 500, code: 'INTERNAL', message: 'Internal server error' },
      { status: 503, code: 'INTERNAL', message: 'Service temporarily unavailable' },
    ];

    for (const { status, code, message } of errorStatuses) {
      await secureStore.setRefreshToken('valid_offline_refresh_token');
      await secureStore.setUser({ id: 'u_offline', email: 'offline@example.com' });
      queryClient.setQueryData(['cached_shifts'], { shifts: ['s1', 's2'] });
      sessionTerminated = false;
      invalidateInFlightRefresh();

      mockFetch.mockImplementation(async (url: string) => {
        if (url.includes('/auth/refresh')) {
          return {
            ok: false,
            status,
            headers: new Headers({
              'Content-Type': 'application/json',
              ...(status === 429 ? { 'Retry-After': '30' } : {}),
            }),
            json: async () => ({ error: { code, message } }),
          };
        }
        return {
          ok: false,
          status: 401,
          headers: new Headers({ 'Content-Type': 'application/json' }),
          json: async () => ({ error: { code: 'UNAUTHENTICATED', message: 'Access token expired' } }),
        };
      });

      await expect(apiClient.get('/api/v1/shifts')).rejects.toMatchObject({
        status,
        code,
      });

      // Secure storage, query cache, and auth session must stay completely intact
      expect(await secureStore.getRefreshToken()).toBe('valid_offline_refresh_token');
      expect(await secureStore.getUser()).toEqual({ id: 'u_offline', email: 'offline@example.com' });
      expect(queryClient.getQueryData(['cached_shifts'])).toEqual({ shifts: ['s1', 's2'] });
      expect(sessionTerminated).toBe(false);
    }
  });

  it('a network error on refresh does NOT wipe secure store or query cache', async () => {
    await secureStore.setRefreshToken('my_offline_refresh_token');
    await secureStore.setUser({ id: 'u1', email: 'u1@test.com' });
    queryClient.setQueryData(['offline_data'], { items: ['shift1'] });

    mockFetch.mockImplementation(async (url: string) => {
      if (url.includes('/auth/refresh')) {
        throw new TypeError('Network request failed');
      }
      return {
        ok: false,
        status: 401,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ error: { code: 'UNAUTHENTICATED', message: 'Token expired' } }),
      };
    });

    await expect(apiClient.get('/api/v1/shifts')).rejects.toThrow('Network request failed');

    // Secure storage and query cache must be intact for offline operation
    expect(await secureStore.getRefreshToken()).toBe('my_offline_refresh_token');
    expect(await secureStore.getUser()).toEqual({ id: 'u1', email: 'u1@test.com' });
    expect(queryClient.getQueryData(['offline_data'])).toEqual({ items: ['shift1'] });
    expect(sessionTerminated).toBe(false);
  });

  it('discards refresh result if logout happened while refresh was in flight', async () => {
    await secureStore.setRefreshToken('token_before_logout');

    let refreshStartedResolve!: () => void;
    const refreshStartedPromise = new Promise<void>((resolve) => {
      refreshStartedResolve = resolve;
    });

    let resolveRefreshFetch!: (val: any) => void;
    const refreshFetchPromise = new Promise((resolve) => {
      resolveRefreshFetch = resolve;
    });

    mockFetch.mockImplementation(async (url: string) => {
      if (url.includes('/auth/refresh')) {
        refreshStartedResolve();
        return refreshFetchPromise;
      }
      return {
        ok: false,
        status: 401,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: async () => ({ error: { code: 'UNAUTHENTICATED', message: 'Expired' } }),
      };
    });

    // Start a request that initiates refresh
    const pendingRequest = apiClient.get('/api/v1/shifts');

    // Wait until refresh has actually started
    await refreshStartedPromise;

    // User logs out while refresh is in flight
    invalidateInFlightRefresh();
    inMemoryAccessToken = null;

    // Now refresh finally returns 200 OK from server
    resolveRefreshFetch({
      ok: true,
      status: 200,
      headers: new Headers({ 'Content-Type': 'application/json' }),
      json: async () => ({
        data: {
          accessToken: 'late_access_token',
          refreshToken: 'late_refresh_token',
        },
      }),
    });

    await expect(pendingRequest).rejects.toThrow('Refresh discarded due to logout');

    // The late tokens must NOT be stored
    expect(inMemoryAccessToken).not.toBe('late_access_token');
    expect(inMemoryAccessToken).toBeNull();
    expect(await secureStore.getRefreshToken()).not.toBe('late_refresh_token');
    expect(await secureStore.getRefreshToken()).toBe('token_before_logout');
  });
});
