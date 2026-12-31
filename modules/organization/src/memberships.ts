import { failure, success } from "@repo/core/client";
import type { ApplicationError, Result } from "@repo/core/client";
import type {
  OrganizationAuthorizationPort,
  OrganizationMembershipPort,
  OrganizationMembershipRepositoryPort,
  OrganizationRole
} from "./contracts.js";

const FORBIDDEN: ApplicationError = {
  code: "ORGANIZATION_MEMBERSHIP_FORBIDDEN",
  message: "The current Organization role cannot perform this membership operation.",
  retryable: false
};
const NOT_FOUND_OR_CHANGED: ApplicationError = {
  code: "ORGANIZATION_MEMBERSHIP_NOT_FOUND_OR_CHANGED",
  message: "The Organization membership no longer matches the expected state.",
  retryable: true
};
const INVALID_TARGET: ApplicationError = {
  code: "ORGANIZATION_MEMBERSHIP_INVALID_TARGET",
  message: "A different, existing Organization member must be selected.",
  retryable: false
};

export interface OrganizationMembershipServiceDependencies {
  readonly authorization: OrganizationAuthorizationPort;
  readonly repository: OrganizationMembershipRepositoryPort;
}

export function createOrganizationMembershipService(
  dependencies: OrganizationMembershipServiceDependencies
): OrganizationMembershipPort {
  return {
    async changeRole(input): Promise<Result<void>> {
      if (!input.context.organizationId.trim() || !input.context.actorId.trim() || !input.userId.trim() ||
        !dependencies.authorization.canChangeMemberRole({
          context: input.context,
          currentRole: input.currentRole,
          nextRole: input.nextRole
        })) return failure(FORBIDDEN);
      const changed = await dependencies.repository.changeRole({
        organizationId: input.context.organizationId,
        userId: input.userId,
        actorId: input.context.actorId,
        correlationId: input.correlationId,
        expectedRole: input.currentRole,
        nextRole: input.nextRole
      });
      if (!changed.ok) return failure(changed.error);
      return changed.value ? success(undefined) : failure(NOT_FOUND_OR_CHANGED);
    },

    async remove(input): Promise<Result<void>> {
      if (!input.context.organizationId.trim() || !input.context.actorId.trim() || !input.userId.trim() ||
        !dependencies.authorization.canRemoveMember({
          context: input.context,
          targetRole: input.targetRole
        })) return failure(FORBIDDEN);
      const removed = await dependencies.repository.remove({
        organizationId: input.context.organizationId,
        userId: input.userId,
        actorId: input.context.actorId,
        correlationId: input.correlationId,
        expectedRole: input.targetRole
      });
      if (!removed.ok) return failure(removed.error);
      return removed.value ? success(undefined) : failure(NOT_FOUND_OR_CHANGED);
    },

    async transferOwnership(input): Promise<Result<void>> {
      if (!input.context.organizationId.trim() ||
        !input.context.actorId.trim() ||
        !input.nextOwnerId.trim() ||
        input.context.actorId === input.nextOwnerId) return failure(INVALID_TARGET);
      if (!dependencies.authorization.canTransferOwnership(input.context)) {
        return failure(FORBIDDEN);
      }
      const transferred = await dependencies.repository.transferOwnership({
        organizationId: input.context.organizationId,
        currentOwnerId: input.context.actorId,
        nextOwnerId: input.nextOwnerId,
        actorId: input.context.actorId,
        correlationId: input.correlationId
      });
      if (!transferred.ok) return failure(transferred.error);
      return transferred.value ? success(undefined) : failure(NOT_FOUND_OR_CHANGED);
    }
  };
}

export function isOrganizationRole(value: unknown): value is OrganizationRole {
  return value === "owner" || value === "admin" || value === "member";
}
