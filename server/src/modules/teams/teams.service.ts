import { nanoid } from 'nanoid';
import { config } from '../../config/env.js';
import { assignShardIndex } from '../../lib/shard-routing.js';
import { AppError } from '../../lib/errors.js';
import {
  createTeamWithMembership,
  findTeamById,
  updateTeam as repoUpdateTeam,
  findTeamMembers,
  findUserMemberships,
  findUserById,
} from './teams.repository.js';
import { TEAM_INITIAL_STATUS } from './teams.constants.js';
import type { CreateTeamInput, UpdateTeamInput } from './teams.schema.js';

export async function createTeam(userId: string, input: CreateTeamInput) {
  const user = await findUserById(userId);
  if (!user) {
    throw new AppError('UNAUTHENTICATED', 401, 'User not found');
  }

  // PRD FR-TEAM-01 & FR-AUTH-07: The caller must have a verified email to create a team.
  if (!user.emailVerifiedAt) {
    throw new AppError('EMAIL_NOT_VERIFIED', 403, 'Email verification required to create a team');
  }

  const teamId = nanoid();
  const membershipId = nanoid();
  const shardIndex = assignShardIndex(teamId, config.SHARD_COUNT);

  const { team, membership } = await createTeamWithMembership({
    id: teamId,
    name: input.name,
    timeZone: input.timeZone,
    ownerId: userId,
    status: TEAM_INITIAL_STATUS,
    shardIndex,
    membershipId,
  });

  return {
    id: team.id,
    name: team.name,
    timeZone: team.timeZone,
    status: team.status,
    role: membership.role,
    createdAt: team.createdAt,
  };
}

export async function getTeam(teamId: string) {
  const team = await findTeamById(teamId);
  if (!team) {
    throw new AppError('NOT_FOUND', 404, 'Team not found');
  }
  return {
    id: team.id,
    name: team.name,
    timeZone: team.timeZone,
    status: team.status,
    createdAt: team.createdAt,
  };
}

export async function updateTeam(teamId: string, input: UpdateTeamInput) {
  const team = await repoUpdateTeam(teamId, input);
  return {
    id: team.id,
    name: team.name,
    timeZone: team.timeZone,
    status: team.status,
    createdAt: team.createdAt,
  };
}

export async function getTeamMembers(teamId: string) {
  const members = await findTeamMembers(teamId);
  return members.map((m) => ({
    id: m.id,
    userId: m.userId,
    role: m.role,
    createdAt: m.createdAt,
    user: {
      id: m.user.id,
      email: m.user.email,
    },
  }));
}

export async function getMyProfileAndTeams(userId: string) {
  const user = await findUserById(userId);
  if (!user) {
    throw new AppError('UNAUTHENTICATED', 401, 'User not found');
  }

  const memberships = await findUserMemberships(userId);

  return {
    user: {
      id: user.id,
      email: user.email,
      emailVerifiedAt: user.emailVerifiedAt,
      createdAt: user.createdAt,
    },
    memberships: memberships.map((m) => ({
      id: m.id,
      teamId: m.teamId,
      role: m.role,
      createdAt: m.createdAt,
      team: {
        id: m.team.id,
        name: m.team.name,
        timeZone: m.team.timeZone,
        status: m.team.status,
        createdAt: m.team.createdAt,
      },
    })),
  };
}
