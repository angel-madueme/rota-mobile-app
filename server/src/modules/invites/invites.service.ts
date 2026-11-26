import { AppError } from '../../lib/errors.js';
import { newSecretToken, hashToken } from '../../lib/tokens.js';
import { Clock, systemClock } from '../../lib/clock.js';
import { INVITE_EXPIRY_MS, TEAM_ENTRY_PLAN_SEAT_LIMIT } from './invites.constants.js';
import {
  InvitesRepository,
  type InviteRole,
  type PendingInviteRecord,
} from './invites.repository.js';
import type { CreateInviteInput } from './invites.schema.js';

export interface CreateInviteOutcome {
  invite: PendingInviteRecord;
  rawToken: string;
  teamName: string;
  inviterEmail?: string;
}

export class InvitesService {
  constructor(
    private readonly repo: InvitesRepository = new InvitesRepository(),
    private readonly clock: Clock = systemClock,
  ) {}

  /**
   * Creates or refreshes a pending invite for a team within seat limits.
   * Returns the created/updated invite record alongside token and email context.
   */
  async prepareInvite(
    teamId: string,
    invitedByUserId: string,
    input: CreateInviteInput,
  ): Promise<CreateInviteOutcome> {
    const now = this.clock.now();
    const rawToken = newSecretToken();
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(now.getTime() + INVITE_EXPIRY_MS);
    const email = input.email.trim().toLowerCase();

    const result = await this.repo.createOrRefreshInvite({
      teamId,
      email,
      role: input.role as InviteRole,
      tokenHash,
      expiresAt,
      seatLimit: TEAM_ENTRY_PLAN_SEAT_LIMIT,
      now,
    });

    if (result.kind === 'TEAM_NOT_FOUND') {
      throw new AppError('NOT_FOUND', 404, 'Team not found');
    }

    if (result.kind === 'ALREADY_MEMBER') {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        'That email already belongs to a member of this team.',
      );
    }

    if (result.kind === 'SEAT_LIMIT_REACHED') {
      throw new AppError(
        'SEAT_LIMIT_REACHED',
        409,
        `Team seat limit reached (${result.seatsInUse} of ${result.seatLimit} seats in use)`,
      );
    }

    const inviterEmail = await this.repo.findInviterEmail(invitedByUserId);

    return {
      invite: result.invite,
      rawToken,
      teamName: result.teamName,
      inviterEmail,
    };
  }

  /**
   * Lists pending invites for the given team, newest first.
   */
  async listPendingInvites(teamId: string): Promise<PendingInviteRecord[]> {
    const now = this.clock.now();
    return this.repo.listPendingInvites(teamId, now);
  }

  /**
   * Revokes a pending invite owned by the specified team.
   */
  async revokePendingInvite(teamId: string, inviteId: string): Promise<{ id: string; revoked: true }> {
    const now = this.clock.now();
    const revoked = await this.repo.revokePendingInvite(teamId, inviteId, now);
    if (!revoked) {
      throw new AppError('NOT_FOUND', 404, 'Invite not found');
    }
    return { id: inviteId, revoked: true };
  }
}
