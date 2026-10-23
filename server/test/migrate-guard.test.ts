import { describe, it, expect } from 'vitest';
import {
  parseDirectUrlTarget,
  formatTargetSummary,
  checkDistinctTargets,
  shouldAutoApprove,
  type DatabaseTarget,
} from '../src/scripts/migrate-guard.js';

describe('Migration Pre-Flight Guard Helpers', () => {
  const fakePassword = 'SuperSecretNeonPassword999!';
  const fakeUser = 'neon_admin_user';
  const fakeQuery = 'sslmode=require&connect_timeout=10';

  describe('parseDirectUrlTarget', () => {
    it('extracts host and database name from full connection URL', () => {
      const url = `postgresql://${fakeUser}:${fakePassword}@ep-cool-fog-123456.us-east-2.aws.neon.tech:5432/rota_global?${fakeQuery}`;
      const result = parseDirectUrlTarget(url);
      expect(result.host).toBe('ep-cool-fog-123456.us-east-2.aws.neon.tech:5432');
      expect(result.database).toBe('rota_global');
    });

    it('extracts host and database name without port or query', () => {
      const url = 'postgresql://localhost/rota_shard_0';
      const result = parseDirectUrlTarget(url);
      expect(result.host).toBe('localhost');
      expect(result.database).toBe('rota_shard_0');
    });

    it('throws when URL is malformed or missing database path', () => {
      expect(() => parseDirectUrlTarget('not-a-valid-url')).toThrowError(/Failed to parse database direct URL/);
      expect(() => parseDirectUrlTarget('postgresql://localhost/')).toThrowError(/Failed to parse database direct URL/);
    });
  });

  describe('formatTargetSummary (Sensitive Data Masking)', () => {
    it('formats display output with host and database only', () => {
      const url = `postgresql://${fakeUser}:${fakePassword}@ep-cool-fog-123456.us-east-2.aws.neon.tech:5432/rota_global?${fakeQuery}`;
      const target: DatabaseTarget = {
        name: 'Global Database',
        ...parseDirectUrlTarget(url),
      };

      const formatted = formatTargetSummary(target);

      expect(formatted).toBe('  - Global Database: host="ep-cool-fog-123456.us-east-2.aws.neon.tech:5432", database="rota_global"');

      // Strict privacy assertions: verify password, username, query string never appear
      expect(formatted).not.toContain(fakePassword);
      expect(formatted).not.toContain(fakeUser);
      expect(formatted).not.toContain(fakeQuery);
      expect(formatted).not.toContain('sslmode');
      expect(formatted).not.toContain('@');
    });
  });

  describe('checkDistinctTargets (Collision Prevention)', () => {
    it('passes when all three databases are distinct on the same host', () => {
      const targets: DatabaseTarget[] = [
        { name: 'Global Database', host: 'ep-xyz.neon.tech', database: 'rota_global' },
        { name: 'Shard 0 Database', host: 'ep-xyz.neon.tech', database: 'rota_shard_0' },
        { name: 'Shard 1 Database', host: 'ep-xyz.neon.tech', database: 'rota_shard_1' },
      ];

      expect(() => checkDistinctTargets(targets)).not.toThrow();
    });

    it('passes when databases have identical names on different hosts', () => {
      const targets: DatabaseTarget[] = [
        { name: 'Global Database', host: 'host-a.neon.tech', database: 'rota_db' },
        { name: 'Shard 0 Database', host: 'host-b.neon.tech', database: 'rota_db' },
        { name: 'Shard 1 Database', host: 'host-c.neon.tech', database: 'rota_db' },
      ];

      expect(() => checkDistinctTargets(targets)).not.toThrow();
    });

    it('aborts when Global and Shard 0 target the same host and database', () => {
      const targets: DatabaseTarget[] = [
        { name: 'Global Database', host: 'ep-xyz.neon.tech', database: 'rota_global' },
        { name: 'Shard 0 Database', host: 'ep-xyz.neon.tech', database: 'rota_global' },
        { name: 'Shard 1 Database', host: 'ep-xyz.neon.tech', database: 'rota_shard_1' },
      ];

      expect(() => checkDistinctTargets(targets)).toThrowError(
        /Target database collision detected: Global Database and Shard 0 Database both target host "ep-xyz\.neon\.tech" and database "rota_global"/
      );
    });

    it('aborts when Shard 0 and Shard 1 target the same host and database', () => {
      const targets: DatabaseTarget[] = [
        { name: 'Global Database', host: 'ep-xyz.neon.tech', database: 'rota_global' },
        { name: 'Shard 0 Database', host: 'ep-xyz.neon.tech', database: 'rota_shard_0' },
        { name: 'Shard 1 Database', host: 'ep-xyz.neon.tech', database: 'rota_shard_0' },
      ];

      expect(() => checkDistinctTargets(targets)).toThrowError(
        /Target database collision detected: Shard 0 Database and Shard 1 Database both target host "ep-xyz\.neon\.tech" and database "rota_shard_0"/
      );
    });

    it('performs case-insensitive comparison for collisions', () => {
      const targets: DatabaseTarget[] = [
        { name: 'Global Database', host: 'EP-XYZ.NEON.TECH', database: 'ROTA_GLOBAL' },
        { name: 'Shard 0 Database', host: 'ep-xyz.neon.tech', database: 'rota_global' },
        { name: 'Shard 1 Database', host: 'ep-xyz.neon.tech', database: 'rota_shard_1' },
      ];

      expect(() => checkDistinctTargets(targets)).toThrowError(/Target database collision detected/);
    });
  });

  describe('shouldAutoApprove', () => {
    it('detects --yes flag in argument list', () => {
      expect(shouldAutoApprove(['node', 'migrate-all.js', '--yes'])).toBe(true);
      expect(shouldAutoApprove(['--yes'])).toBe(true);
      expect(shouldAutoApprove(['node', 'migrate-all.js'])).toBe(false);
      expect(shouldAutoApprove([])).toBe(false);
    });
  });
});
