/**
 * Seat limit for newly created teams on the Starter entry plan (PRD FR-BILL-01).
 * In Milestone 5, dynamic billing plan lookup replaces this constant.
 */
export const TEAM_ENTRY_PLAN_SEAT_LIMIT = 5;

/**
 * Invite links expire after 7 days (PRD FR-TEAM-02, security.md section 2).
 */
export const INVITE_EXPIRY_DAYS = 7;

export const INVITE_EXPIRY_MS = INVITE_EXPIRY_DAYS * 24 * 60 * 60 * 1000;
