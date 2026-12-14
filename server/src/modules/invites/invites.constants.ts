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

/**
 * Invite preview and accept rate limits (Decision 0039, PRD Section 12.5).
 */
export const INVITE_PREVIEW_IP_LIMIT = 30;
export const INVITE_ACCEPT_IP_LIMIT = 30;
export const INVITE_ACCEPT_USER_LIMIT = 20;
export const INVITE_PENDING_LIST_IP_LIMIT = 60;
export const INVITE_PENDING_LIST_USER_LIMIT = 60;
export const INVITE_PREVIEW_ACCEPT_WINDOW_SECONDS = 3600;
