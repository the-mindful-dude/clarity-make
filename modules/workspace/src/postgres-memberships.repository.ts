import { failure, success } from "@repo/core/client";
import type { PersistencePort } from "@repo/core/client";
import type { WorkspaceMembershipRepositoryPort } from "./contracts.js";

interface MembershipRow extends Record<string, unknown> {
  user_id: string;
  role: "admin" | "editor" | "viewer";
}

export function createPostgresWorkspaceMembershipRepository(
  persistence: PersistencePort
): WorkspaceMembershipRepositoryPort {
  return {
    async changeRole(input) {
      if (!input.allowedRoles.includes(input.expectedRole) ||
        !input.allowedRoles.includes(input.nextRole) ||
        input.expectedRole === input.nextRole) return success(false);
      const result = await persistence.query<MembershipRow>({
        text: `UPDATE "workspace_memberships"
          SET "role" = $5
          WHERE "workspace_id" = $1
            AND "organization_id" = $2
            AND "user_id" = $3
            AND "role" = $4
            AND "role" = ANY($6::text[])
            AND $5 = ANY($6::text[])
          RETURNING "user_id", "role"`,
        values: [
          input.workspaceId,
          input.organizationId,
          input.userId,
          input.expectedRole,
          input.nextRole,
          input.allowedRoles
        ]
      });
      if (!result.ok) return failure(result.error);
      return success(result.value.length === 1);
    },

    async remove(input) {
      if (!input.allowedRoles.includes(input.expectedRole)) return success(false);
      const result = await persistence.query<MembershipRow>({
        text: `DELETE FROM "workspace_memberships"
          WHERE "workspace_id" = $1
            AND "organization_id" = $2
            AND "user_id" = $3
            AND "role" = $4
            AND "role" = ANY($5::text[])
          RETURNING "user_id", "role"`,
        values: [
          input.workspaceId,
          input.organizationId,
          input.userId,
          input.expectedRole,
          input.allowedRoles
        ]
      });
      if (!result.ok) return failure(result.error);
      return success(result.value.length === 1);
    }
  };
}
