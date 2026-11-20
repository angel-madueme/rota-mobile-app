/**
 * ROTA — In-Memory Magic Link Redemption Attempt Store
 * Tracks active magic link redemption attempts across screen remounts.
 * Never written to persistent storage, never logged.
 */

import { create } from 'zustand';

export type MagicPhase = 'idle' | 'redeeming' | 'success' | 'invalid' | 'error';

export interface MagicErrorState {
  status?: number;
  title: string;
  message: string;
}

export interface MagicAttemptState {
  token: string | null;
  phase: MagicPhase;
  errorState: MagicErrorState | null;
  startAttempt: (token: string) => void;
  setInvalid: () => void;
  setError: (error: MagicErrorState) => void;
  setSuccess: () => void;
  clearAttempt: () => void;
}

export const useMagicAttemptStore = create<MagicAttemptState>((set) => ({
  token: null,
  phase: 'idle',
  errorState: null,
  startAttempt: (token: string) =>
    set({
      token,
      phase: 'redeeming',
      errorState: null,
    }),
  setInvalid: () =>
    set({
      phase: 'invalid',
      errorState: null,
    }),
  setError: (errorState: MagicErrorState) =>
    set({
      phase: 'error',
      errorState,
    }),
  setSuccess: () =>
    set({
      phase: 'success',
      errorState: null,
    }),
  clearAttempt: () =>
    set({
      token: null,
      phase: 'idle',
      errorState: null,
    }),
}));

export const getMagicAttempt = (): MagicAttemptState => useMagicAttemptStore.getState();
export const startMagicAttempt = (token: string): void => useMagicAttemptStore.getState().startAttempt(token);
export const clearMagicAttempt = (): void => useMagicAttemptStore.getState().clearAttempt();
