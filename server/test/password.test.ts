import { describe, it, expect } from 'vitest';
import bcrypt from 'bcrypt';
import {
  hashPassword,
  verifyPassword,
  dummyPasswordCompare,
  validatePasswordPolicy,
  BCRYPT_COST,
} from '../src/lib/password.js';

describe('Password Helpers', () => {
  it('hashes passwords using bcrypt with cost factor 12', async () => {
    const plain = 'correct-horse-battery-staple';
    const hash = await hashPassword(plain);

    expect(hash).toMatch(/^\$2[aby]\$12\$/);
    const rounds = bcrypt.getRounds(hash);
    expect(rounds).toBe(BCRYPT_COST);
    expect(rounds).toBe(12);
  });

  it('verifies correct passwords and rejects incorrect passwords', async () => {
    const plain = 'mySecurePassword123!';
    const hash = await hashPassword(plain);

    const valid = await verifyPassword(plain, hash);
    expect(valid).toBe(true);

    const invalid = await verifyPassword('wrongPassword123!', hash);
    expect(invalid).toBe(false);
  });

  it('performs dummy password compare without throwing', async () => {
    await expect(dummyPasswordCompare('attempted-password')).resolves.toBeUndefined();
  });

  it('validates password policy (minimum 10 characters)', () => {
    expect(validatePasswordPolicy('short').valid).toBe(false);
    expect(validatePasswordPolicy('123456789').valid).toBe(false);
    expect(validatePasswordPolicy('1234567890').valid).toBe(true);
    expect(validatePasswordPolicy('super-secure-long-password').valid).toBe(true);
  });
});
