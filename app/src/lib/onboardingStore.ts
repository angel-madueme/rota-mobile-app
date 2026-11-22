/**
 * ROTA — Onboarding Storage Store
 * Manages the client-side cold start onboarding flag in SecureStore.
 * Key: 'rota.onboarding.v1.seen'
 * Fails open (treats as unseen) on any read or write error so the user is never blocked or crashed.
 */

import * as SecureStore from 'expo-secure-store';

export const ROTA_ONBOARDING_SEEN_KEY = 'rota.onboarding.v1.seen';

/**
 * Returns whether onboarding has been seen.
 * Returns false on storage error or missing key.
 */
export async function hasSeenOnboarding(): Promise<boolean> {
  try {
    const val = await SecureStore.getItemAsync(ROTA_ONBOARDING_SEEN_KEY);
    return val === 'true';
  } catch {
    return false;
  }
}

/**
 * Marks onboarding as seen.
 * Silently catches errors so the user is never blocked.
 */
export async function setOnboardingSeen(): Promise<void> {
  try {
    await SecureStore.setItemAsync(ROTA_ONBOARDING_SEEN_KEY, 'true');
  } catch {
    // Fail silently without crashing or blocking
  }
}

/**
 * Clears the onboarding seen flag (for dev/showcase replay).
 */
export async function clearOnboardingSeen(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(ROTA_ONBOARDING_SEEN_KEY);
  } catch {
    // Fail silently without crashing
  }
}
