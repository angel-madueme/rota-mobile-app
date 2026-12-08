import { describe, expect, it } from 'vitest';
import { assertLocalSeedUrl, seedDatabaseUrl } from '../scripts/activity-seed-guard.js';

describe('Phase 24 local seed guard', () => {
  it.each(['localhost', '127.0.0.1'])('allows only local PostgreSQL host %s', (host) => {
    expect(assertLocalSeedUrl('postgresql://user:fake@' + host + ':5432/local').hostname).toBe(host);
  });
  it.each(['ep-demo.neon.tech', 'NEON.TECH', 'localhost.neon.tech', 'example.com', '[::1]', '127.0.0.2'])(
    'rejects remote or unsupported host %s before connecting', (host) => {
      expect(() => assertLocalSeedUrl('postgresql://user:fake@' + host + '/local')).toThrow(/localhost|Neon/);
    },
  );
  it.each(['not-a-url', 'https://localhost/local', 'postgresql://localhost/local?host=neon.tech'])(
    'rejects malformed protocol or connection override %s', (url) => {
      expect(() => assertLocalSeedUrl(url)).toThrow();
    },
  );
  it('limits destructive commands to the three fixed throwaway database names', () => {
    expect(new URL(seedDatabaseUrl('postgresql://localhost/existing', 'rota_phase24_shard_0')).pathname)
      .toBe('/rota_phase24_shard_0');
    expect(() => seedDatabaseUrl('postgresql://localhost/existing', 'rota_global')).toThrow(/fixed throwaway/);
  });
});
