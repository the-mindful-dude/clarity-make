import { failure, success } from "@repo/core/client";
import type { ApplicationError, Result } from "@repo/core/client";
import type {
  WorkspaceAuthorizationPort,
  WorkspaceMembershipPort,
  WorkspaceMembershipRepositoryPort,
  WorkspaceMembershipMutationOutcome,
  WorkspaceRole
} from "./contracts.js";

const FORBIDDEN: ApplicationError = {
  code: "WORKSPACE_MEMBERSHIP_FORBIDDEN",
  message: "The current Organization or Workspace role cannot perform this membership operation.",
  retryable: false
};
const NOT_FOUND_OR_CHANGED: ApplicationError = {
  code: "WORKSPACE_MEMBERSHIP_NOT_FOUND_OR_CHANGED",
  message: "The Workspace membership no longer matches the expected state.",
  retryable: true
};

export interface WorkspaceMembershipServiceDependencies {
  readonly authorization: WorkspaceAuthorizationPort;
  readonly repository: WorkspaceMembershipRepositoryPort;
}

export function createWorkspaceMembershipService(
  dependencies: WorkspaceMembershipServiceDependencies
): WorkspaceMembershipPort {
  return {
    async changeRole(input): Promise<Result<void>> {
      if (!input.workspaceId.trim() || !input.organizationId.trim() || !input.userId.trim()) {
        return failure(FORBIDDEN);
      }
      const allowedRoles = (["admin", "editor", "viewer"] as const).filter(role =>
        dependencies.authorization.canAssignRole({ context: input.context, role })
      );
      if (!allowedRoles.includes(input.currentRole) || !allowedRoles.includes(input.nextRole) ||
        input.currentRole === input.nextRole) return failure(FORBIDDEN);
      if (!input.actorId.trim()) return failure(FORBIDDEN);
      const changed = await dependencies.repository.changeRole({
        correlationId: input.correlationId,
        workspaceId: input.workspaceId,
        organizationId: input.organizationId,
        userId: input.userId,
        actorId: input.actorId,
        expectedRole: input.currentRole,
        nextRole: input.nextRole,
        allowedRoles
      });
      if (!changed.ok) return failure(changed.error);
      return membershipOutcome(changed.value);
    },

    async remove(input): Promise<Result<void>> {
      if (!input.workspaceId.trim() || !input.organizationId.trim() || !input.userId.trim()) {
        return failure(FORBIDDEN);
      }
      const allowedRoles = (["admin", "editor", "viewer"] as const).filter(role =>
        dependencies.authorization.canAssignRole({ context: input.context, role })
      );
      if (!allowedRoles.includes(input.targetRole)) return failure(FORBIDDEN);
      if (!input.actorId.trim()) return failure(FORBIDDEN);
      const removed = await dependencies.repository.remove({
        correlationId: input.correlationId,
        workspaceId: input.workspaceId,
        organizationId: input.organizationId,
        userId: input.userId,
        actorId: input.actorId,
        expectedRole: input.targetRole,
        allowedRoles
      });
      if (!removed.ok) return failure(removed.error);
      return membershipOutcome(removed.value);
    }
  };
}

export function isWorkspaceRole(value: unknown): value is WorkspaceRole {
  return value === "admin" || value === "editor" || value === "viewer";
}

function membershipOutcome(outcome: WorkspaceMembershipMutationOutcome): Result<void> {
  if (outcome === "changed") return success(undefined);
  if (outcome === "forbidden") return failure(FORBIDDEN);
  if (outcome === "last-admin") return failure({
    code: "WORKSPACE_LAST_ADMIN_REQUIRED",
    message: "A Workspace-scoped membership change cannot remove or demote its final explicit Workspace Admin.",
    retryable: false
  });
  return failure(NOT_FOUND_OR_CHANGED);
}
