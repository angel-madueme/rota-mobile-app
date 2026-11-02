/**
 * Unit tests for secureStore module.
 */

import { secureStore } from '../src/lib/secureStore';

const mockStore = new Map<string, string>();

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, val: string) => {
    mockStore.set(key, val);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockStore.delete(key);
  }),
}));

describe('secureStore Module', () => {
  beforeEach(() => {
    mockStore.clear();
    jest.clearAllMocks();
  });

  it('stores and retrieves refresh token', async () => {
    await secureStore.setRefreshToken('test_refresh_token_123');
    expect(await secureStore.getRefreshToken()).toBe('test_refresh_token_123');

    await secureStore.deleteRefreshToken();
    expect(await secureStore.getRefreshToken()).toBeNull();
  });

  it('stores and retrieves user profile JSON object', async () => {
    const user = { id: 'usr_abc123', email: 'worker@rota.test' };
    await secureStore.setUser(user);
    expect(await secureStore.getUser()).toEqual(user);

    await secureStore.deleteUser();
    expect(await secureStore.getUser()).toBeNull();
  });

  it('returns null gracefully on corrupted JSON user profile', async () => {
    mockStore.set('rota_auth_user', 'invalid-json{{{');
    expect(await secureStore.getUser()).toBeNull();
  });

  it('clears all credentials upon clear()', async () => {
    await secureStore.setRefreshToken('rt_123');
    await secureStore.setUser({ id: 'u1', email: 'u1@rota.test' });
    await secureStore.setAccessToken('at_123');

    await secureStore.clear();

    expect(await secureStore.getRefreshToken()).toBeNull();
    expect(await secureStore.getUser()).toBeNull();
    expect(await secureStore.getAccessToken()).toBeNull();
  });
});

