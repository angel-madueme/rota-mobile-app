import { nanoid } from 'nanoid';
import { getGlobal } from '../../lib/db.js';
import type { PrismaClient as GlobalPrismaClient } from '../../generated/global/index.js';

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

  async createUserWithVerificationToken(data: CreateUserData): Promise<CreatedUserWithToken> {
    const userId = nanoid();
    const tokenId = nanoid();

    return this.db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          id: userId,
          email: data.email.toLowerCase(),
          passwordHash: data.passwordHash,
          emailVerifiedAt: null,
        },
      });

      const token = await tx.oneTimeToken.create({
        data: {
          id: tokenId,
          userId: user.id,
          type: 'VERIFY_EMAIL',
          tokenHash: data.tokenHash,
          expiresAt: data.expiresAt,
          usedAt: null,
        },
      });

      return {
        userId: user.id,
        tokenId: token.id,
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
}
