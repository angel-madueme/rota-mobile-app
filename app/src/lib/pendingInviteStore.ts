/**
 * ROTA — Pending Invite Storage & Zustand Store (Phase 16b, Decision 0040)
 * Persists pending invite data ({ token, savedAt, preview, autoAccept }) strictly in
 * expo-secure-store (never AsyncStorage) so invites survive app backgrounding / cold starts
 * across signup email verification and expired session recovery.
 * Expires locally after 7 days (matching server invite lifetime).
 * Never logs, renders, or forwards the raw token outside invite API requests.
 */

import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import { isValidTokenFormat } from './deepLinkParams';
import type { InviteRole } from './teams';
import { logger } from './logger';

export const ROTA_PENDING_INVITE_KEY = 'rota_pending_invite';
export const PENDING_INVITE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface InvitePreview {
  email: string;
  role: InviteRole;
  teamName: string;
}

interface PersistedPendingInvite {
  token: string;
  savedAt: number;
  preview: InvitePreview | null;
  autoAccept: boolean;
}

export interface PendingInviteState {
  token: string | null;
  preview: InvitePreview | null;
  savedAt: number | null;
  autoAccept: boolean;
  hydrated: boolean;

  hydrate: (now?: number) => Promise<void>;
  savePendingInvite: (token: string, now?: number) => Promise<void>;
  setPreview: (preview: InvitePreview | null) => Promise<void>;
  setAutoAccept: (autoAccept: boolean) => Promise<void>;
  clearPendingInvite: () => Promise<void>;
}

let inFlightHydrate: Promise<void> | null = null;
let storeEpoch = 0;

/**
 * Pure check for whether a pending invite timestamp has exceeded the 7-day local retention window.
 */
export function isPendingInviteExpired(
  savedAt: number | null | undefined,
  now: number = Date.now(),
): boolean {
  if (typeof savedAt !== 'number' || !Number.isFinite(savedAt)) {
    return true;
  }
  return now - savedAt > PENDING_INVITE_MAX_AGE_MS;
}

function isValidPreview(candidate: unknown): candidate is InvitePreview {
  if (!candidate || typeof candidate !== 'object') {
    return false;
  }
  const obj = candidate as Record<string, unknown>;
  return (
    typeof obj.email === 'string' &&
    obj.email.length > 0 &&
    (obj.role === 'MANAGER' || obj.role === 'STAFF') &&
    typeof obj.teamName === 'string' &&
    obj.teamName.length > 0
  );
}

async function writeToSecureStore(payload: PersistedPendingInvite): Promise<void> {
  try {
    await SecureStore.setItemAsync(ROTA_PENDING_INVITE_KEY, JSON.stringify(payload));
  } catch {
    logger.warn('Failed to persist pending invite in secure storage');
  }
}

async function deleteFromSecureStore(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(ROTA_PENDING_INVITE_KEY);
  } catch {
    // Ignore deletion errors if key is missing or store unavailable
  }
}

export const usePendingInviteStore = create<PendingInviteState>((set, get) => ({
  token: null,
  preview: null,
  savedAt: null,
  autoAccept: false,
  hydrated: false,

  async hydrate(now: number = Date.now()) {
    const current = get();
    if (current.hydrated) {
      if (current.token && isPendingInviteExpired(current.savedAt, now)) {
        await get().clearPendingInvite();
      }
      return;
    }

    if (inFlightHydrate) {
      return inFlightHydrate;
    }

    inFlightHydrate = (async () => {
      const hydrateStartEpoch = storeEpoch;
      try {
        const raw = await SecureStore.getItemAsync(ROTA_PENDING_INVITE_KEY);
        // Never overwrite newer state written (savePendingInvite / clearPendingInvite) during async read
        if (storeEpoch !== hydrateStartEpoch) {
          return;
        }

        if (!raw) {
          set({
            token: null,
            preview: null,
            savedAt: null,
            autoAccept: false,
            hydrated: true,
          });
          return;
        }

        const parsed = JSON.parse(raw) as Partial<PersistedPendingInvite>;
        if (
          !parsed ||
          typeof parsed.token !== 'string' ||
          !isValidTokenFormat(parsed.token) ||
          isPendingInviteExpired(parsed.savedAt, now)
        ) {
          await deleteFromSecureStore();
          if (storeEpoch !== hydrateStartEpoch) {
            return;
          }
          set({
            token: null,
            preview: null,
            savedAt: null,
            autoAccept: false,
            hydrated: true,
          });
          return;
        }

        set({
          token: parsed.token,
          savedAt: parsed.savedAt ?? now,
          preview: isValidPreview(parsed.preview) ? parsed.preview : null,
          autoAccept: Boolean(parsed.autoAccept),
          hydrated: true,
        });
      } catch {
        // Corrupted payload or unavailable secure store: fail safe with no pending invite
        if (storeEpoch !== hydrateStartEpoch) {
          return;
        }
        await deleteFromSecureStore();
        if (storeEpoch !== hydrateStartEpoch) {
          return;
        }
        set({
          token: null,
          preview: null,
          savedAt: null,
          autoAccept: false,
          hydrated: true,
        });
      } finally {
        inFlightHydrate = null;
      }
    })();

    return inFlightHydrate;
  },

  async savePendingInvite(token: string, now: number = Date.now()) {
    const cleanToken = token.trim();
    if (!isValidTokenFormat(cleanToken)) {
      return;
    }

    storeEpoch++;
    const nextPayload: PersistedPendingInvite = {
      token: cleanToken,
      savedAt: now,
      preview: null,
      autoAccept: false,
    };

    set({
      token: nextPayload.token,
      savedAt: nextPayload.savedAt,
      preview: null,
      autoAccept: false,
      hydrated: true,
    });

    await writeToSecureStore(nextPayload);
  },

  async setPreview(preview: InvitePreview | null) {
    storeEpoch++;
    const { token, savedAt, autoAccept } = get();
    set({ preview });
    if (!token) {
      return;
    }
    await writeToSecureStore({
      token,
      savedAt: savedAt ?? Date.now(),
      preview,
      autoAccept,
    });
  },

  async setAutoAccept(autoAccept: boolean) {
    storeEpoch++;
    const { token, savedAt, preview } = get();
    set({ autoAccept });
    if (!token) {
      return;
    }
    await writeToSecureStore({
      token,
      savedAt: savedAt ?? Date.now(),
      preview,
      autoAccept,
    });
  },

  async clearPendingInvite() {
    storeEpoch++;
    set({
      token: null,
      preview: null,
      savedAt: null,
      autoAccept: false,
      hydrated: true,
    });
    await deleteFromSecureStore();
  },
}));

export const hydratePendingInvite = (now?: number): Promise<void> =>
  usePendingInviteStore.getState().hydrate(now);

export const savePendingInvite = (token: string, now?: number): Promise<void> =>
  usePendingInviteStore.getState().savePendingInvite(token, now);

export const setPendingInvitePreview = (preview: InvitePreview | null): Promise<void> =>
  usePendingInviteStore.getState().setPreview(preview);

export const setPendingInviteAutoAccept = (autoAccept: boolean): Promise<void> =>
  usePendingInviteStore.getState().setAutoAccept(autoAccept);

export const clearPendingInvite = (): Promise<void> =>
  usePendingInviteStore.getState().clearPendingInvite();

export function hasActivePendingInvite(now: number = Date.now()): boolean {
  const { token, savedAt } = usePendingInviteStore.getState();
  return Boolean(token) && !isPendingInviteExpired(savedAt, now);
}
