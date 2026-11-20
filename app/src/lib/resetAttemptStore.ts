/**
 * ROTA — In-Memory Password Reset Attempt Store
 * Holds captured reset token in memory across screen remounts.
 * Never written to persistent storage, never logged.
 */

import { create } from 'zustand';

export interface ResetAttemptState {
  token: string | null;
  setToken: (token: string) => void;
  clearAttempt: () => void;
}

export const useResetAttemptStore = create<ResetAttemptState>((set) => ({
  token: null,
  setToken: (token: string) => set({ token }),
  clearAttempt: () => set({ token: null }),
}));

export const getResetAttemptToken = (): string | null => useResetAttemptStore.getState().token;
export const setResetAttemptToken = (token: string): void => useResetAttemptStore.getState().setToken(token);
export const clearResetAttempt = (): void => useResetAttemptStore.getState().clearAttempt();
