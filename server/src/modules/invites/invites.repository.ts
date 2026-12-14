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

export interface InvitePreviewRecord {
  email: string;
  role: Role;
  teamName: string;
}

export interface AcceptInviteParams {
  userId: string;
  tokenHash: string;
  membershipId: string;
  now: Date;
}

export interface AcceptInviteByIdParams {
  userId: string;
  inviteId: string;
  membershipId: string;
  now: Date;
}

export interface UserPendingInviteRecord {
  id: string;
  teamName: string;
  role: InviteRole;
}

export type ListUserPendingInvitesResult =
  | { kind: 'USER_NOT_FOUND' }
  | { kind: 'EMAIL_NOT_VERIFIED' }
  | { kind: 'OK'; invites: UserPendingInviteRecord[] };

export interface AcceptedMembershipRecord {
  id: string;
  teamId: string;
  userId: string;
  role: Role;
  createdAt: Date;
}

export interface AcceptedTeamSummary {
  id: string;
  name: string;
}

export type AcceptInviteResult =
  | { kind: 'USER_NOT_FOUND' }
  | { kind: 'EMAIL_NOT_VERIFIED' }
  | { kind: 'TOKEN_USED' }
  | { kind: 'WRONG_EMAIL' }
  | {
      kind: 'OK';
      membership: AcceptedMembershipRecord;
      team: AcceptedTeamSummary;
      membershipCreated: boolean;
    };

export type AcceptInviteByIdResult =
  | { kind: 'USER_NOT_FOUND' }
  | { kind: 'EMAIL_NOT_VERIFIED' }
  | { kind: 'NOT_FOUND' }
  | { kind: 'TOKEN_USED' }
  | {
      kind: 'OK';
      membership: AcceptedMembershipRecord;
      team: AcceptedTeamSummary;
      membershipCreated: boolean;
    };

interface LockedInviteRow {
  id: string;
  teamId: string;
  email: string;
  role: Role;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
}

type GlobalTx = Parameters<Parameters<GlobalPrismaClient['$transaction']>[0]>[0];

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

  /**
   * Looks up a pending invite by token hash without modifying or consuming it.
   */
  async previewInvite(tokenHash: string, now: Date): Promise<InvitePreviewRecord | null> {
    const invite = await this.db.invite.findFirst({
      where: {
        tokenHash,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      select: {
        email: true,
        role: true,
        team: {
          select: {
            name: true,
          },
        },
      },
    });

    if (!invite) {
      return null;
    }

    return {
      email: invite.email,
      role: invite.role,
      teamName: invite.team.name,
    };
  }

  /**
   * Lists active pending invites addressed to the verified caller's lowercased email, newest first.
   */
  async listUserPendingInvites(userId: string, now: Date): Promise<ListUserPendingInvitesResult> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        emailVerifiedAt: true,
      },
    });

    if (!user) {
      return { kind: 'USER_NOT_FOUND' };
    }

    if (!user.emailVerifiedAt) {
      return { kind: 'EMAIL_NOT_VERIFIED' };
    }

    const invites = await this.db.invite.findMany({
      where: {
        email: user.email.trim().toLowerCase(),
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      select: {
        id: true,
        role: true,
        team: {
          select: {
            name: true,
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

    return {
      kind: 'OK',
      invites: invites.map((invite) => ({
        id: invite.id,
        teamName: invite.team.name,
        role: invite.role as InviteRole,
      })),
    };
  }

  private async completeLockedInviteAccept(
    tx: GlobalTx,
    userId: string,
    invite: LockedInviteRow,
    membershipId: string,
    now: Date,
  ): Promise<
    | { kind: 'TOKEN_USED' }
    | {
        kind: 'OK';
        membership: AcceptedMembershipRecord;
        team: AcceptedTeamSummary;
        membershipCreated: boolean;
      }
  > {
    const team = await tx.team.findUnique({
      where: { id: invite.teamId },
      select: { id: true, name: true },
    });

    if (!team) {
      return { kind: 'TOKEN_USED' };
    }

    const existingMembership = await tx.membership.findUnique({
      where: {
        teamId_userId: {
          teamId: invite.teamId,
          userId,
        },
      },
      select: {
        id: true,
        teamId: true,
        userId: true,
        role: true,
        createdAt: true,
      },
    });

    if (existingMembership) {
      await tx.invite.update({
        where: { id: invite.id },
        data: { acceptedAt: now },
      });
      return {
        kind: 'OK',
        membership: existingMembership,
        team,
        membershipCreated: false,
      };
    }

    const membership = await tx.membership.create({
      data: {
        id: membershipId,
        teamId: invite.teamId,
        userId,
        role: invite.role,
        createdAt: now,
      },
      select: {
        id: true,
        teamId: true,
        userId: true,
        role: true,
        createdAt: true,
      },
    });

    await tx.invite.update({
      where: { id: invite.id },
      data: { acceptedAt: now },
    });

    return {
      kind: 'OK',
      membership,
      team,
      membershipCreated: true,
    };
  }

  /**
   * Atomically validates caller verification, locks the invite row by token hash, verifies the email
   * binding, and either preserves an existing membership or creates one while marking acceptedAt.
   */
  async acceptInvite(params: AcceptInviteParams): Promise<AcceptInviteResult> {
    return this.db.$transaction(async (tx) => {
      // Read caller fresh from primary global DB; check verification before touching any invite row.
      const user = await tx.user.findUnique({
        where: { id: params.userId },
        select: {
          id: true,
          email: true,
          emailVerifiedAt: true,
        },
      });

      if (!user) {
        return { kind: 'USER_NOT_FOUND' };
      }

      if (!user.emailVerifiedAt) {
        return { kind: 'EMAIL_NOT_VERIFIED' };
      }

      // Lock invite row first so parallel accept requests serialize cleanly on the same token.
      const lockedInvites = await tx.$queryRaw<LockedInviteRow[]>`
        SELECT
          id,
          team_id AS "teamId",
          email,
          role,
          expires_at AS "expiresAt",
          accepted_at AS "acceptedAt",
          revoked_at AS "revokedAt"
        FROM invites
        WHERE token_hash = ${params.tokenHash}
        FOR UPDATE
      `;

      const invite = lockedInvites[0];
      if (
        !invite ||
        invite.acceptedAt !== null ||
        invite.revokedAt !== null ||
        new Date(invite.expiresAt).getTime() <= params.now.getTime()
      ) {
        return { kind: 'TOKEN_USED' };
      }

      if (user.email.trim().toLowerCase() !== invite.email.trim().toLowerCase()) {
        return { kind: 'WRONG_EMAIL' };
      }

      return this.completeLockedInviteAccept(tx, user.id, invite, params.membershipId, params.now);
    });
  }

  /**
   * Atomically accepts an invite by id for the signed-in user when the invite belongs to their verified email.
   * Returns NOT_FOUND for unseen/wrong-email invites and TOKEN_USED for own expired/used/revoked invites.
   */
  async acceptInviteById(params: AcceptInviteByIdParams): Promise<AcceptInviteByIdResult> {
    return this.db.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: params.userId },
        select: {
          id: true,
          email: true,
          emailVerifiedAt: true,
        },
      });

      if (!user) {
        return { kind: 'USER_NOT_FOUND' };
      }

      if (!user.emailVerifiedAt) {
        return { kind: 'EMAIL_NOT_VERIFIED' };
      }

      const lockedInvites = await tx.$queryRaw<LockedInviteRow[]>`
        SELECT
          id,
          team_id AS "teamId",
          email,
          role,
          expires_at AS "expiresAt",
          accepted_at AS "acceptedAt",
          revoked_at AS "revokedAt"
        FROM invites
        WHERE id = ${params.inviteId}
        FOR UPDATE
      `;

      const invite = lockedInvites[0];
      // Check ownership before status so callers never probe another user's invite state.
      if (!invite || user.email.trim().toLowerCase() !== invite.email.trim().toLowerCase()) {
        return { kind: 'NOT_FOUND' };
      }

      if (
        invite.acceptedAt !== null ||
        invite.revokedAt !== null ||
        new Date(invite.expiresAt).getTime() <= params.now.getTime()
      ) {
        return { kind: 'TOKEN_USED' };
      }

      return this.completeLockedInviteAccept(tx, user.id, invite, params.membershipId, params.now);
    });
  }
}
