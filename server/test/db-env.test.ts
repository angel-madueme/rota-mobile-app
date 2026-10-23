import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { validateEnvFileName, loadDotEnvIfNeeded, getLoadedEnvFileName } from '../src/config/db-env.js';

describe('db-env ENV_FILE handling and validation', () => {
  let originalEnv: NodeJS.ProcessEnv;
  let tempDir: string | null = null;
  const originalCwd = process.cwd();

  beforeEach(() => {
    originalEnv = { ...process.env };
  });

  afterEach(() => {
    process.env = originalEnv;
    process.chdir(originalCwd);
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
  });

  describe('validateEnvFileName', () => {
    it('defaults to .env when undefined or empty', () => {
      expect(validateEnvFileName()).toBe('.env');
      expect(validateEnvFileName('')).toBe('.env');
      expect(validateEnvFileName('   ')).toBe('.env');
    });

    it('accepts valid plain file names starting with .env', () => {
      expect(validateEnvFileName('.env')).toBe('.env');
      expect(validateEnvFileName('.env.neon')).toBe('.env.neon');
      expect(validateEnvFileName('.env.local')).toBe('.env.local');
      expect(validateEnvFileName('.env.production')).toBe('.env.production');
      expect(validateEnvFileName('.env.test')).toBe('.env.test');
    });

    it('rejects file names that do not start with .env', () => {
      expect(() => validateEnvFileName('neon.env')).toThrowError(/must be a plain filename starting with "\.env"/i);
      expect(() => validateEnvFileName('production')).toThrowError(/must be a plain filename starting with "\.env"/i);
      expect(() => validateEnvFileName('env.neon')).toThrowError(/must be a plain filename starting with "\.env"/i);
    });

    it('rejects forward slashes and backslashes', () => {
      expect(() => validateEnvFileName('subdir/.env.neon')).toThrowError(/containing no slashes/);
      expect(() => validateEnvFileName('/root/.env')).toThrowError(/containing no slashes/);
      expect(() => validateEnvFileName('subdir\\.env.neon')).toThrowError(/containing no slashes/);
      expect(() => validateEnvFileName('C:\\.env')).toThrowError(/containing no slashes/);
    });

    it('rejects path traversal (..)', () => {
      expect(() => validateEnvFileName('../.env')).toThrowError(/containing no slashes/);
      expect(() => validateEnvFileName('.env..evil')).toThrowError(/containing no slashes/);
    });
  });

  describe('loadDotEnvIfNeeded with custom ENV_FILE', () => {
    it('loads from the file specified by process.env.ENV_FILE', () => {
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rota-db-env-'));
      process.chdir(tempDir);

      const fakeNeonContent = [
        '# Neon test configuration',
        'FAKE_TEST_VAR_A=neon_custom_value',
        'DATABASE_URL=postgresql://fake_user:fake_pass@fake-neon-host:5432/fake_global',
      ].join('\n');
      fs.writeFileSync(path.join(tempDir, '.env.neon'), fakeNeonContent, 'utf8');

      delete process.env.DATABASE_URL;
      delete process.env.DIRECT_URL;
      delete process.env.FAKE_TEST_VAR_A;
      process.env.ENV_FILE = '.env.neon';

      const loaded = loadDotEnvIfNeeded();
      expect(loaded).toBe('.env.neon');
      expect(getLoadedEnvFileName()).toBe('.env.neon');
      expect(process.env.FAKE_TEST_VAR_A).toBe('neon_custom_value');
      expect(process.env.DATABASE_URL).toBe('postgresql://fake_user:fake_pass@fake-neon-host:5432/fake_global');
    });

    it('preserves existing session environment variables without overwriting', () => {
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rota-db-env-'));
      process.chdir(tempDir);

      const fakeNeonContent = 'FAKE_PREEXISTING_KEY=from_file\n';
      fs.writeFileSync(path.join(tempDir, '.env.neon'), fakeNeonContent, 'utf8');

      delete process.env.DATABASE_URL;
      delete process.env.DIRECT_URL;
      process.env.FAKE_PREEXISTING_KEY = 'already_in_session';
      process.env.ENV_FILE = '.env.neon';

      loadDotEnvIfNeeded();
      expect(process.env.FAKE_PREEXISTING_KEY).toBe('already_in_session');
    });

    it('returns early when DATABASE_URL and DIRECT_URL are already in process.env', () => {
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rota-db-env-'));
      process.chdir(tempDir);

      const fileContent = 'SHOULD_NOT_BE_LOADED=file_value\n';
      fs.writeFileSync(path.join(tempDir, '.env.neon'), fileContent, 'utf8');

      process.env.DATABASE_URL = 'postgresql://fake_session:fake@session-host:5432/session_db';
      process.env.DIRECT_URL = 'postgresql://fake_session:fake@session-host:5432/session_db';
      delete process.env.SHOULD_NOT_BE_LOADED;
      process.env.ENV_FILE = '.env.neon';

      const loaded = loadDotEnvIfNeeded();
      expect(loaded).toBe('.env.neon');
      expect(process.env.SHOULD_NOT_BE_LOADED).toBeUndefined();
    });

    it('throws when ENV_FILE is invalid before reading any file', () => {
      process.env.ENV_FILE = '../unauthorized/.env';
      expect(() => loadDotEnvIfNeeded()).toThrowError(/Invalid ENV_FILE/);
    });
  });
});
