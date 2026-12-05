import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { findMembership } from '../modules/teams/teams.repository.js';
import type { Team, Role } from '../generated/global/index.js';
import type { TeamScope } from '../lib/shard-routing.js';

export interface TeamContext {
  teamId: string;
  membershipId: string;
  role: Role;
  team: Team;
  scope: TeamScope;
}

declare global {
  namespace Express {
    interface Request {
      teamContext?: TeamContext;
    }
  }
}

export const ROLE_HIERARCHY: Record<Role, number> = {
  OWNER: 3,
  MANAGER: 2,
  STAFF: 1,
};

/**
 * Team Context middleware (Step 8 of backend architecture pipeline).
 * - Loads caller's membership from the primary global database on every request (never cached, N-13).
 * - Path parameter `teamId` is the source of truth (never trust body, N-05).
 * - If user has no membership in team (or team doesn't exist), responds with 404 NOT_FOUND.
 *   (Never 403, so existence is not revealed - PRD FR-PERM-02, Rule N-05).
 * - Attaches `req.teamContext = { teamId, membershipId, role, team }`.
 */
export function requireTeamContext(): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.auth?.userId) {
      res.status(401).json({
        error: {
          code: 'UNAUTHENTICATED',
          message: 'Authentication required',
        },
      });
      return;
    }

    const teamId = req.params.teamId;
    if (!teamId) {
      res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: 'Team not found',
        },
      });
      return;
    }

    const membership = await findMembership(teamId, req.auth.userId);
    if (!membership || !membership.team) {
      res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: 'Team not found',
        },
      });
      return;
    }

    req.teamContext = {
      teamId: membership.teamId,
      membershipId: membership.id,
      role: membership.role,
      team: membership.team,
      scope: {
        teamId: membership.teamId,
        shardIndex: membership.team.shardIndex,
      },
    };

    next();
  };
}

/**
 * Role authorization middleware (Step 10 of backend architecture pipeline).
 * - Requires caller's role to be at least `minimumRole`.
 * - Hierarchy: OWNER > MANAGER > STAFF.
 * - Rejects below-minimum roles with 403 FORBIDDEN.
 */
export function requireRole(minimumRole: Role): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.teamContext) {
      res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: 'Team not found',
        },
      });
      return;
    }

    const callerRole = req.teamContext.role;
    if (ROLE_HIERARCHY[callerRole] < ROLE_HIERARCHY[minimumRole]) {
      res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: 'Insufficient permissions',
        },
      });
      return;
    }

    next();
  };
}
