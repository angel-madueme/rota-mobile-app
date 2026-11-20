/**
 * ROTA — In-Memory Password Reset Attempt Store
 * Holds captured reset token and pre-flight check state across screen remounts.
 * Never written to persistent storage, never logged.
 */

import { create } from 'zustand';

export type ResetCheckStatus = 'idle' | 'checking' | 'valid' | 'invalid';

export interface ResetAttemptState {
  token: string | null;
  checkStatus: ResetCheckStatus;
  startCheck: (token: string) => void;
  setCheckStatus: (status: ResetCheckStatus) => void;
  setToken: (token: string) => void;
  clearAttempt: () => void;
}

export const useResetAttemptStore = create<ResetAttemptState>((set) => ({
  token: null,
  checkStatus: 'idle',
  startCheck: (token: string) =>
    set({
      token,
      checkStatus: 'checking',
    }),
  setCheckStatus: (checkStatus: ResetCheckStatus) => set({ checkStatus }),
  setToken: (token: string) => set({ token }),
  clearAttempt: () => set({ token: null, checkStatus: 'idle' }),
}));

export const getResetAttemptToken = (): string | null => useResetAttemptStore.getState().token;
export const getResetCheckStatus = (): ResetCheckStatus => useResetAttemptStore.getState().checkStatus;
export const setResetAttemptToken = (token: string): void => useResetAttemptStore.getState().setToken(token);
export const clearResetAttempt = (): void => useResetAttemptStore.getState().clearAttempt();
