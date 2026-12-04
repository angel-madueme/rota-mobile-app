/**
 * ROTA — Removed-From-Team Notice Store (Phase 18a follow-up, Decision 0045)
 * In-memory Zustand store holding at most one pending removal notice so it survives
 * route transitions (/home/* <-> /create-team) and TeamScreenContent remounts.
 */

import { create } from 'zustand';
import { useAuthStore } from './authStore';

export interface RemovedFromTeamNotice {
  removedTeamName: string;
  nextTeamName: string | null;
}

export interface ConfirmedActiveTeam {
  userId: string;
  teamId: string;
  teamName: string;
}

export interface RemovedNoticeState {
  notice: RemovedFromTeamNotice | null;
  confirmedTeam: ConfirmedActiveTeam | null;
  team404CheckInFlight: boolean;
  showNotice: (notice: RemovedFromTeamNotice) => void;
  dismissNotice: () => void;
  setConfirmedTeam: (entry: ConfirmedActiveTeam | null) => void;
  clearConfirmedTeamIfId: (teamId: string) => void;
  setTeam404CheckInFlight: (inFlight: boolean) => void;
  resetAll: () => void;
}

export const useRemovedNoticeStore = create<RemovedNoticeState>((set) => ({
  notice: null,
  confirmedTeam: null,
  team404CheckInFlight: false,

  showNotice(notice) {
    set({ notice });
  },

  dismissNotice() {
    set({ notice: null });
  },

  setConfirmedTeam(confirmedTeam) {
    set({ confirmedTeam });
  },

  clearConfirmedTeamIfId(teamId) {
    set((state) =>
      state.confirmedTeam?.teamId === teamId ? { confirmedTeam: null } : state,
    );
  },

  setTeam404CheckInFlight(team404CheckInFlight) {
    set({ team404CheckInFlight });
  },

  resetAll() {
    set({
      notice: null,
      confirmedTeam: null,
      team404CheckInFlight: false,
    });
  },
}));

export const showRemovedFromTeamNotice = (notice: RemovedFromTeamNotice): void =>
  useRemovedNoticeStore.getState().showNotice(notice);

export const dismissRemovedFromTeamNotice = (): void =>
  useRemovedNoticeStore.getState().dismissNotice();

export const resetRemovedNoticeStore = (): void =>
  useRemovedNoticeStore.getState().resetAll();

// Clear pending removal notice & confirmed-team cache whenever auth signs out.
useAuthStore.subscribe((state, prevState) => {
  if (state.status === 'signedOut' && prevState.status !== 'signedOut') {
    useRemovedNoticeStore.getState().resetAll();
  }
});
