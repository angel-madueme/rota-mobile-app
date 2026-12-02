import { AppError } from '../../lib/errors.js';
import {
  MembersRepository,
  type AssignableMemberRole,
  type MemberRecord,
} from './members.repository.js';
import type { UpdateMemberRoleInput } from './members.schema.js';

const OWNER_PROTECTION_MESSAGE = 'This action is not allowed for the team owner';

export class MembersService {
  constructor(private readonly repo: MembersRepository = new MembersRepository()) {}

  /**
   * Changes a non-owner team member's role to MANAGER or STAFF.
   * No-op if the member already holds the requested role.
   */
  async updateMemberRole(
    teamId: string,
    userId: string,
    input: UpdateMemberRoleInput,
  ): Promise<{ membership: MemberRecord }> {
    const result = await this.repo.updateMemberRole({
      teamId,
      userId,
      role: input.role as AssignableMemberRole,
    });

    if (result.kind === 'NOT_FOUND') {
      throw new AppError('NOT_FOUND', 404, 'Member not found');
    }

    if (result.kind === 'OWNER_PROTECTED') {
      throw new AppError('FORBIDDEN', 403, OWNER_PROTECTION_MESSAGE);
    }

    return { membership: result.membership };
  }

  /**
   * Removes a non-owner member from the specified team.
   * Deletes only the membership row (Milestone 3 adds shift/swap/activity cleanup).
   */
  async removeMember(
    teamId: string,
    userId: string,
  ): Promise<{ id: string; userId: string; removed: true }> {
    const result = await this.repo.removeMember(teamId, userId);

    if (result.kind === 'NOT_FOUND') {
      throw new AppError('NOT_FOUND', 404, 'Member not found');
    }

    if (result.kind === 'OWNER_PROTECTED') {
      throw new AppError('FORBIDDEN', 403, OWNER_PROTECTION_MESSAGE);
    }

    return {
      id: result.id,
      userId: result.userId,
      removed: true,
    };
  }
}
