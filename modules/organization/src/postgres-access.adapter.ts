import { failure, success } from "@repo/core/client";
import type { PersistencePort, Result } from "@repo/core/client";
import type { OrganizationAccessPort, OrganizationAuthorizationContext, OrganizationRole } from "./contracts.js";

interface OrganizationMembershipRow extends Record<string, unknown> {
  readonly role: string;
}

function isOrganizationRole(value: unknown): value is OrganizationRole {
  return value === "owner" || value === "admin" || value === "member";
}

export function createPostgresOrganizationAccessAdapter(
  persistence: PersistencePort
): OrganizationAccessPort {
  return {
    async getAuthorizationContext(input): Promise<Result<OrganizationAuthorizationContext | null>> {
      if (
        typeof input.organizationId !== "string" ||
        input.organizationId.trim().length === 0 ||
        input.organizationId.trim() !== input.organizationId ||
        typeof input.actorId !== "string" ||
        input.actorId.trim().length === 0 ||
        input.actorId.trim() !== input.actorId
      ) {
        return failure({
          code: "INVALID_ORGANIZATION_ACCESS_SCOPE",
          message: "Trusted actor and Organization identifiers are required to resolve access.",
          retryable: false
        });
      }

      const result = await persistence.query<OrganizationMembershipRow>({
        text: `SELECT "role"
          FROM "organization_memberships"
          WHERE "organization_id" = $1
            AND "user_id" = $2
          LIMIT 1`,
        values: [input.organizationId, input.actorId]
      });
      if (!result.ok) return failure(result.error);

      const row = result.value[0];
      if (!row) return success(null);
      if (!isOrganizationRole(row.role)) {
        return failure({
          code: "ORGANIZATION_ACCESS_ROW_INVALID",
          message: "A persisted Organization membership could not be decoded.",
          retryable: false
        });
      }

      return success({
        organizationId: input.organizationId,
        actorId: input.actorId,
        role: row.role
      });
    }
  };
}
