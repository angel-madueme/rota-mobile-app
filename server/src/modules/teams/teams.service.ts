import { nanoid } from 'nanoid';
import { config } from '../../config/env.js';
import { assignShardIndex } from '../../lib/shard-routing.js';
import { AppError } from '../../lib/errors.js';
import {
  ROSTER_CACHE_TTL_SECONDS,
  type CacheOptions,
  buildRosterCacheKey,
  buildRosterVersionKey,
  getCacheVersion,
  getCachedJson,
  setCachedJson,
} from '../../lib/cache.js';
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

export interface TeamMemberDto {
  id: string;
  userId: string;
  role: string;
  createdAt: string;
  user: {
    id: string;
    email: string;
  };
}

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

/**
 * Returns the team's active roster, backed by the per-team versioned Redis cache
 * (rosterver:<teamId> + roster:<teamId>:v<version>, 5-minute TTL).
 * Membership verification (404 for non-members) runs in middleware before reaching here.
 */
export async function getTeamMembers(
  teamId: string,
  cacheOptions: CacheOptions = {},
): Promise<TeamMemberDto[]> {
  const versionKey = buildRosterVersionKey(teamId);
  const version = await getCacheVersion(versionKey, cacheOptions);
  const cacheKey = version !== null ? buildRosterCacheKey(teamId, version) : null;

  if (cacheKey !== null) {
    const cached = await getCachedJson<TeamMemberDto[]>(cacheKey, cacheOptions);
    if (cached !== null) {
      return cached;
    }
  }

  const members = await findTeamMembers(teamId);
  const dtos: TeamMemberDto[] = members.map((m) => ({
    id: m.id,
    userId: m.userId,
    role: m.role,
    createdAt: m.createdAt.toISOString(),
    user: {
      id: m.user.id,
      email: m.user.email,
    },
  }));

  if (cacheKey !== null) {
    await setCachedJson(cacheKey, dtos, ROSTER_CACHE_TTL_SECONDS, cacheOptions);
  }

  return dtos;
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
