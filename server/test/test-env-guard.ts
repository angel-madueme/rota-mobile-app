/**
 * Safety guard to ensure automated tests never run against hosted databases or Redis.
 * Enforces that test connection URLs strictly point to localhost, 127.0.0.1, or ::1.
 */

export const PROTECTED_TEST_ENV_VARS = [
  'REDIS_URL',
  'DATABASE_URL',
  'DIRECT_URL',
  'DATABASE_READ_URL',
  'SHARD_0_URL',
  'SHARD_0_DIRECT_URL',
  'SHARD_0_READ_URL',
  'SHARD_1_URL',
  'SHARD_1_DIRECT_URL',
  'SHARD_1_READ_URL',
] as const;

export const ALLOWED_LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/**
 * Extracts only the hostname from a connection URL or host string.
 * Strips credentials, ports, paths, and query parameters.
 */
export function extractHostname(rawUrl?: string): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;

  try {
    const parsed = new URL(trimmed);
    let host = parsed.hostname;
    if (host.startsWith('[') && host.endsWith(']')) {
      host = host.slice(1, -1);
    }
    return host || undefined;
  } catch {
    try {
      const parsed = new URL(`tcp://${trimmed}`);
      let host = parsed.hostname;
      if (host.startsWith('[') && host.endsWith(']')) {
        host = host.slice(1, -1);
      }
      return host || undefined;
    } catch {
      return undefined;
    }
  }
}

/**
 * Determines whether a given hostname is a permitted local loopback host.
 */
export function isLocalHost(host?: string): boolean {
  if (!host) return true; // Missing is handled by caller
  return ALLOWED_LOCAL_HOSTS.has(host.toLowerCase());
}

export interface ValidationResult {
  valid: boolean;
  host?: string;
  message?: string;
}

/**
 * Validates that an environment variable URL points strictly to a local loopback host.
 * Never prints connection strings, passwords, or credentials in error messages.
 */
export function validateTestEnvHost(
  varName: string,
  rawUrl?: string,
): ValidationResult {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
    // Missing values handled gracefully
    return { valid: true };
  }

  const host = extractHostname(rawUrl);
  if (!host || !isLocalHost(host)) {
    const displayHost = host ?? 'unknown host';
    return {
      valid: false,
      host: displayHost,
      message: `Security Guard: ${varName} points to non-local host "${displayHost}". Tests are only allowed to run against localhost, 127.0.0.1, or ::1 to protect hosted databases and Redis.`,
    };
  }

  return { valid: true, host };
}

/**
 * Validates all protected test environment variables and any variable ending in _READ_URL.
 * Throws an Error if any variable points to a remote host.
 */
export function assertTestEnvIsLocal(
  env: Record<string, string | undefined> = process.env,
): void {
  const varsToCheck = new Set<string>(PROTECTED_TEST_ENV_VARS);

  // Dynamically check every *_READ_URL variable present in the environment
  for (const key of Object.keys(env)) {
    if (key.endsWith('_READ_URL')) {
      varsToCheck.add(key);
    }
  }

  for (const varName of varsToCheck) {
    const rawVal = env[varName];
    const result = validateTestEnvHost(varName, rawVal);
    if (!result.valid) {
      throw new Error(result.message);
    }
  }
}
