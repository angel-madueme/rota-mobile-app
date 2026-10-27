import { describe, it, expect } from 'vitest';
import {
  extractHostname,
  isLocalHost,
  validateTestEnvHost,
  assertTestEnvIsLocal,
  PROTECTED_TEST_ENV_VARS,
} from './test-env-guard.js';

describe('Test Environment Safety Guard (Host Check)', () => {
  describe('extractHostname', () => {
    it('extracts host from standard URLs without credentials', () => {
      expect(extractHostname('redis://localhost:6379')).toBe('localhost');
      expect(extractHostname('postgresql://postgres:secret@127.0.0.1:5432/db')).toBe('127.0.0.1');
      expect(extractHostname('postgresql://user:pass@[::1]:5432/db')).toBe('::1');
    });

    it('extracts host from cloud hosted connection strings', () => {
      const neonUrl =
        'postgresql://rota_owner:P@ssword123@ep-silent-shadow-12345.eu-central-1.aws.neon.tech/rota_global?sslmode=require';
      expect(extractHostname(neonUrl)).toBe('ep-silent-shadow-12345.eu-central-1.aws.neon.tech');

      const renderUrl =
        'rediss://default:SuperSecretRedisPass@red-cmk1234567.frankfurt-postgres.render.com:6379';
      expect(extractHostname(renderUrl)).toBe('red-cmk1234567.frankfurt-postgres.render.com');
    });

    it('handles undefined, empty string, or whitespace gracefully', () => {
      expect(extractHostname(undefined)).toBeUndefined();
      expect(extractHostname('')).toBeUndefined();
      expect(extractHostname('   ')).toBeUndefined();
    });
  });

  describe('isLocalHost', () => {
    it('returns true for permitted loopback hosts', () => {
      expect(isLocalHost('localhost')).toBe(true);
      expect(isLocalHost('127.0.0.1')).toBe(true);
      expect(isLocalHost('::1')).toBe(true);
      expect(isLocalHost('LOCALHOST')).toBe(true);
    });

    it('returns false for remote hosts', () => {
      expect(isLocalHost('ep-silent-shadow-12345.eu-central-1.aws.neon.tech')).toBe(false);
      expect(isLocalHost('red-cmk1234567.frankfurt-postgres.render.com')).toBe(false);
      expect(isLocalHost('api.example.com')).toBe(false);
      expect(isLocalHost('192.168.1.100')).toBe(false);
    });

    it('returns true for missing host (handled gracefully)', () => {
      expect(isLocalHost(undefined)).toBe(true);
    });
  });

  describe('validateTestEnvHost', () => {
    it('passes for localhost, 127.0.0.1, and ::1 URLs', () => {
      const localhostResult = validateTestEnvHost(
        'DATABASE_URL',
        'postgresql://postgres:secret@localhost:5432/rota_global',
      );
      expect(localhostResult.valid).toBe(true);
      expect(localhostResult.host).toBe('localhost');

      const ipResult = validateTestEnvHost(
        'REDIS_URL',
        'redis://:redispass@127.0.0.1:6379',
      );
      expect(ipResult.valid).toBe(true);
      expect(ipResult.host).toBe('127.0.0.1');

      const ipv6Result = validateTestEnvHost(
        'SHARD_0_URL',
        'postgresql://postgres:secret@[::1]:5432/rota_shard_0',
      );
      expect(ipv6Result.valid).toBe(true);
      expect(ipv6Result.host).toBe('::1');
    });

    it('fails for a neon.tech host and never leaks credentials in message', () => {
      const sensitivePassword = 'SuperSecretNeonPassword999!';
      const neonUrl = `postgresql://rota_owner:${sensitivePassword}@ep-cold-fog-12345.eu-central-1.aws.neon.tech/rota_global?sslmode=require`;

      const result = validateTestEnvHost('DATABASE_URL', neonUrl);
      expect(result.valid).toBe(false);
      expect(result.host).toBe('ep-cold-fog-12345.eu-central-1.aws.neon.tech');
      expect(result.message).toContain('Security Guard: DATABASE_URL points to non-local host "ep-cold-fog-12345.eu-central-1.aws.neon.tech"');
      expect(result.message).toContain('Tests are only allowed to run against localhost, 127.0.0.1, or ::1');
      // Crucial: sensitive password or full connection string must NEVER appear in the message
      expect(result.message).not.toContain(sensitivePassword);
      expect(result.message).not.toContain('rota_owner');
      expect(result.message).not.toContain('sslmode=require');
    });

    it('fails for a render.com host and never leaks credentials in message', () => {
      const sensitivePassword = 'SuperSecretRenderRedisPass888!';
      const renderUrl = `rediss://default:${sensitivePassword}@red-abc1234.frankfurt-postgres.render.com:6379`;

      const result = validateTestEnvHost('REDIS_URL', renderUrl);
      expect(result.valid).toBe(false);
      expect(result.host).toBe('red-abc1234.frankfurt-postgres.render.com');
      expect(result.message).toContain('Security Guard: REDIS_URL points to non-local host "red-abc1234.frankfurt-postgres.render.com"');
      expect(result.message).not.toContain(sensitivePassword);
      expect(result.message).not.toContain('default:');
    });

    it('handles missing, undefined, or empty values gracefully without failing', () => {
      expect(validateTestEnvHost('DATABASE_READ_URL', undefined)).toEqual({ valid: true });
      expect(validateTestEnvHost('DATABASE_READ_URL', '')).toEqual({ valid: true });
      expect(validateTestEnvHost('DATABASE_READ_URL', '   ')).toEqual({ valid: true });
    });

    it('strictly rejects domain suffixes and path tricks like localhost.example.com, 127.0.0.1.example.com, and example.com/localhost', () => {
      // 1. Subdomain / suffix tricks where local host is a prefix of a remote domain
      const suffixSubdomainResult = validateTestEnvHost(
        'DATABASE_URL',
        'postgresql://postgres:secret@localhost.example.com:5432/rota_global',
      );
      expect(suffixSubdomainResult.valid).toBe(false);
      expect(suffixSubdomainResult.host).toBe('localhost.example.com');
      expect(suffixSubdomainResult.message).toContain('Security Guard: DATABASE_URL points to non-local host "localhost.example.com"');

      // 2. IP-like domain trick
      const ipDomainResult = validateTestEnvHost(
        'SHARD_0_URL',
        'postgresql://postgres:secret@127.0.0.1.example.com:5432/rota_shard_0',
      );
      expect(ipDomainResult.valid).toBe(false);
      expect(ipDomainResult.host).toBe('127.0.0.1.example.com');
      expect(ipDomainResult.message).toContain('Security Guard: SHARD_0_URL points to non-local host "127.0.0.1.example.com"');

      // 3. Path trick where localhost appears only in pathname, not the parsed hostname
      const pathTrickResult = validateTestEnvHost(
        'REDIS_URL',
        'redis://example.com/localhost',
      );
      expect(pathTrickResult.valid).toBe(false);
      expect(pathTrickResult.host).toBe('example.com');
      expect(pathTrickResult.message).toContain('Security Guard: REDIS_URL points to non-local host "example.com"');

      // 4. Also test bare strings without scheme
      expect(validateTestEnvHost('DATABASE_URL', 'localhost.example.com').valid).toBe(false);
      expect(validateTestEnvHost('DATABASE_URL', '127.0.0.1.example.com').valid).toBe(false);
      expect(validateTestEnvHost('DATABASE_URL', 'example.com/localhost').valid).toBe(false);
    });
  });

  describe('assertTestEnvIsLocal', () => {
    it('passes when all environment variables point to local loopback hosts', () => {
      const localEnv: Record<string, string> = {
        REDIS_URL: 'redis://127.0.0.1:6379',
        DATABASE_URL: 'postgresql://postgres:secret@localhost:5432/rota_global',
        DIRECT_URL: 'postgresql://postgres:secret@localhost:5432/rota_global',
        DATABASE_READ_URL: 'postgresql://postgres:secret@localhost:5432/rota_global',
        SHARD_0_URL: 'postgresql://postgres:secret@127.0.0.1:5432/rota_shard_0',
        SHARD_0_DIRECT_URL: 'postgresql://postgres:secret@127.0.0.1:5432/rota_shard_0',
        SHARD_0_READ_URL: 'postgresql://postgres:secret@127.0.0.1:5432/rota_shard_0',
        SHARD_1_URL: 'postgresql://postgres:secret@[::1]:5432/rota_shard_1',
        SHARD_1_DIRECT_URL: 'postgresql://postgres:secret@[::1]:5432/rota_shard_1',
        SHARD_1_READ_URL: 'postgresql://postgres:secret@[::1]:5432/rota_shard_1',
      };

      expect(() => assertTestEnvIsLocal(localEnv)).not.toThrow();
    });

    it('throws immediately when REDIS_URL points to a hosted instance', () => {
      const dangerousEnv: Record<string, string> = {
        REDIS_URL: 'rediss://default:pass@red-redis.frankfurt-postgres.render.com:6379',
      };

      expect(() => assertTestEnvIsLocal(dangerousEnv)).toThrow(
        /Security Guard: REDIS_URL points to non-local host "red-redis.frankfurt-postgres.render.com"/,
      );
    });

    it('throws immediately when any database URL points to Neon', () => {
      const dangerousEnv: Record<string, string> = {
        DATABASE_URL: 'postgresql://user:pass@ep-prod-shadow.eu-central-1.aws.neon.tech/rota_global',
      };

      expect(() => assertTestEnvIsLocal(dangerousEnv)).toThrow(
        /Security Guard: DATABASE_URL points to non-local host "ep-prod-shadow.eu-central-1.aws.neon.tech"/,
      );
    });

    it('strictly checks every *_READ_URL variable including DATABASE_READ_URL and shard read URLs', () => {
      const readUrlVars = [
        'DATABASE_READ_URL',
        'SHARD_0_READ_URL',
        'SHARD_1_READ_URL',
        'CUSTOM_ANALYTICS_READ_URL',
      ];

      for (const varName of readUrlVars) {
        const envWithRemote = {
          [varName]: 'postgresql://user:pass@remote-replica.neon.tech/rota',
        };
        expect(() => assertTestEnvIsLocal(envWithRemote)).toThrow(
          new RegExp(`Security Guard: ${varName} points to non-local host "remote-replica.neon.tech"`),
        );
      }
    });

    it('checks all protected variables in PROTECTED_TEST_ENV_VARS', () => {
      for (const varName of PROTECTED_TEST_ENV_VARS) {
        const envWithRemote = {
          [varName]: 'postgresql://user:pass@remote-db.neon.tech/rota',
        };
        expect(() => assertTestEnvIsLocal(envWithRemote)).toThrow(
          new RegExp(`Security Guard: ${varName} points to non-local host "remote-db.neon.tech"`),
        );
      }
    });
  });
});
