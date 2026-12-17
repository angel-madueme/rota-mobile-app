/**
 * Unit tests for authStore (Zustand).
 * Tests bootstrap, setSession, logout, logoutAll, and cache/storage clearing.
 */

import { useAuthStore } from '../src/lib/authStore';
import { secureStore } from '../src/lib/secureStore';
import { queryClient } from '../src/lib/queryClient';
import { setPendingEmail, getPendingEmail } from '../src/lib/pendingEmailStore';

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

describe('authStore Module', () => {
  let mockFetch: jest.Mock;

  beforeAll(() => {
    process.env.EXPO_PUBLIC_API_URL = 'https://api.rota.test';
  });

  beforeEach(async () => {
    mockSecureStorage.clear();
    queryClient.clear();
    useAuthStore.setState({
      status: 'loading',
      user: null,
      accessToken: null,
    });

    mockFetch = jest.fn();
    global.fetch = mockFetch;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('bootstrap sets status signedOut when secure store is empty', async () => {
    await useAuthStore.getState().bootstrap();

    const state = useAuthStore.getState();
    expect(state.status).toBe('signedOut');
    expect(state.user).toBeNull();
    expect(state.accessToken).toBeNull();
  });

  it('bootstrap sets status signedIn when valid refresh token and user exist in secure store', async () => {
    await secureStore.setRefreshToken('stored_rt_123');
    await secureStore.setUser({ id: 'usr_1', email: 'worker@rota.test' });

    await useAuthStore.getState().bootstrap();

    const state = useAuthStore.getState();
    expect(state.status).toBe('signedIn');
    expect(state.user).toEqual({ id: 'usr_1', email: 'worker@rota.test' });
    expect(state.accessToken).toBeNull(); // Access token is loaded into memory on first call
    expect(state.needsFirstRunCheck).toBe(true);
    expect(state.firstRunCheckSource).toBe('cold_start');
  });

  it('setSession stores refresh token and user in secure store and updates memory state', async () => {
    const user = { id: 'usr_2', email: 'owner@rota.test' };
    await useAuthStore.getState().setSession({
      accessToken: 'jwt_access_123',
      refreshToken: 'rt_refresh_456',
      user,
    });

    const state = useAuthStore.getState();
    expect(state.status).toBe('signedIn');
    expect(state.user).toEqual(user);
    expect(state.accessToken).toBe('jwt_access_123');
    expect(state.needsFirstRunCheck).toBe(true);
    expect(state.firstRunCheckSource).toBe('sign_in');

    expect(await secureStore.getRefreshToken()).toBe('rt_refresh_456');
    expect(await secureStore.getUser()).toEqual(user);
  });

  it('logout calls POST /auth/logout best effort and clears everything locally', async () => {
    await secureStore.setRefreshToken('rt_active');
    await secureStore.setUser({ id: 'u1', email: 'u1@rota.test' });
    queryClient.setQueryData(['shifts'], ['shiftA']);

    useAuthStore.setState({
      status: 'signedIn',
      user: { id: 'u1', email: 'u1@rota.test' },
      accessToken: 'jwt_to_revoke',
    });

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ 'Content-Type': 'application/json' }),
      json: async () => ({ data: { message: 'Logged out' } }),
    });

    await useAuthStore.getState().logout();

    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/auth/logout'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer jwt_to_revoke',
        }),
      })
    );

    // State, secureStore, and query cache must all be wiped
    const state = useAuthStore.getState();
    expect(state.status).toBe('signedOut');
    expect(state.user).toBeNull();
    expect(state.accessToken).toBeNull();

    expect(await secureStore.getRefreshToken()).toBeNull();
    expect(await secureStore.getUser()).toBeNull();
    expect(queryClient.getQueryData(['shifts'])).toBeUndefined();
  });

  it('logout clears everything locally even when remote logout call fails (500)', async () => {
    await secureStore.setRefreshToken('rt_active');
    await secureStore.setUser({ id: 'u1', email: 'u1@rota.test' });
    queryClient.setQueryData(['shifts'], ['shiftA']);

    useAuthStore.setState({
      status: 'signedIn',
      user: { id: 'u1', email: 'u1@rota.test' },
      accessToken: 'jwt_to_revoke',
    });

    mockFetch.mockRejectedValueOnce(new Error('Network offline'));

    await useAuthStore.getState().logout();

    // Local wipe must still succeed
    const state = useAuthStore.getState();
    expect(state.status).toBe('signedOut');
    expect(state.user).toBeNull();
    expect(state.accessToken).toBeNull();

    expect(await secureStore.getRefreshToken()).toBeNull();
    expect(await secureStore.getUser()).toBeNull();
    expect(queryClient.getQueryData(['shifts'])).toBeUndefined();
  });

  it('logoutAll calls POST /auth/logout-all best effort and clears everything locally', async () => {
    await secureStore.setRefreshToken('rt_active_all');
    await secureStore.setUser({ id: 'u1', email: 'u1@rota.test' });
    queryClient.setQueryData(['cached_team'], { id: 't1' });

    useAuthStore.setState({
      status: 'signedIn',
      user: { id: 'u1', email: 'u1@rota.test' },
      accessToken: 'jwt_logout_all',
    });

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ 'Content-Type': 'application/json' }),
      json: async () => ({ data: { message: 'Logged out of all devices' } }),
    });

    await useAuthStore.getState().logoutAll();

    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/auth/logout-all'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer jwt_logout_all',
        }),
      })
    );

    const state = useAuthStore.getState();
    expect(state.status).toBe('signedOut');
    expect(state.user).toBeNull();
    expect(state.accessToken).toBeNull();

    expect(await secureStore.getRefreshToken()).toBeNull();
    expect(await secureStore.getUser()).toBeNull();
    expect(queryClient.getQueryData(['cached_team'])).toBeUndefined();
  });

  it('clearSessionLocally clears pendingEmailStore', async () => {
    setPendingEmail('pending@rota.test');
    expect(getPendingEmail()).toBe('pending@rota.test');

    await useAuthStore.getState().clearSessionLocally();

    expect(getPendingEmail()).toBe('');
  });

  it('clearSessionLocally clears query client cache', async () => {
    queryClient.setQueryData(['sensitive_data'], { secret: 'abc' });
    expect(queryClient.getQueryData(['sensitive_data'])).toEqual({ secret: 'abc' });

    await useAuthStore.getState().clearSessionLocally();

    expect(queryClient.getQueryData(['sensitive_data'])).toBeUndefined();
  });

  it('logout clears pendingEmailStore', async () => {
    setPendingEmail('pending@rota.test');
    expect(getPendingEmail()).toBe('pending@rota.test');

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ 'Content-Type': 'application/json' }),
      json: async () => ({ data: { message: 'Logged out' } }),
    });

    await useAuthStore.getState().logout();

    expect(getPendingEmail()).toBe('');
  });

  it('logoutAll clears pendingEmailStore', async () => {
    setPendingEmail('pending@rota.test');
    expect(getPendingEmail()).toBe('pending@rota.test');

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ 'Content-Type': 'application/json' }),
      json: async () => ({ data: { message: 'Logged out of all devices' } }),
    });

    await useAuthStore.getState().logoutAll();

    expect(getPendingEmail()).toBe('');
  });
});

