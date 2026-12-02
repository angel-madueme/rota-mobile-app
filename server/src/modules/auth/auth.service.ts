import type { Redis } from 'ioredis';
import { AppError } from '../../lib/errors.js';
import { resetRateLimitIdentity } from '../../lib/rateLimit.js';
import {
  validatePasswordPolicy,
  hashPassword,
  verifyPassword,
  dummyPasswordCompare,
} from '../../lib/password.js';
import { newSecretToken, hashToken, signAccessToken } from '../../lib/tokens.js';
import { AuthRepository } from './auth.repository.js';
import { EmailQueue, defaultEmailQueue } from '../../lib/email/queue.js';
import { Clock, systemClock } from '../../lib/clock.js';
import { getRedis } from '../../lib/redis.js';
import { logger } from '../../lib/logger.js';
import type {
  SignupInput,
  LoginInput,
  MagicLinkRequestInput,
  MagicLinkVerifyInput,
  RefreshInput,
  PasswordResetRequestInput,
  PasswordResetConfirmInput,
  PasswordResetCheckInput,
} from './auth.schema.js';

export const REVOKED_SESSION_KEY_PREFIX = 'revoked:session:';
export const ACCESS_TOKEN_LIFETIME_SECONDS = 15 * 60; // 15 minutes per FR-AUTH-03
export const REVOCATION_SKEW_SECONDS = 60; // 60s clock skew
export const REVOKED_SESSION_TTL_SECONDS = ACCESS_TOKEN_LIFETIME_SECONDS + REVOCATION_SKEW_SECONDS; // 960s

export interface SignupResult {
  message: string;
}

export interface SessionTokensResult {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    email: string;
  };
}

export interface RefreshTokensResult {
  accessToken: string;
  refreshToken: string;
}

export class AuthService {
  constructor(
    private readonly repo: AuthRepository = new AuthRepository(),
    private readonly emailQueue: EmailQueue = defaultEmailQueue,
    private readonly clock: Clock = systemClock,
    private readonly redisClient: Redis = getRedis(),
  ) {}

  /**
   * Session issuance helper: creates an AuthSession and a RefreshToken
   * (opaque random value, only its SHA-256 hash stored, family id, 30-day expiry per decision 0005)
   * and returns a 15-minute access JWT that carries the session id.
   * This is the only place sessions are created.
   */
  async issueSession(
    user: { id: string; email: string },
    deviceId?: string | null,
  ): Promise<SessionTokensResult> {
    const now = this.clock.now();
    const { session, rawRefreshToken } = await this.repo.createSessionAndRefreshToken({
      userId: user.id,
      deviceId: deviceId ?? null,
      now,
    });

    const accessToken = signAccessToken({
      sub: user.id,
      sid: session.id,
    });

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      user: {
        id: user.id,
        email: user.email,
      },
    };
  }

  /**
   * Flow 1: Sign-up (FR-AUTH-01, FR-AUTH-06, FR-AUTH-07, decision 0041)
   * - Validates password policy (min 10 characters)
   * - Always runs bcrypt cost 12 hashing once upfront for uniform timing protection
   * - Brand-new email: creates unverified user, stores SHA-256 token hash (24h expiry), queues verification email
   * - Existing unverified email: in one DB transaction replaces passwordHash, invalidates outstanding
   *   VERIFY_EMAIL and MAGIC tokens, revokes all sessions/refresh tokens, creates fresh VERIFY_EMAIL token,
   *   records any revoked sessions in Redis after commit, and queues fresh verification email
   * - Existing verified email: enqueues "someone tried to sign up" email with sign-in link, touches nothing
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

    // 2. Uniform timing protection: always compute bcrypt cost 12 hash once upfront
    const passwordHash = await hashPassword(password);

    // 3. Prepare secret verification token (32 random bytes) and SHA-256 hash
    const rawToken = newSecretToken();
    const tokenHash = hashToken(rawToken);

    // 24-hour expiration for VERIFY_EMAIL one-time token per FR-AUTH-07
    const now = this.clock.now();
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    // 4. Persist atomically in one transaction based on account state
    const result = await this.repo.signupWithVerificationToken({
      email,
      passwordHash,
      tokenHash,
      expiresAt,
      now,
    });

    if (result.kind === 'EXISTING_VERIFIED') {
      // Verified user: send "someone tried to sign up" notice, touch nothing in DB
      try {
        await this.emailQueue.add('SIGNUP_EXISTING_ACCOUNT', {
          to: email,
          template: 'SIGNUP_EXISTING_ACCOUNT',
          token: '', // No token generated or stored for verified existing user
        });
      } catch (err) {
        logger.warn({ err }, 'Failed to queue existing account signup notification');
      }

      return { message: 'Check your email' };
    }

    if (result.kind === 'REPLACED_UNVERIFIED' && result.revokedSessionIds.length > 0) {
      // Write session revocations to Redis only after database transaction commits
      await Promise.all(
        result.revokedSessionIds.map(async (sessionId) => {
          await this.recordSessionRevocationInRedis(sessionId);
        }),
      );
    }

    // 5. Queue verification email with raw token for new or replaced unverified account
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

  /**
   * Flow 2: Password login (FR-AUTH-01, FR-AUTH-06, FR-AUTH-07)
   * - Mounted with loginRateLimit (10 per 10 min per IP, 5 per 10 min per email)
   * - Unknown email still runs dummy bcrypt compare so timing matches
   * - Wrong email or wrong password returns "Email or password is incorrect" (401 UNAUTHENTICATED)
   * - Correct password on unverified email returns 403 EMAIL_NOT_VERIFIED
   * - Success returns session tokens via the session issuance helper
   */
  async login(input: LoginInput): Promise<SessionTokensResult> {
    const email = input.email.trim().toLowerCase();
    const password = input.password;

    const user = await this.repo.findUserByEmail(email);

    if (!user || !user.passwordHash) {
      await dummyPasswordCompare(password);
      throw new AppError('UNAUTHENTICATED', 401, 'Email or password is incorrect');
    }

    const passwordMatches = await verifyPassword(password, user.passwordHash);
    if (!passwordMatches) {
      throw new AppError('UNAUTHENTICATED', 401, 'Email or password is incorrect');
    }

    if (!user.emailVerifiedAt) {
      throw new AppError('EMAIL_NOT_VERIFIED', 403, 'Please verify your email before logging in');
    }

    const session = await this.issueSession(user, input.deviceId);

    // Reset per-email rate limit counter on successful login (Decision 0032)
    try {
      await resetRateLimitIdentity('login', email, this.redisClient);
    } catch {
      logger.warn(
        { event: 'login_rate_limit_reset_failed' },
        'Failed to reset login rate limit counter after successful login',
      );
    }

    return session;
  }

  /**
   * Flow 3: Magic link request (FR-AUTH-01, FR-AUTH-06)
   * - Mounted with magicLinkRateLimit (20/hr per IP, 5/hr per email)
   * - Known email creates a MAGIC one-time token (SHA-256 hash stored, 15-minute expiry, single use)
   *   invalidating earlier unused magic tokens for that user, and queues the email
   * - Unknown email returns the same response and sends nothing
   */
  async requestMagicLink(input: MagicLinkRequestInput): Promise<{ message: string }> {
    const email = input.email.trim().toLowerCase();
    const user = await this.repo.findUserByEmail(email);

    if (!user) {
      return { message: 'Check your email' };
    }

    const rawToken = newSecretToken();
    const tokenHash = hashToken(rawToken);
    const now = this.clock.now();
    const expiresAt = new Date(now.getTime() + 15 * 60 * 1000); // 15 minutes per FR-AUTH-01

    await this.repo.createMagicLinkToken({
      userId: user.id,
      tokenHash,
      expiresAt,
      now,
    });

    try {
      await this.emailQueue.add('MAGIC_LINK', {
        to: user.email,
        template: 'MAGIC_LINK',
        token: rawToken,
      });
    } catch (err) {
      logger.warn({ err }, 'Failed to queue magic link email');
    }

    return { message: 'Check your email' };
  }

  /**
   * Flow 3: Redemption (POST /auth/magic-link/verify)
   * - Accepts MAGIC and VERIFY_EMAIL tokens only (decision 0002)
   * - Claims token atomically, sets emailVerifiedAt, and creates session + refresh token in ONE db transaction
   * - Used, expired, unknown or wrong-type tokens all return 410 TOKEN_USED with "This link is no longer valid"
   */
  async verifyMagicLink(input: MagicLinkVerifyInput): Promise<SessionTokensResult> {
    const rawToken = input.token.trim();
    const tokenHash = hashToken(rawToken);
    const now = this.clock.now();

    const redeemed = await this.repo.redeemTokenAndCreateSession({
      tokenHash,
      now,
      deviceId: input.deviceId,
    });

    if (!redeemed) {
      throw new AppError('TOKEN_USED', 410, 'This link is no longer valid');
    }

    const accessToken = signAccessToken({
      sub: redeemed.user.id,
      sid: redeemed.session.id,
    });

    return {
      accessToken,
      refreshToken: redeemed.rawRefreshToken,
      user: {
        id: redeemed.user.id,
        email: redeemed.user.email,
      },
    };
  }

  /**
   * Helper to revoke an AuthSession:
   * 1. Marks revokedAt in the database and invalidates all unused refresh tokens in the family.
   * 2. Writes revoked:session:<sessionId> in Redis with TTL = access token lifetime + skew (960s).
   * 3. If Redis write fails, logs structured error without secrets and preserves DB revocation.
   */
  async revokeSession(sessionId: string, now: Date = this.clock.now()): Promise<void> {
    await this.repo.revokeSessionInDb(sessionId, now);
    await this.recordSessionRevocationInRedis(sessionId);
  }

  /**
   * Revokes all active sessions for a user:
   * 1. Atomically marks all active user sessions revokedAt and unused refresh tokens usedAt in the database.
   * 2. Writes each session id to Redis with 960s TTL (only after DB commit).
   * 3. If Redis write fails, logs structured error without secrets and keeps DB revocation.
   */
  async revokeAllUserSessions(userId: string, now: Date = this.clock.now()): Promise<void> {
    const revokedSessionIds = await this.repo.revokeAllUserSessionsInDb(userId, now);

    // Write to Redis only after database commit
    await Promise.all(
      revokedSessionIds.map(async (sessionId) => {
        await this.recordSessionRevocationInRedis(sessionId);
      }),
    );
  }

  /**
   * Helper to write session revocation to Redis with a TTL of 15 minutes + 60s skew (960s).
   * Fails gracefully with a structured log if Redis is unreachable; database state remains authoritative.
   */
  private async recordSessionRevocationInRedis(sessionId: string): Promise<void> {
    try {
      const key = `${REVOKED_SESSION_KEY_PREFIX}${sessionId}`;
      await this.redisClient.set(key, '1', 'EX', REVOKED_SESSION_TTL_SECONDS);
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error(String(err));
      logger.error(
        { event: 'session_revocation_redis_failed', sessionId, error: error.message },
        'Failed to write session revocation to Redis; DB revocation preserved',
      );
    }
  }

  /**
   * Flow 4: Refresh token rotation with reuse detection (FR-AUTH-03, decision 0005)
   * - Atomic claim: claims presented token if valid and unused.
   * - If claimed: creates next refresh token in same session and family (30-day lifetime),
   *   issues a new 15-minute access token (same session id), and returns both.
   * - Reuse detection: if token was already used (or claimed by concurrent caller), revokes the whole family
   *   in the DB, writes Redis revocation key, and throws 401 TOKEN_REUSED.
   * - Unknown, expired, or revoked-session tokens throw generic 401 UNAUTHENTICATED.
   */
  async refresh(input: RefreshInput): Promise<RefreshTokensResult> {
    const rawToken = input.refreshToken.trim();
    const tokenHash = hashToken(rawToken);
    const now = this.clock.now();

    const result = await this.repo.rotateRefreshToken({ tokenHash, now });

    if (result.kind === 'REUSED') {
      // After transaction commit, record session revocation in Redis
      await this.recordSessionRevocationInRedis(result.sessionId);
      throw new AppError('TOKEN_REUSED', 401, 'Token has already been used');
    }

    if (result.kind === 'INVALID') {
      throw new AppError('UNAUTHENTICATED', 401, 'Invalid or expired refresh token');
    }

    const accessToken = signAccessToken({
      sub: result.userId,
      sid: result.sessionId,
    });

    return {
      accessToken,
      refreshToken: result.nextRawRefreshToken,
    };
  }

  /**
   * Flow 5a: Password reset request (FR-AUTH-05, FR-AUTH-06)
   * - Mounted with passwordResetRateLimit (20/hr per IP, 5/hr per email, fail-closed)
   * - Known email: invalidates earlier unused RESET tokens for that user, creates a RESET one-time token
   *   (SHA-256 hash stored, 30-minute expiry, single use), and queues PASSWORD_RESET email
   * - Unknown email: identical response, nothing created, nothing sent
   */
  async requestPasswordReset(input: PasswordResetRequestInput): Promise<{ message: string }> {
    const email = input.email.trim().toLowerCase();
    const user = await this.repo.findUserByEmail(email);

    if (!user) {
      return { message: 'Check your email' };
    }

    const rawToken = newSecretToken();
    const tokenHash = hashToken(rawToken);
    const now = this.clock.now();
    const expiresAt = new Date(now.getTime() + 30 * 60 * 1000); // 30 minutes per FR-AUTH-05

    await this.repo.createPasswordResetToken({
      userId: user.id,
      tokenHash,
      expiresAt,
      now,
    });

    try {
      await this.emailQueue.add('PASSWORD_RESET', {
        to: user.email,
        template: 'PASSWORD_RESET',
        token: rawToken,
      });
    } catch (err: unknown) {
      const error = err instanceof Error ? err : new Error(String(err));
      logger.error(
        { event: 'password_reset_email_enqueue_failed', error: error.message },
        'Failed to enqueue password reset email',
      );
    }

    return { message: 'Check your email' };
  }

  /**
   * Flow 5b: Password reset confirm (FR-AUTH-05)
   * - Validates body with Zod first, including password policy (min 10 characters), before touching token
   * - Computes bcrypt cost 12 hash before opening transaction
   * - In one transaction: atomically claims token (requires type RESET, usedAt null, expiresAt in future),
   *   updates user's passwordHash, invalidates other unused RESET tokens for this user,
   *   and revokes all active sessions for the user in DB (reusing revoke-all logic)
   * - After commit: writes each revoked session ID to Redis with 960s TTL. If Redis fails, logs without secrets and returns success
   * - Used, expired, unknown or wrong-type tokens return 410 TOKEN_USED with "This link is no longer valid"
   * - Does not log user in; returns plain success message
   */
  async confirmPasswordReset(input: PasswordResetConfirmInput): Promise<{ message: string }> {
    validatePasswordPolicy(input.password);
    const newPasswordHash = await hashPassword(input.password);
    const rawToken = input.token.trim();
    const tokenHash = hashToken(rawToken);
    const now = this.clock.now();

    const result = await this.repo.resetPassword({
      tokenHash,
      newPasswordHash,
      now,
    });

    if (result.kind === 'TOKEN_USED') {
      throw new AppError('TOKEN_USED', 410, 'This link is no longer valid');
    }

    // Write to Redis only after database commit
    await Promise.all(
      result.revokedSessionIds.map(async (sessionId) => {
        await this.recordSessionRevocationInRedis(sessionId);
      }),
    );

    return { message: 'Password has been reset' };
  }

  /**
   * Pre-flight validity check for a password reset token (decision record 0026).
   * - Valid, unused, unexpired RESET token: returns { valid: true }
   * - Used, expired, unknown or wrong-type tokens: throws 410 TOKEN_USED ("This link is no longer valid")
   * - Never consumes the token and never modifies any database rows
   * - Never returns user details or email
   */
  async checkPasswordResetToken(input: PasswordResetCheckInput): Promise<{ valid: true }> {
    const rawToken = input.token.trim();
    const tokenHash = hashToken(rawToken);
    const now = this.clock.now();

    const isValid = await this.repo.checkPasswordResetToken({
      tokenHash,
      now,
    });

    if (!isValid) {
      throw new AppError('TOKEN_USED', 410, 'This link is no longer valid');
    }

    return { valid: true };
  }
}


