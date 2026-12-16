import { failure, success } from "@repo/core/client";
import type { PersistencePort } from "@repo/core/client";
import type { OrganizationMembershipRepositoryPort } from "./contracts.js";

interface MembershipRow extends Record<string, unknown> {
  user_id: string;
  role: "owner" | "admin" | "member";
}

export function createPostgresOrganizationMembershipRepository(
  persistence: PersistencePort
): OrganizationMembershipRepositoryPort {
  return {
    async changeRole(input) {
      if (input.expectedRole === "owner" || input.nextRole === "owner") {
        return success(false);
      }
      const result = await persistence.query<MembershipRow>({
        text: `UPDATE "organization_memberships"
          SET "role" = $4
          WHERE "organization_id" = $1
            AND "user_id" = $2
            AND "role" = $3
            AND "role" <> 'owner'
          RETURNING "user_id", "role"`,
        values: [
          input.organizationId,
          input.userId,
          input.expectedRole,
          input.nextRole
        ]
      });
      if (!result.ok) return failure(result.error);
      return success(result.value.length === 1);
    },

    async remove(input) {
      if (input.expectedRole === "owner") return success(false);
      const result = await persistence.query<MembershipRow>({
        text: `DELETE FROM "organization_memberships"
          WHERE "organization_id" = $1
            AND "user_id" = $2
            AND "role" = $3
            AND "role" <> 'owner'
          RETURNING "user_id", "role"`,
        values: [input.organizationId, input.userId, input.expectedRole]
      });
      if (!result.ok) return failure(result.error);
      return success(result.value.length === 1);
    },

    async transferOwnership(input) {
      if (input.currentOwnerId === input.nextOwnerId) return success(false);
      const transaction = await persistence.transaction(async (session) => {
        // The Organization row is the serialization point for ownership changes.
        await session.query({
          text: `SELECT "id" FROM "organizations" WHERE "id" = $1 FOR UPDATE`,
          values: [input.organizationId]
        });
        const members = await session.query<MembershipRow>({
          text: `SELECT "user_id", "role"
            FROM "organization_memberships"
            WHERE "organization_id" = $1
              AND "user_id" IN ($2, $3)
            FOR UPDATE`,
          values: [input.organizationId, input.currentOwnerId, input.nextOwnerId]
        });
        const currentOwner = members.find(member => member.user_id === input.currentOwnerId);
        const nextOwner = members.find(member => member.user_id === input.nextOwnerId);
        if (!currentOwner || currentOwner.role !== "owner" ||
          !nextOwner || nextOwner.role === "owner") return false;

        // Demote first to satisfy the partial unique one-owner index.
        const demoted = await session.query<{ user_id: string }>({
          text: `UPDATE "organization_memberships"
            SET "role" = 'admin'
            WHERE "organization_id" = $1
              AND "user_id" = $2
              AND "role" = 'owner'
            RETURNING "user_id"`,
          values: [input.organizationId, input.currentOwnerId]
        });
        if (demoted.length !== 1) throw new Error("Current Organization Owner changed during ownership transfer");

        const promoted = await session.query<{ user_id: string }>({
          text: `UPDATE "organization_memberships"
            SET "role" = 'owner'
            WHERE "organization_id" = $1
              AND "user_id" = $2
              AND "role" IN ('admin', 'member')
            RETURNING "user_id"`,
          values: [input.organizationId, input.nextOwnerId]
        });
        if (promoted.length !== 1) throw new Error("Target Organization member changed during ownership transfer");
        return true;
      });
      return transaction.ok ? success(transaction.value) : failure(transaction.error);
    }
  };
}
