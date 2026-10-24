import bcrypt from 'bcrypt';

export const BCRYPT_COST = 12;

/**
 * Valid cost 12 bcrypt hash used for timing-safe dummy password comparisons
 * when a user is not found, preventing user enumeration via timing differences.
 */
export const DUMMY_BCRYPT_HASH =
  '$2b$12$.OQAgQ3XQQBKScHwsZ6eKu6QZYjfrdWRfREyQG10Z2pOXm67usz2a';

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}

export async function verifyPassword(
  password: string,
  hash: string,
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function dummyPasswordCompare(password: string): Promise<void> {
  await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
}

export function validatePasswordPolicy(password: string): {
  valid: boolean;
  message?: string;
} {
  if (typeof password !== 'string' || password.length < 10) {
    return {
      valid: false,
      message: 'Password must be at least 10 characters long',
    };
  }
  return { valid: true };
}
