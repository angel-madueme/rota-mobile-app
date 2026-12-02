import { getGlobal } from '../../lib/db.js';
import type { PrismaClient as GlobalPrismaClient, Role } from '../../generated/global/index.js';

export type AssignableMemberRole = Extract<Role, 'MANAGER' | 'STAFF'>;

export interface MemberRecord {
  id: string;
  teamId: string;
  userId: string;
  role: Role;
  createdAt: Date;
}

export type UpdateMemberRoleResult =
  | { kind: 'NOT_FOUND' }
  | { kind: 'OWNER_PROTECTED' }
  | { kind: 'OK'; membership: MemberRecord };

export type RemoveMemberResult =
  | { kind: 'NOT_FOUND' }
  | { kind: 'OWNER_PROTECTED' }
  | { kind: 'OK'; id: string; userId: string };

const MEMBERSHIP_SELECT = {
  id: true,
  teamId: true,
  userId: true,
  role: true,
  createdAt: true,
} as const;

export class MembersRepository {
  constructor(private readonly db: GlobalPrismaClient = getGlobal('write')) {}

  /**
   * Locks the target membership row in the primary global database, verifies Owner protections,
   * and updates the role to MANAGER or STAFF atomically (no-op if unchanged).
   */
  async updateMemberRole(params: {
    teamId: string;
    userId: string;
    role: AssignableMemberRole;
  }): Promise<UpdateMemberRoleResult> {
    return this.db.$transaction(async (tx) => {
      // Lock the target membership row first so concurrent role changes/removals serialize cleanly.
      const lockedMemberships = await tx.$queryRaw<Array<MemberRecord>>`
        SELECT
          id,
          team_id AS "teamId",
          user_id AS "userId",
          role,
          created_at AS "createdAt"
        FROM memberships
        WHERE team_id = ${params.teamId} AND user_id = ${params.userId}
        FOR UPDATE
      `;
      const targetMembership = lockedMemberships[0];
      if (!targetMembership) {
        return { kind: 'NOT_FOUND' };
      }

      const team = await tx.team.findUnique({
        where: { id: params.teamId },
        select: { id: true, ownerId: true },
      });
      if (!team) {
        return { kind: 'NOT_FOUND' };
      }

      // Re-check Owner protections after acquiring the lock so the team always keeps its Owner.
      if (targetMembership.role === 'OWNER' || team.ownerId === params.userId) {
        return { kind: 'OWNER_PROTECTED' };
      }

      if ((params.role as Role) === 'OWNER') {
        return { kind: 'OWNER_PROTECTED' };
      }

      if (targetMembership.role === params.role) {
        return {
          kind: 'OK',
          membership: targetMembership,
        };
      }

      const updatedMembership = await tx.membership.update({
        where: {
          teamId_userId: {
            teamId: params.teamId,
            userId: params.userId,
          },
        },
        data: { role: params.role },
        select: MEMBERSHIP_SELECT,
      });

      return {
        kind: 'OK',
        membership: updatedMembership,
      };
    });
  }

  /**
   * Locks the target membership row in the primary global database, verifies Owner protections,
   * and deletes only that team's membership row (leaving user, sessions, and other teams intact).
   */
  async removeMember(teamId: string, userId: string): Promise<RemoveMemberResult> {
    return this.db.$transaction(async (tx) => {
      // Lock the target membership row so concurrent remove / role-change / Owner-protection checks serialize.
      const lockedMemberships = await tx.$queryRaw<Array<MemberRecord>>`
        SELECT
          id,
          team_id AS "teamId",
          user_id AS "userId",
          role,
          created_at AS "createdAt"
        FROM memberships
        WHERE team_id = ${teamId} AND user_id = ${userId}
        FOR UPDATE
      `;
      const targetMembership = lockedMemberships[0];
      if (!targetMembership) {
        return { kind: 'NOT_FOUND' };
      }

      const team = await tx.team.findUnique({
        where: { id: teamId },
        select: { id: true, ownerId: true },
      });
      if (!team) {
        return { kind: 'NOT_FOUND' };
      }

      // Re-check Owner protections after locking so the Owner can never be removed.
      if (targetMembership.role === 'OWNER' || team.ownerId === userId) {
        return { kind: 'OWNER_PROTECTED' };
      }

      await tx.membership.delete({
        where: {
          teamId_userId: {
            teamId,
            userId,
          },
        },
      });

      return {
        kind: 'OK',
        id: targetMembership.id,
        userId: targetMembership.userId,
      };
    });
  }
}
