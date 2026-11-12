/**
 * Configuration helper for the Rota mobile application.
 *
 * Reads public Expo environment variables.
 * Note: Under Rule N-03 and FR-SEC-05, only EXPO_PUBLIC_ variables are bundled into the client.
 */

/**
 * Returns true if spike / diagnostic links and test routing should be enabled.
 * Active in local development (__DEV__ === true) or when EXPO_PUBLIC_ENABLE_SPIKES === 'true'.
 */
export function isSpikesEnabled(): boolean {
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    return true;
  }
  return process.env.EXPO_PUBLIC_ENABLE_SPIKES === 'true';
}

/**
 * Returns the backend API base URL for mobile requests.
 */
export function getApiBaseUrl(): string {
  const url = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (!url) {
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      throw new Error(
        'EXPO_PUBLIC_API_URL is not set. Copy app/.env.example to app/.env and set it.'
      );
    }
    return '';
  }
  return url;
}
