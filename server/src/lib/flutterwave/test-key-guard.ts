/**
 * Asserts that a Flutterwave secret key is formatted as a test mode key (starts with FLWSECK_TEST-).
 * Throws an Error if the key is missing or not a test key, preventing accidental live API calls.
 */
export function assertTestSecretKey(secretKey: string | undefined | null): asserts secretKey is string {
  if (!secretKey || !secretKey.startsWith('FLWSECK_TEST-')) {
    throw new Error(
      'Refusing to run: FLUTTERWAVE_SECRET_KEY is missing or not a test mode key (must start with FLWSECK_TEST-)'
    );
  }
}

/**
 * Checks whether a Flutterwave secret key is a test mode key.
 */
export function isTestSecretKey(secretKey: string | undefined | null): boolean {
  return typeof secretKey === 'string' && secretKey.startsWith('FLWSECK_TEST-');
}
