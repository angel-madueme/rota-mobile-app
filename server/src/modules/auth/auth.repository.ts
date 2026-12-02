import { nanoid } from 'nanoid';
import { newSecretToken, hashToken } from '../../lib/tokens.js';
import { getGlobal } from '../../lib/db.js';
import type {
  Prisma,
  PrismaClient as GlobalPrismaClient,
  User,
  AuthSession,
  OneTimeToken,
} from '../../generated/global/index.js';

export type GlobalDbClient = GlobalPrismaClient | Prisma.TransactionClient;

export interface CreateUserData {
  email: string;
  passwordHash: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface CreatedUserWithToken {
  userId: string;
  tokenId: string;
}

export interface SignupPersistenceParams {
  email: string;
  passwordHash: string;
  tokenHash: string;
  expiresAt: Date;
  now: Date;
}

export type SignupPersistenceResult =
  | { kind: 'CREATED'; userId: string; tokenId: string }
  | {
      kind: 'REPLACED_UNVERIFIED';
      userId: string;
      tokenId: string;
      revokedSessionIds: string[];
    }
  | { kind: 'EXISTING_VERIFIED'; userId: string };

class ExistingVerifiedRollbackError extends Error {
  constructor(public readonly userId: string) {
    super('User email was verified concurrently');
  }
}

export interface CreateSessionParams {
  userId: string;
  deviceId?: string | null;
  familyId?: string;
  now: Date;
}

export interface CreatedSessionWithRefreshToken {
  session: AuthSession;
  rawRefreshToken: string;
}

export interface CreateMagicLinkTokenParams {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  now: Date;
}

export interface CreatePasswordResetTokenParams {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  now: Date;
}

export interface ResetPasswordParams {
  tokenHash: string;
  newPasswordHash: string;
  now: Date;
}

export type ResetPasswordResult =
  | { kind: 'OK'; userId: string; revokedSessionIds: string[] }
  | { kind: 'TOKEN_USED' };

export interface ClaimedTokenResult {
  user: User;
  token: OneTimeToken;
}

export type RotateRefreshTokenResult =
  | { kind: 'OK'; sessionId: string; userId: string; nextRawRefreshToken: string }
  | { kind: 'REUSED'; sessionId: string }
  | { kind: 'INVALID' };

export class AuthRepository {
  constructor(private readonly db: GlobalPrismaClient = getGlobal('write')) {}

  async findUserByEmail(email: string) {
    return this.db.user.findUnique({
      where: { email: email.toLowerCase() },
    });
  }

  async findUserById(id: string) {
    return this.db.user.findUnique({
      where: { id },
    });
  }

  async createVerificationToken(
    params: {
      userId: string;
      tokenHash: string;
      expiresAt: Date;
    },
    client: GlobalDbClient = this.db,
  ): Promise<string> {
    const token = await client.oneTimeToken.create({
      data: {
        id: nanoid(),
        userId: params.userId,
        type: 'VERIFY_EMAIL',
        tokenHash: params.tokenHash,
        expiresAt: params.expiresAt,
        usedAt: null,
      },
    });
    return token.id;
  }

  /**
   * Atomically handles sign-up persistence in one database transaction:
   * - Brand-new email: creates unverified user and fresh VERIFY_EMAIL token.
   * - Existing verified email: touches nothing and returns EXISTING_VERIFIED.
   * - Existing unverified email: replaces passwordHash, invalidates all outstanding
   *   VERIFY_EMAIL and MAGIC tokens, revokes all sessions/refresh tokens, and
   *   creates a fresh VERIFY_EMAIL token.
   */
  async signupWithVerificationToken(
    params: SignupPersistenceParams,
  ): Promise<SignupPersistenceResult> {
    const normalizedEmail = params.email.toLowerCase();

    const runTransaction = async (): Promise<SignupPersistenceResult> => {
      return this.db.$transaction(async (tx) => {
        // Lock existing user row first so concurrent sign-ups for the same email serialize
        // and re-read committed emailVerifiedAt/tokens after acquiring the lock.
        const lockedUsers = await tx.$queryRaw<
          Array<{ id: string; emailVerifiedAt: Date | null }>
        >`
          SELECT id, email_verified_at AS "emailVerifiedAt"
          FROM users
          WHERE email = ${normalizedEmail}
          FOR UPDATE
        `;
        const existing = lockedUsers[0] ?? null;

        if (!existing) {
          const user = await tx.user.create({
            data: {
              id: nanoid(),
              email: normalizedEmail,
              passwordHash: params.passwordHash,
              emailVerifiedAt: null,
            },
          });

          const tokenId = await this.createVerificationToken(
            {
              userId: user.id,
              tokenHash: params.tokenHash,
              expiresAt: params.expiresAt,
            },
            tx,
          );

          return {
            kind: 'CREATED',
            userId: user.id,
            tokenId,
          };
        }

        if (existing.emailVerifiedAt !== null) {
          return {
            kind: 'EXISTING_VERIFIED',
            userId: existing.id,
          };
        }

        // Invalidate all outstanding VERIFY_EMAIL and MAGIC tokens while holding the user lock.
        await tx.oneTimeToken.updateMany({
          where: {
            userId: existing.id,
            type: { in: ['VERIFY_EMAIL', 'MAGIC'] },
            usedAt: null,
            user: { emailVerifiedAt: null },
          },
          data: {
            usedAt: params.now,
          },
        });

        // Replace password only while emailVerifiedAt remains null (guards against concurrent verification).
        const updatedUser = await tx.user.updateMany({
          where: {
            id: existing.id,
            emailVerifiedAt: null,
          },
          data: {
            passwordHash: params.passwordHash,
          },
        });

        if (updatedUser.count !== 1) {
          throw new ExistingVerifiedRollbackError(existing.id);
        }

        const revokedSessionIds = await this.revokeAllUserSessionsInDb(existing.id, params.now, tx);

        const tokenId = await this.createVerificationToken(
          {
            userId: existing.id,
            tokenHash: params.tokenHash,
            expiresAt: params.expiresAt,
          },
          tx,
        );

        return {
          kind: 'REPLACED_UNVERIFIED',
          userId: existing.id,
          tokenId,
          revokedSessionIds,
        };
      });
    };

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await runTransaction();
      } catch (err: unknown) {
        if (err instanceof ExistingVerifiedRollbackError) {
          return {
            kind: 'EXISTING_VERIFIED',
            userId: err.userId,
          };
        }
        const isUniqueConflict =
          typeof err === 'object' &&
          err !== null &&
          'code' in err &&
          (err as { code?: string }).code === 'P2002';
        if (isUniqueConflict && attempt === 0) {
          continue;
        }
        throw err;
      }
    }

    return runTransaction();
  }

  async createUserWithVerificationToken(data: CreateUserData): Promise<CreatedUserWithToken> {
    const userId = nanoid();

    return this.db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          id: userId,
          email: data.email.toLowerCase(),
          passwordHash: data.passwordHash,
          emailVerifiedAt: null,
        },
      });

      const tokenId = await this.createVerificationToken(
        {
          userId: user.id,
          tokenHash: data.tokenHash,
          expiresAt: data.expiresAt,
        },
        tx,
      );

      return {
        userId: user.id,
        tokenId,
      };
    });
  }

  async findVerificationTokensByUserId(userId: string) {
    return this.db.oneTimeToken.findMany({
      where: {
        userId,
        type: 'VERIFY_EMAIL',
      },
    });
  }

  /**
   * Creates an AuthSession and RefreshToken in an atomic transaction.
   * Stored refresh token is strictly hashed with SHA-256; raw token is only returned to caller.
   * 30-day lifetime per decision record 0005.
   */
  async createSessionAndRefreshToken(
    params: CreateSessionParams,
    client?: GlobalDbClient,
  ): Promise<CreatedSessionWithRefreshToken> {
    const sessionId = nanoid();
    const familyId = params.familyId ?? nanoid();
    const rawRefreshToken = newSecretToken();
    const tokenHash = hashToken(rawRefreshToken);
    const refreshTokenId = nanoid();
    // 30 days per decision record 0005
    const expiresAt = new Date(params.now.getTime() + 30 * 24 * 60 * 60 * 1000);

    const execute = async (tx: GlobalDbClient) => {
      const session = await tx.authSession.create({
        data: {
          id: sessionId,
          userId: params.userId,
          deviceId: params.deviceId ?? null,
          familyId,
          createdAt: params.now,
          revokedAt: null,
        },
      });

      await tx.refreshToken.create({
        data: {
          id: refreshTokenId,
          sessionId: session.id,
          tokenHash,
          usedAt: null,
          expiresAt,
        },
      });

      return {
        session,
        rawRefreshToken,
      };
    };

    if (client) {
      return execute(client);
    }
    return this.db.$transaction(execute);
  }

  /**
   * Invalidates earlier unused MAGIC tokens for this user and creates a new MAGIC one-time token.
   * 15-minute expiry per FR-AUTH-01.
   */
  async createMagicLinkToken(params: CreateMagicLinkTokenParams): Promise<void> {
    const tokenId = nanoid();

    await this.db.$transaction(async (tx) => {
      // Invalidate earlier unused MAGIC tokens for this user
      await tx.oneTimeToken.updateMany({
        where: {
          userId: params.userId,
          type: 'MAGIC',
          usedAt: null,
        },
        data: {
          usedAt: params.now,
        },
      });

      await tx.oneTimeToken.create({
        data: {
          id: tokenId,
          userId: params.userId,
          type: 'MAGIC',
          tokenHash: params.tokenHash,
          expiresAt: params.expiresAt,
          usedAt: null,
        },
      });
    });
  }

  /**
   * Invalidates earlier unused RESET tokens for this user and creates a new RESET one-time token.
   * 30-minute expiry per FR-AUTH-05.
   */
  async createPasswordResetToken(params: CreatePasswordResetTokenParams): Promise<void> {
    const tokenId = nanoid();

    await this.db.$transaction(async (tx) => {
      // Invalidate earlier unused RESET tokens for this user
      await tx.oneTimeToken.updateMany({
        where: {
          userId: params.userId,
          type: 'RESET',
          usedAt: null,
        },
        data: {
          usedAt: params.now,
        },
      });

      await tx.oneTimeToken.create({
        data: {
          id: tokenId,
          userId: params.userId,
          type: 'RESET',
          tokenHash: params.tokenHash,
          expiresAt: params.expiresAt,
          usedAt: null,
        },
      });
    });
  }

  /**
   * Checks whether a RESET one-time token exists, has type RESET, is not yet used,
   * and has not expired.
   * Pure read operation: NEVER consumes the token and NEVER modifies any row.
   */
  async checkPasswordResetToken(params: { tokenHash: string; now: Date }): Promise<boolean> {
    const record = await this.db.oneTimeToken.findFirst({
      where: {
        tokenHash: params.tokenHash,
        type: 'RESET',
        usedAt: null,
        expiresAt: { gt: params.now },
      },
      select: { id: true },
    });

    return record !== null;
  }

  /**
   * Atomically claims a RESET one-time token, updates the user's passwordHash,
   * marks earlier unused RESET tokens as used, and revokes all active sessions for the user
   * in a single database transaction.
   * Reusing the token, expired tokens, or wrong-type tokens return { kind: 'TOKEN_USED' }.
   */
  async resetPassword(params: ResetPasswordParams): Promise<ResetPasswordResult> {
    return this.db.$transaction(async (tx) => {
      // 1. Claim token atomically: single update requiring type RESET, usedAt null, expiresAt in future
      const claimed = await tx.oneTimeToken.updateMany({
        where: {
          tokenHash: params.tokenHash,
          type: 'RESET',
          usedAt: null,
          expiresAt: { gt: params.now },
        },
        data: {
          usedAt: params.now,
        },
      });

      if (claimed.count !== 1) {
        return { kind: 'TOKEN_USED' };
      }

      // 2. Fetch claimed record to obtain userId
      const tokenRecord = await tx.oneTimeToken.findUnique({
        where: { tokenHash: params.tokenHash },
        select: { userId: true },
      });

      if (!tokenRecord || !tokenRecord.userId) {
        return { kind: 'TOKEN_USED' };
      }

      const userId = tokenRecord.userId;

      // 3. Set the new passwordHash on the user
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash: params.newPasswordHash },
      });

      // 4. Invalidate other unused RESET tokens for this user
      await tx.oneTimeToken.updateMany({
        where: {
          userId,
          type: 'RESET',
          usedAt: null,
        },
        data: {
          usedAt: params.now,
        },
      });

      // 5. Revoke every session of the user in the database (reusing existing revoke-all logic)
      const revokedSessionIds = await this.revokeAllUserSessionsInDb(userId, params.now, tx);

      return {
        kind: 'OK',
        userId,
        revokedSessionIds,
      };
    });
  }

  /**
   * Claims a MAGIC or VERIFY_EMAIL token in a single atomic update statement.
   * Requires usedAt to be null and expiresAt > now.
   * If claimed successfully, marks emailVerifiedAt if not already verified.
   * Returns claimed user and token record, or null if token is used, expired, unknown or wrong-type.
   */
  async claimMagicOrVerifyToken(params: {
    tokenHash: string;
    now: Date;
  }): Promise<ClaimedTokenResult | null> {
    return this.db.$transaction(async (tx) => {
      // 1. Atomic claim: single update statement ensuring usedAt is null and not expired
      const claimed = await tx.oneTimeToken.updateMany({
        where: {
          tokenHash: params.tokenHash,
          type: { in: ['MAGIC', 'VERIFY_EMAIL'] },
          usedAt: null,
          expiresAt: { gt: params.now },
        },
        data: {
          usedAt: params.now,
        },
      });

      if (claimed.count !== 1) {
        return null;
      }

      // 2. Fetch the claimed record with associated user
      const tokenRecord = await tx.oneTimeToken.findUnique({
        where: { tokenHash: params.tokenHash },
        include: { user: true },
      });

      if (!tokenRecord || !tokenRecord.user) {
        return null;
      }

      // 3. Mark email as verified if not yet verified
      if (!tokenRecord.user.emailVerifiedAt) {
        await tx.user.update({
          where: { id: tokenRecord.user.id },
          data: { emailVerifiedAt: params.now },
        });
        tokenRecord.user.emailVerifiedAt = params.now;
      }

      return {
        user: tokenRecord.user,
        token: tokenRecord,
      };
    });
  }

  /**
   * Atomically claims a MAGIC or VERIFY_EMAIL token, marks emailVerifiedAt if not verified,
   * AND creates the auth session and initial refresh token all in ONE database transaction.
   * If any step fails (or if session creation throws), the entire transaction rolls back,
   * leaving usedAt: null so the user is not locked out on retry.
   */
  async redeemTokenAndCreateSession(params: {
    tokenHash: string;
    now: Date;
    deviceId?: string | null;
  }): Promise<{ user: User; session: AuthSession; rawRefreshToken: string } | null> {
    return this.db.$transaction(async (tx) => {
      // 1. Atomic claim: single update statement ensuring usedAt is null and not expired
      const claimed = await tx.oneTimeToken.updateMany({
        where: {
          tokenHash: params.tokenHash,
          type: { in: ['MAGIC', 'VERIFY_EMAIL'] },
          usedAt: null,
          expiresAt: { gt: params.now },
        },
        data: {
          usedAt: params.now,
        },
      });

      if (claimed.count !== 1) {
        return null;
      }

      // 2. Fetch the claimed record with associated user
      const tokenRecord = await tx.oneTimeToken.findUnique({
        where: { tokenHash: params.tokenHash },
        include: { user: true },
      });

      if (!tokenRecord || !tokenRecord.user) {
        return null;
      }

      // 3. Mark email as verified if not yet verified
      if (!tokenRecord.user.emailVerifiedAt) {
        await tx.user.update({
          where: { id: tokenRecord.user.id },
          data: { emailVerifiedAt: params.now },
        });
        tokenRecord.user.emailVerifiedAt = params.now;
      }

      // 4. Create session and initial refresh token inside the same transaction
      const sessionResult = await this.createSessionAndRefreshToken(
        {
          userId: tokenRecord.user.id,
          deviceId: params.deviceId,
          now: params.now,
        },
        tx,
      );

      return {
        user: tokenRecord.user,
        session: sessionResult.session,
        rawRefreshToken: sessionResult.rawRefreshToken,
      };
    });
  }

  /**
   * Revokes an AuthSession in the database and marks any unused refresh tokens as used.
   * Idempotent: safe to call multiple times.
   */
  async revokeSessionInDb(sessionId: string, now: Date, client?: GlobalDbClient): Promise<void> {
    const execute = async (tx: GlobalDbClient) => {
      await tx.authSession.updateMany({
        where: { id: sessionId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.refreshToken.updateMany({
        where: { sessionId, usedAt: null },
        data: { usedAt: now },
      });
    };

    if (client) {
      return execute(client);
    }
    return this.db.$transaction(execute);
  }

  /**
   * Revokes all active AuthSessions for a user and marks all unused refresh tokens as used.
   * Returns the list of revoked session IDs so the caller can write them to Redis after commit.
   */
  async revokeAllUserSessionsInDb(
    userId: string,
    now: Date,
    client?: GlobalDbClient,
  ): Promise<string[]> {
    const execute = async (tx: GlobalDbClient) => {
      const activeSessions = await tx.authSession.findMany({
        where: { userId, revokedAt: null },
        select: { id: true },
      });

      await tx.authSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });

      await tx.refreshToken.updateMany({
        where: {
          session: { userId },
          usedAt: null,
        },
        data: { usedAt: now },
      });

      return activeSessions.map((s) => s.id);
    };

    if (client) {
      return execute(client);
    }
    return this.db.$transaction(execute);
  }

  /**
   * Performs refresh token rotation and reuse detection in a single database transaction.
   * - Atomic claim: single updateMany whose where clause requires:
   *   1. tokenHash matches
   *   2. usedAt is null
   *   3. expiresAt is in the future (gt now)
   *   4. session is not revoked (session.revokedAt is null)
   * - If claimed: creates next refresh token in the same session and family (30-day lifetime).
   * - If not claimed: reads the row to determine whether it is REUSED or INVALID.
   *   If token was already used: revokes the whole family inside the transaction.
   *   If token is unknown, expired, or session is already revoked: returns INVALID.
   */
  async rotateRefreshToken(params: {
    tokenHash: string;
    now: Date;
  }): Promise<RotateRefreshTokenResult> {
    return this.db.$transaction(async (tx) => {
      // 1. Atomic claim carrying all 4 conditions
      const claimed = await tx.refreshToken.updateMany({
        where: {
          tokenHash: params.tokenHash,
          usedAt: null,
          expiresAt: { gt: params.now },
          session: { revokedAt: null },
        },
        data: {
          usedAt: params.now,
        },
      });

      // 2. One read afterwards to derive outcome and load session/user context
      const row = await tx.refreshToken.findUnique({
        where: { tokenHash: params.tokenHash },
        include: { session: true },
      });

      // 3. Claim succeeded: issue next refresh token
      if (claimed.count === 1) {
        if (!row || !row.session) {
          return { kind: 'INVALID' };
        }

        const nextRawRefreshToken = newSecretToken();
        const nextTokenHash = hashToken(nextRawRefreshToken);
        const nextExpiresAt = new Date(params.now.getTime() + 30 * 24 * 60 * 60 * 1000); // 30 days per decision 0005

        await tx.refreshToken.create({
          data: {
            id: nanoid(),
            sessionId: row.sessionId,
            tokenHash: nextTokenHash,
            expiresAt: nextExpiresAt,
            usedAt: null,
          },
        });

        return {
          kind: 'OK',
          sessionId: row.sessionId,
          userId: row.session.userId,
          nextRawRefreshToken,
        };
      }

      // 4. Claim failed (claimed.count === 0): derive whether REUSED or INVALID
      if (!row || !row.session) {
        return { kind: 'INVALID' };
      }

      if (row.expiresAt <= params.now) {
        return { kind: 'INVALID' };
      }

      if (row.session.revokedAt !== null) {
        return { kind: 'INVALID' };
      }

      if (row.usedAt !== null) {
        // Token was already used -> Reuse detection!
        await tx.authSession.update({
          where: { id: row.sessionId },
          data: { revokedAt: params.now },
        });
        await tx.refreshToken.updateMany({
          where: { sessionId: row.sessionId, usedAt: null },
          data: { usedAt: params.now },
        });
        return { kind: 'REUSED', sessionId: row.sessionId };
      }

      return { kind: 'INVALID' };
    });
  }
}

