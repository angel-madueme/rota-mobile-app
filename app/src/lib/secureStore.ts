/**
 * ROTA — Secure Storage Module
 * Thin wrapper around expo-secure-store for hardware-encrypted token and user storage.
 * Enforces Rule N-10 and PRD FR-AUTH-02:
 * Tokens and session credentials strictly live in expo-secure-store, never AsyncStorage.
 */

import * as SecureStore from 'expo-secure-store';

export interface AuthUser {
  id: string;
  email: string;
}

const KEYS = {
  REFRESH_TOKEN: 'rota_auth_refresh_token',
  USER: 'rota_auth_user',
  ACCESS_TOKEN: 'rota_auth_access_token',
} as const;

export const secureStore = {
  /**
   * Retrieves the stored refresh token from encrypted storage.
   */
  async getRefreshToken(): Promise<string | null> {
    try {
      return await SecureStore.getItemAsync(KEYS.REFRESH_TOKEN);
    } catch {
      return null;
    }
  },

  /**
   * Persists the refresh token into encrypted storage.
   */
  async setRefreshToken(token: string): Promise<void> {
    await SecureStore.setItemAsync(KEYS.REFRESH_TOKEN, token);
  },

  /**
   * Deletes the refresh token from encrypted storage.
   */
  async deleteRefreshToken(): Promise<void> {
    try {
      await SecureStore.deleteItemAsync(KEYS.REFRESH_TOKEN);
    } catch {
      // Ignore deletion errors if key does not exist
    }
  },

  /**
   * Retrieves the signed-in user profile ({ id, email }) from encrypted storage.
   */
  async getUser(): Promise<AuthUser | null> {
    try {
      const raw = await SecureStore.getItemAsync(KEYS.USER);
      if (!raw) return null;
      return JSON.parse(raw) as AuthUser;
    } catch {
      return null;
    }
  },

  /**
   * Persists the user profile ({ id, email }) into encrypted storage.
   */
  async setUser(user: AuthUser): Promise<void> {
    await SecureStore.setItemAsync(KEYS.USER, JSON.stringify(user));
  },

  /**
   * Deletes the user profile from encrypted storage.
   */
  async deleteUser(): Promise<void> {
    try {
      await SecureStore.deleteItemAsync(KEYS.USER);
    } catch {
      // Ignore deletion errors if key does not exist
    }
  },

  /**
   * Optional access token persistence if configured.
   */
  async getAccessToken(): Promise<string | null> {
    try {
      return await SecureStore.getItemAsync(KEYS.ACCESS_TOKEN);
    } catch {
      return null;
    }
  },

  async setAccessToken(token: string): Promise<void> {
    await SecureStore.setItemAsync(KEYS.ACCESS_TOKEN, token);
  },

  async deleteAccessToken(): Promise<void> {
    try {
      await SecureStore.deleteItemAsync(KEYS.ACCESS_TOKEN);
    } catch {
      // Ignore deletion errors
    }
  },

  /**
   * Completely purges all stored credentials (refresh token, user, access token).
   * Called on logout, logout-all, TOKEN_REUSED, or 401 refresh failure.
   */
  async clear(): Promise<void> {
    await Promise.allSettled([
      SecureStore.deleteItemAsync(KEYS.REFRESH_TOKEN),
      SecureStore.deleteItemAsync(KEYS.USER),
      SecureStore.deleteItemAsync(KEYS.ACCESS_TOKEN),
    ]);
  },
};

