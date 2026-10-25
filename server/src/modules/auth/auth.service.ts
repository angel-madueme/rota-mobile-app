import { AppError } from '../../lib/errors.js';
import { validatePasswordPolicy, hashPassword } from '../../lib/password.js';
import { newSecretToken, hashToken } from '../../lib/tokens.js';
import { AuthRepository } from './auth.repository.js';
import { EmailQueue, defaultEmailQueue } from '../../lib/email/queue.js';
import { Clock, systemClock } from '../../lib/clock.js';
import { logger } from '../../lib/logger.js';
import type { SignupInput } from './auth.schema.js';

export interface SignupResult {
  message: string;
}

export class AuthService {
  constructor(
    private readonly repo: AuthRepository = new AuthRepository(),
    private readonly emailQueue: EmailQueue = defaultEmailQueue,
    private readonly clock: Clock = systemClock,
  ) {}

  /**
   * Flow 1: Sign-up (FR-AUTH-01, FR-AUTH-06, FR-AUTH-07)
   * - Validates password policy (min 10 characters)
   * - Always runs bcrypt cost 12 hashing for uniform timing protection
   * - If user exists: enqueues "someone tried to sign up" email with sign-in link, creates nothing
   * - If new user: creates unverified user, stores SHA-256 token hash (24h expiry), queues verification email
   * - Always returns identical envelope response: { message: 'Check your email' }
   */
  async signup(input: SignupInput): Promise<SignupResult> {
    const email = input.email.trim().toLowerCase();
    const password = input.password;

    // 1. Password policy check (min 10 characters)
    const policy = validatePasswordPolicy(password);
    if (!policy.valid) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        policy.message || 'Password must be at least 10 characters long',
      );
    }

    // 2. Uniform timing protection: always compute bcrypt cost 12 hash
    const passwordHash = await hashPassword(password);

    // 3. Look up user by lowercased email
    const existingUser = await this.repo.findUserByEmail(email);

    if (existingUser) {
      // Existing user: send "someone tried to sign up" notice, create no DB records
      try {
        await this.emailQueue.add('SIGNUP_EXISTING_ACCOUNT', {
          to: email,
          template: 'SIGNUP_EXISTING_ACCOUNT',
          token: '', // No token generated or stored for existing user
        });
      } catch (err) {
        logger.warn({ err }, 'Failed to queue existing account signup notification');
      }

      return { message: 'Check your email' };
    }

    // 4. New user: generate secret token (32 random bytes) and SHA-256 hash
    const rawToken = newSecretToken();
    const tokenHash = hashToken(rawToken);

    // 24-hour expiration for VERIFY_EMAIL one-time token per FR-AUTH-07
    const now = this.clock.now();
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    await this.repo.createUserWithVerificationToken({
      email,
      passwordHash,
      tokenHash,
      expiresAt,
    });

    // 5. Queue verification email with raw token
    try {
      await this.emailQueue.add('VERIFY_EMAIL', {
        to: email,
        template: 'VERIFY_EMAIL',
        token: rawToken,
      });
    } catch (err) {
      logger.warn({ err }, 'Failed to queue verification email');
    }

    return { message: 'Check your email' };
  }
}
