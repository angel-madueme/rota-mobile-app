import { nanoid } from 'nanoid';
import { getGlobal } from '../../lib/db.js';
import type { PrismaClient as GlobalPrismaClient, Role } from '../../generated/global/index.js';

export type InviteRole = Extract<Role, 'MANAGER' | 'STAFF'>;

export interface PendingInviteRecord {
  id: string;
  teamId: string;
  email: string;
  role: Role;
  expiresAt: Date;
  createdAt: Date;
}

export interface CreateOrRefreshInviteParams {
  teamId: string;
  email: string;
  role: InviteRole;
  tokenHash: string;
  expiresAt: Date;
  seatLimit: number;
  now: Date;
}

export type CreateOrRefreshInviteResult =
  | { kind: 'TEAM_NOT_FOUND' }
  | { kind: 'ALREADY_MEMBER' }
  | { kind: 'SEAT_LIMIT_REACHED'; seatLimit: number; seatsInUse: number }
  | { kind: 'OK'; invite: PendingInviteRecord; teamName: string; refreshed: boolean };

const INVITE_SELECT = {
  id: true,
  teamId: true,
  email: true,
  role: true,
  expiresAt: true,
  createdAt: true,
} as const;

export class InvitesRepository {
  constructor(private readonly db: GlobalPrismaClient = getGlobal('write')) {}

  /**
   * Acquires an exclusive row lock on the team, validates membership and seat capacity,
   * and either refreshes an existing pending invite for the same email or inserts a new one.
   */
  async createOrRefreshInvite(
    params: CreateOrRefreshInviteParams,
  ): Promise<CreateOrRefreshInviteResult> {
    const normalizedEmail = params.email.trim().toLowerCase();

    return this.db.$transaction(async (tx) => {
      // Lock the team row first so concurrent invite requests serialize seat accounting (PRD FR-TEAM-02).
      const lockedTeams = await tx.$queryRaw<Array<{ id: string; name: string }>>`
        SELECT id, name FROM teams WHERE id = ${params.teamId} FOR UPDATE
      `;
      const lockedTeam = lockedTeams[0];
      if (!lockedTeam) {
        return { kind: 'TEAM_NOT_FOUND' };
      }

      // Reject emails that already belong to an active member of this team.
      const existingUser = await tx.user.findUnique({
        where: { email: normalizedEmail },
        select: { id: true },
      });
      if (existingUser) {
        const existingMembership = await tx.membership.findUnique({
          where: {
            teamId_userId: {
              teamId: params.teamId,
              userId: existingUser.id,
            },
          },
          select: { id: true },
        });
        if (existingMembership) {
          return { kind: 'ALREADY_MEMBER' };
        }
      }

      // Check for an active pending invite on this email; refreshing reuses its existing seat.
      const existingPendingInvite = await tx.invite.findFirst({
        where: {
          teamId: params.teamId,
          email: normalizedEmail,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: params.now },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true },
      });

      if (existingPendingInvite) {
        const updatedInvite = await tx.invite.update({
          where: { id: existingPendingInvite.id },
          data: {
            role: params.role,
            tokenHash: params.tokenHash,
            expiresAt: params.expiresAt,
          },
          select: INVITE_SELECT,
        });
        return {
          kind: 'OK',
          invite: updatedInvite,
          teamName: lockedTeam.name,
          refreshed: true,
        };
      }

      const [activeMemberCount, pendingInviteCount] = await Promise.all([
        tx.membership.count({ where: { teamId: params.teamId } }),
        tx.invite.count({
          where: {
            teamId: params.teamId,
            acceptedAt: null,
            revokedAt: null,
            expiresAt: { gt: params.now },
          },
        }),
      ]);

      const seatsInUse = activeMemberCount + pendingInviteCount;
      if (seatsInUse + 1 > params.seatLimit) {
        return {
          kind: 'SEAT_LIMIT_REACHED',
          seatLimit: params.seatLimit,
          seatsInUse,
        };
      }

      const createdInvite = await tx.invite.create({
        data: {
          id: nanoid(),
          teamId: params.teamId,
          email: normalizedEmail,
          role: params.role,
          tokenHash: params.tokenHash,
          expiresAt: params.expiresAt,
        },
        select: INVITE_SELECT,
      });

      return {
        kind: 'OK',
        invite: createdInvite,
        teamName: lockedTeam.name,
        refreshed: false,
      };
    });
  }

  /**
   * Lists active pending (unaccepted, unrevoked, unexpired) invites for a team, newest first.
   */
  async listPendingInvites(teamId: string, now: Date): Promise<PendingInviteRecord[]> {
    return this.db.invite.findMany({
      where: {
        teamId,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      select: INVITE_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  /**
   * Revokes a pending invite scoped to teamId. Returns true when a pending invite was updated.
   */
  async revokePendingInvite(teamId: string, inviteId: string, now: Date): Promise<boolean> {
    const result = await this.db.invite.updateMany({
      where: {
        id: inviteId,
        teamId,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        revokedAt: now,
      },
    });
    return result.count > 0;
  }

  /**
   * Loads an inviter's email address for invite notification context.
   */
  async findInviterEmail(userId: string): Promise<string | undefined> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });
    return user?.email;
  }
}
