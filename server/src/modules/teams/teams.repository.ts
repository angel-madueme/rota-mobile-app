import { getGlobal } from '../../lib/db.js';
import type { TeamStatus } from '../../generated/global/index.js';

export interface CreateTeamData {
  id: string;
  name: string;
  timeZone: string;
  ownerId: string;
  status: TeamStatus;
  shardIndex: number;
  membershipId: string;
}

/**
 * Creates a team and an OWNER membership in a single atomic transaction on the global database.
 * No writes are made to the shard databases.
 */
export async function createTeamWithMembership(data: CreateTeamData) {
  const prisma = getGlobal('write');
  return prisma.$transaction(async (tx) => {
    const team = await tx.team.create({
      data: {
        id: data.id,
        name: data.name,
        timeZone: data.timeZone,
        ownerId: data.ownerId,
        status: data.status,
        shardIndex: data.shardIndex,
      },
    });

    const membership = await tx.membership.create({
      data: {
        id: data.membershipId,
        teamId: data.id,
        userId: data.ownerId,
        role: 'OWNER',
      },
    });

    return { team, membership };
  });
}

/**
 * Fetches a team by id.
 */
export async function findTeamById(teamId: string) {
  const prisma = getGlobal('write');
  return prisma.team.findUnique({
    where: { id: teamId },
  });
}

/**
 * Updates a team's name and/or time zone.
 */
export async function updateTeam(teamId: string, data: { name?: string; timeZone?: string }) {
  const prisma = getGlobal('write');
  return prisma.team.update({
    where: { id: teamId },
    data,
  });
}

/**
 * Finds a membership for a specific user within a specific team.
 * Scoped strictly by teamId and userId.
 */
export async function findMembership(teamId: string, userId: string) {
  const prisma = getGlobal('write');
  return prisma.membership.findUnique({
    where: {
      teamId_userId: {
        teamId,
        userId,
      },
    },
    include: {
      team: true,
    },
  });
}

/**
 * Finds all memberships for a user, including basic team details.
 */
export async function findUserMemberships(userId: string) {
  const prisma = getGlobal('write');
  return prisma.membership.findMany({
    where: { userId },
    include: {
      team: {
        select: {
          id: true,
          name: true,
          timeZone: true,
          status: true,
          createdAt: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
}

/**
 * Fetches the team roster (members), including user info.
 * Scoped strictly by teamId.
 */
export async function findTeamMembers(teamId: string) {
  const prisma = getGlobal('write');
  return prisma.membership.findMany({
    where: { teamId },
    include: {
      user: {
        select: {
          id: true,
          email: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
}

/**
 * Fetches user verification status and profile info from the primary global database.
 */
export async function findUserById(userId: string) {
  const prisma = getGlobal('write');
  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      emailVerifiedAt: true,
      createdAt: true,
    },
  });
}
