/**
 * Configuration helper for the Rota mobile application.
 *
 * Reads public Expo environment variables.
 * Note: Under Rule N-03 and FR-SEC-05, only EXPO_PUBLIC_ variables are bundled into the client.
 */

/**
 * Returns true if spike / diagnostic links and test routing should be enabled.
 * Active only in local development (__DEV__ === true).
 */
export function isSpikesEnabled(): boolean {
  return typeof __DEV__ !== 'undefined' && __DEV__;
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
