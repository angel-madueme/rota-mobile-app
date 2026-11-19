/**
 * ROTA — In-Memory Pending Email Store (Decision B)
 * Holds email in memory only for cross-screen transitions (e.g. signup -> check-email, reset -> check-email).
 * Never written to URL params, never persisted in expo-secure-store or AsyncStorage, never logged.
 */

import { create } from 'zustand';

export interface PendingEmailState {
  email: string;
  setEmail: (email: string) => void;
  clearEmail: () => void;
}

export const usePendingEmailStore = create<PendingEmailState>((set) => ({
  email: '',
  setEmail: (email: string) => set({ email: email.trim().toLowerCase() }),
  clearEmail: () => set({ email: '' }),
}));

export const getPendingEmail = (): string => usePendingEmailStore.getState().email;
export const setPendingEmail = (email: string): void => usePendingEmailStore.getState().setEmail(email);
export const clearPendingEmail = (): void => usePendingEmailStore.getState().clearEmail();
