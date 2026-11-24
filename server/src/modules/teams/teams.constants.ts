import type { TeamStatus } from '../../generated/global/index.js';

/**
 * Initial status for newly created teams.
 * In Milestone 2, teams start ACTIVE because billing arrives in Milestone 5 (decision record 0035).
 * In Milestone 5, this constant will be flipped to 'PENDING_PAYMENT'.
 */
export const TEAM_INITIAL_STATUS: TeamStatus = 'ACTIVE';
