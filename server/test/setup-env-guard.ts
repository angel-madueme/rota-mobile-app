import { loadDotEnvIfNeeded } from '../src/config/db-env.js';
import { assertTestEnvIsLocal } from './test-env-guard.js';

// Ensure dev/test environment is loaded into process.env before validation
loadDotEnvIfNeeded();

// Enforce local-only target before any test file runs
assertTestEnvIsLocal();

// Configure test health check timeout (5000ms) to accommodate heavy parallel worker load without changing production default (3000ms)
if (!process.env.HEALTH_CHECK_TIMEOUT_MS) {
  process.env.HEALTH_CHECK_TIMEOUT_MS = '5000';
}

// Configure sensible connection pool limits (5 per client) for parallel test workers to avoid exhausting local Postgres max_connections (100)
const DB_URL_VARS = [
  'DATABASE_URL',
  'DIRECT_URL',
  'DATABASE_READ_URL',
  'SHARD_0_URL',
  'SHARD_0_DIRECT_URL',
  'SHARD_0_READ_URL',
  'SHARD_1_URL',
  'SHARD_1_DIRECT_URL',
  'SHARD_1_READ_URL',
];

for (const varName of DB_URL_VARS) {
  const val = process.env[varName];
  if (val && typeof val === 'string') {
    try {
      const parsed = new URL(val);
      parsed.searchParams.set('connection_limit', '5');
      process.env[varName] = parsed.toString();
    } catch {
      // Ignore unparseable values; handled by db client loader
    }
  }
}


