/**
 * ROTA — Auth Store (Zustand)
 * Manages client authentication state: loading, signedOut, signedIn.
 * Keeps short-lived accessToken in memory, persists refreshToken and user in expo-secure-store.
 * Wipes secureStore, authStore, and TanStack QueryClient cache on session termination.
 */

import { create } from 'zustand';
import { AuthUser, secureStore } from './secureStore';
import { clearQueryClient } from './queryClient';
import { clearPendingEmail } from './pendingEmailStore';
import { clearPendingInvite } from './pendingInviteStore';
import { clearToast } from './toastStore';
import {
  apiClient,
  invalidateInFlightRefresh,
  setAccessTokenGetter,
  setAccessTokenSetter,
  setSessionTerminator,
} from './apiClient';
import { logger } from './logger';

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

export interface LogoutOptions {
  /** Keeps the pending invite when switching accounts from the wrong-account screen. */
  preservePendingInvite?: boolean;
}

export interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  accessToken: string | null;
  activeTeamId: string | null;
  teamSwitchEpoch: number;

  bootstrap: () => Promise<void>;
  setSession: (session: {
    accessToken: string;
    refreshToken: string;
    user: AuthUser;
  }) => Promise<void>;
  setAccessToken: (token: string) => void;
  setActiveTeamId: (teamId: string | null) => void;
  logout: (options?: LogoutOptions) => Promise<void>;
  logoutAll: (options?: LogoutOptions) => Promise<void>;
  clearSessionLocally: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'loading',
  user: null,
  accessToken: null,
  activeTeamId: null,
  teamSwitchEpoch: 0,

  setActiveTeamId(activeTeamId: string | null) {
    set((state) => ({
      activeTeamId,
      teamSwitchEpoch:
        state.activeTeamId !== activeTeamId
          ? state.teamSwitchEpoch + 1
          : state.teamSwitchEpoch,
    }));
  },

  async bootstrap() {
    set({ status: 'loading' });
    try {
      const [refreshToken, user] = await Promise.all([
        secureStore.getRefreshToken(),
        secureStore.getUser(),
      ]);

      if (refreshToken && user) {
        set({
          status: 'signedIn',
          user,
          accessToken: null, // Short-lived access token is refreshed on first API call
        });
      } else {
        set({
          status: 'signedOut',
          user: null,
          accessToken: null,
        });
      }
    } catch (error) {
      logger.error('Failed to bootstrap auth store from secure store', error);
      set({
        status: 'signedOut',
        user: null,
        accessToken: null,
      });
    }
  },

  async setSession({ accessToken, refreshToken, user }) {
    await Promise.all([
      secureStore.setRefreshToken(refreshToken),
      secureStore.setUser(user),
    ]);

    set({
      status: 'signedIn',
      user,
      accessToken,
    });
  },

  setAccessToken(accessToken: string) {
    set({ accessToken });
  },

  async logout(options?: LogoutOptions) {
    invalidateInFlightRefresh();
    const currentToken = get().accessToken;

    // Best-effort remote logout call with current bearer token
    if (currentToken) {
      try {
        await apiClient.post(
          '/api/v1/auth/logout',
          {},
          {
            skipAuth: true,
            headers: {
              Authorization: `Bearer ${currentToken}`,
            },
          }
        );
      } catch (err) {
        // Log without sensitive values; local wipe proceeds regardless
        logger.warn('Remote logout call failed, proceeding with local wipe', err);
      }
    }

    if (!options?.preservePendingInvite) {
      await clearPendingInvite();
    }
    await get().clearSessionLocally();
  },

  async logoutAll(options?: LogoutOptions) {
    invalidateInFlightRefresh();
    const currentToken = get().accessToken;

    // Best-effort remote logout-all call with current bearer token
    if (currentToken) {
      try {
        await apiClient.post(
          '/api/v1/auth/logout-all',
          {},
          {
            skipAuth: true,
            headers: {
              Authorization: `Bearer ${currentToken}`,
            },
          }
        );
      } catch (err) {
        logger.warn('Remote logout-all call failed, proceeding with local wipe', err);
      }
    }

    if (!options?.preservePendingInvite) {
      await clearPendingInvite();
    }
    await get().clearSessionLocally();
  },

  async clearSessionLocally() {
    invalidateInFlightRefresh();
    await secureStore.clear();
    clearQueryClient();
    clearPendingEmail();
    clearToast();
    set((state) => ({
      status: 'signedOut',
      user: null,
      accessToken: null,
      activeTeamId: null,
      teamSwitchEpoch: state.teamSwitchEpoch + 1,
    }));
  },
}));

// Wire apiClient to useAuthStore
setAccessTokenGetter(() => useAuthStore.getState().accessToken);
setAccessTokenSetter((token: string) => useAuthStore.getState().setAccessToken(token));
setSessionTerminator(() => useAuthStore.getState().clearSessionLocally());

