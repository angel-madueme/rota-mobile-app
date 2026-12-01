/**
 * ROTA — Cross-Screen Toast Store (Zustand)
 * Holds a single queued snackbar message across route transitions (PRD §14.4).
 */

import { create } from 'zustand';

export interface ToastState {
  message: string | null;
  showToast: (message: string) => void;
  consumeToast: () => string | null;
  clearToast: () => void;
}

export const useToastStore = create<ToastState>((set, get) => ({
  message: null,

  showToast(message: string) {
    set({ message });
  },

  consumeToast() {
    const current = get().message;
    if (current !== null) {
      set({ message: null });
    }
    return current;
  },

  clearToast() {
    set({ message: null });
  },
}));

export const showToast = (message: string): void =>
  useToastStore.getState().showToast(message);

export const clearToast = (): void => useToastStore.getState().clearToast();
