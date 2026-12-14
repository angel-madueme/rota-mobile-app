import { nanoid } from 'nanoid';
import { AppError } from '../../lib/errors.js';
import { newSecretToken, hashToken } from '../../lib/tokens.js';
import { Clock, systemClock } from '../../lib/clock.js';
import {
  type CacheOptions,
  buildRosterVersionKey,
  bumpCacheVersion,
} from '../../lib/cache.js';
import { EmailQueue, defaultEmailQueue } from '../../lib/email/queue.js';
import { logger } from '../../lib/logger.js';
import { INVITE_EXPIRY_MS, TEAM_ENTRY_PLAN_SEAT_LIMIT } from './invites.constants.js';
import {
  InvitesRepository,
  type AcceptInviteByIdResult,
  type AcceptInviteResult,
  type AcceptedMembershipRecord,
  type InvitePreviewRecord,
  type InviteRole,
  type PendingInviteRecord,
  type UserPendingInviteRecord,
} from './invites.repository.js';
import type { CreateInviteInput, InviteTokenInput } from './invites.schema.js';

export interface CreateInviteOutcome {
  invite: PendingInviteRecord;
  rawToken: string;
  teamName: string;
  inviterEmail?: string;
}

export interface AcceptInviteOutcome {
  membership: AcceptedMembershipRecord;
  team: {
    id: string;
    name: string;
  };
}

export class InvitesService {
  constructor(
    private readonly repo: InvitesRepository = new InvitesRepository(),
    private readonly emailQueue: EmailQueue = defaultEmailQueue,
    private readonly clock: Clock = systemClock,
    private readonly cacheOptions: CacheOptions = {},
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
   * Creates or refreshes an invite and enqueues its invite email outside the HTTP request tick.
   */
  async createInvite(
    teamId: string,
    invitedByUserId: string,
    input: CreateInviteInput,
  ): Promise<PendingInviteRecord> {
    const outcome = await this.prepareInvite(teamId, invitedByUserId, input);

    try {
      await this.emailQueue.add('TEAM_INVITE', {
        to: outcome.invite.email,
        template: 'TEAM_INVITE',
        token: outcome.rawToken,
        teamName: outcome.teamName,
        inviterEmail: outcome.inviterEmail,
        role: outcome.invite.role as InviteRole,
      });
    } catch (err) {
      logger.warn(
        { err, teamId, inviteId: outcome.invite.id },
        'Failed to queue invite email',
      );
    }

    return outcome.invite;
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

  /**
   * Previews a pending invite without modifying or consuming the token.
   */
  async previewInvite(input: InviteTokenInput): Promise<InvitePreviewRecord> {
    const now = this.clock.now();
    const tokenHash = hashToken(input.token.trim());
    const preview = await this.repo.previewInvite(tokenHash, now);
    if (!preview) {
      throw new AppError('TOKEN_USED', 410, 'This link is no longer valid');
    }
    return preview;
  }

  private async finishInviteAcceptance(
    result: Exclude<AcceptInviteResult | AcceptInviteByIdResult, { kind: 'WRONG_EMAIL' | 'NOT_FOUND' }>,
    verificationErrorMessage: string,
  ): Promise<AcceptInviteOutcome> {
    if (result.kind === 'USER_NOT_FOUND') {
      throw new AppError('UNAUTHENTICATED', 401, 'Authentication required');
    }

    if (result.kind === 'EMAIL_NOT_VERIFIED') {
      throw new AppError('EMAIL_NOT_VERIFIED', 403, verificationErrorMessage);
    }

    if (result.kind === 'TOKEN_USED') {
      throw new AppError('TOKEN_USED', 410, 'This link is no longer valid');
    }

    if (result.membershipCreated) {
      await bumpCacheVersion(buildRosterVersionKey(result.team.id), this.cacheOptions);
    }

    return {
      membership: result.membership,
      team: result.team,
    };
  }

  /**
   * Lists pending, unrevoked, unexpired invites for the signed-in user's verified email, newest first.
   */
  async listUserPendingInvites(userId: string): Promise<UserPendingInviteRecord[]> {
    const now = this.clock.now();
    const result = await this.repo.listUserPendingInvites(userId, now);

    if (result.kind === 'USER_NOT_FOUND') {
      throw new AppError('UNAUTHENTICATED', 401, 'Authentication required');
    }

    if (result.kind === 'EMAIL_NOT_VERIFIED') {
      throw new AppError(
        'EMAIL_NOT_VERIFIED',
        403,
        'Email verification required to view invites',
      );
    }

    return result.invites;
  }

  /**
   * Accepts an invite for the verified signed-in user in a single locked transaction,
   * and bumps the team's roster cache version strictly after commit when a membership is created.
   */
  async acceptInvite(userId: string, input: InviteTokenInput): Promise<AcceptInviteOutcome> {
    const now = this.clock.now();
    const tokenHash = hashToken(input.token.trim());
    const membershipId = nanoid();

    const result = await this.repo.acceptInvite({
      userId,
      tokenHash,
      membershipId,
      now,
    });

    if (result.kind === 'WRONG_EMAIL') {
      throw new AppError(
        'FORBIDDEN',
        403,
        'This invite was sent to a different email address.',
      );
    }

    return this.finishInviteAcceptance(result, 'Email verification required to accept an invite');
  }

  /**
   * Accepts an invite by id for the signed-in verified user when the invite belongs to their email.
   */
  async acceptInviteById(userId: string, inviteId: string): Promise<AcceptInviteOutcome> {
    const now = this.clock.now();
    const membershipId = nanoid();

    const result = await this.repo.acceptInviteById({
      userId,
      inviteId,
      membershipId,
      now,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new AppError('NOT_FOUND', 404, 'Invite not found');
    }

    return this.finishInviteAcceptance(result, 'Email verification required to accept an invite');
  }
}
