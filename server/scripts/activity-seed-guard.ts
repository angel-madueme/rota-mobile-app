export const ACTIVITY_SEED_DATABASES = [
  'rota_phase24_global', 'rota_phase24_shard_0', 'rota_phase24_shard_1',
] as const;

export function assertLocalSeedUrl(raw: string): URL {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error('Seed database URL is invalid'); }
  const host = url.hostname.toLowerCase();
  if (host.includes('neon.tech') || !['localhost', '127.0.0.1'].includes(host) ||
      !['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('Seed requires a PostgreSQL host of localhost or 127.0.0.1; Neon is forbidden');
  }
  // Prevent libpq-style connection overrides hidden in a query parameter.
  for (const key of url.searchParams.keys()) {
    if (!['schema', 'connection_limit', 'connect_timeout', 'pool_timeout', 'sslmode'].includes(key)) {
      throw new Error('Seed database URL contains an unsupported connection option');
    }
  }
  return url;
}

export function seedDatabaseUrl(raw: string, database: string): string {
  if (!(ACTIVITY_SEED_DATABASES as readonly string[]).includes(database)) {
    throw new Error('Seed may only target its fixed throwaway database names');
  }
  const url = assertLocalSeedUrl(raw);
  url.pathname = '/' + database;
  return url.toString();
}
