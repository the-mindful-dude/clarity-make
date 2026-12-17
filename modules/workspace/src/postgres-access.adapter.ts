import { failure, success } from "@repo/core/client";
import type { PersistencePort, Result } from "@repo/core/client";
import type {
  WorkspaceAccessPort,
  WorkspaceAuthorizationContext,
  WorkspaceRole
} from "./contracts.js";

interface WorkspaceAccessRow extends Record<string, unknown> {
  organization_member: boolean;
  organization_administrator: boolean;
  workspace_role: string | null;
}
interface WorkspaceIdRow extends Record<string, unknown> {
  workspace_id: string;
}

function mapAccessContext(row: WorkspaceAccessRow): Result<WorkspaceAuthorizationContext> {
  if (
    typeof row.organization_member !== "boolean" ||
    typeof row.organization_administrator !== "boolean" ||
    (row.workspace_role !== null &&
      row.workspace_role !== "admin" &&
      row.workspace_role !== "editor" &&
      row.workspace_role !== "viewer") ||
    (!row.organization_member && (row.organization_administrator || row.workspace_role !== null)) ||
    (row.organization_administrator && !row.organization_member)
  ) {
    return failure({
      code: "WORKSPACE_ACCESS_ROW_INVALID",
      message: "A persisted Workspace access record could not be decoded.",
      retryable: false
    });
  }
  return success({
    organizationMember: row.organization_member,
    organizationAdministrator: row.organization_administrator,
    role: row.workspace_role as WorkspaceRole | null
  });
}

function invalidIdentifier(value: string): boolean {
  return typeof value !== "string" || value.trim().length === 0 || value.trim() !== value;
}

export function createPostgresWorkspaceAccessAdapter(
  persistence: PersistencePort
): WorkspaceAccessPort {
  return {
    async listAccessibleWorkspaceIds(actorId: string) {
      if (invalidIdentifier(actorId)) {
        return failure({
          code: "INVALID_WORKSPACE_ACCESS_ACTOR",
          message: "A trusted actor ID is required to resolve Workspace access.",
          retryable: false
        });
      }
      const result = await persistence.query<WorkspaceIdRow>({
        text: `SELECT "workspace_memberships"."workspace_id"
          FROM "workspace_memberships"
          INNER JOIN "organization_memberships"
            ON "organization_memberships"."organization_id" = "workspace_memberships"."organization_id"
            AND "organization_memberships"."user_id" = "workspace_memberships"."user_id"
          WHERE "workspace_memberships"."user_id" = $1
          ORDER BY "workspace_memberships"."workspace_id" ASC`,
        values: [actorId]
      });
      if (!result.ok) return failure(result.error);
      if (result.value.some(row =>
        typeof row.workspace_id !== "string" ||
        row.workspace_id.length === 0 ||
        row.workspace_id.trim() !== row.workspace_id
      )) {
        return failure({
          code: "WORKSPACE_ACCESS_ROW_INVALID",
          message: "A persisted Workspace membership could not be decoded.",
          retryable: false
        });
      }
      return success(result.value.map(row => row.workspace_id));
    },

    async getWorkspaceAuthorizationContext(input) {
      if (invalidIdentifier(input.actorId) || invalidIdentifier(input.workspaceId)) {
        return failure({
          code: "INVALID_WORKSPACE_ACCESS_SCOPE",
          message: "Trusted actor and Workspace IDs are required to resolve access.",
          retryable: false
        });
      }
      const result = await persistence.query<WorkspaceAccessRow>({
        text: `SELECT
            ("organization_memberships"."user_id" IS NOT NULL) AS "organization_member",
            COALESCE("organization_memberships"."role" IN ('owner', 'admin'), false) AS "organization_administrator",
            "workspace_memberships"."role" AS "workspace_role"
          FROM "workspaces"
          LEFT JOIN "organization_memberships"
            ON "organization_memberships"."organization_id" = "workspaces"."organization_id"
            AND "organization_memberships"."user_id" = $2
          LEFT JOIN "workspace_memberships"
            ON "workspace_memberships"."workspace_id" = "workspaces"."id"
            AND "workspace_memberships"."organization_id" = "workspaces"."organization_id"
            AND "workspace_memberships"."user_id" = $2
          WHERE "workspaces"."id" = $1
          LIMIT 1`,
        values: [input.workspaceId, input.actorId]
      });
      if (!result.ok) return failure(result.error);
      const row = result.value[0];
      if (!row) return success(null);
      return mapAccessContext(row);
    },

    async getProjectAuthorizationContext(input) {
      if (invalidIdentifier(input.actorId) || invalidIdentifier(input.projectId)) {
        return failure({
          code: "INVALID_PROJECT_ACCESS_SCOPE",
          message: "Trusted actor and Project IDs are required to resolve Workspace access.",
          retryable: false
        });
      }
      const result = await persistence.query<WorkspaceAccessRow>({
        text: `SELECT
            ("organization_memberships"."user_id" IS NOT NULL) AS "organization_member",
            COALESCE("organization_memberships"."role" IN ('owner', 'admin'), false) AS "organization_administrator",
            "workspace_memberships"."role" AS "workspace_role"
          FROM "workflows"
          INNER JOIN "workspaces"
            ON "workspaces"."id" = "workflows"."workspace_id"
          LEFT JOIN "organization_memberships"
            ON "organization_memberships"."organization_id" = "workspaces"."organization_id"
            AND "organization_memberships"."user_id" = $2
          LEFT JOIN "workspace_memberships"
            ON "workspace_memberships"."workspace_id" = "workspaces"."id"
            AND "workspace_memberships"."organization_id" = "workspaces"."organization_id"
            AND "workspace_memberships"."user_id" = $2
          WHERE "workflows"."id" = $1
          LIMIT 1`,
        values: [input.projectId, input.actorId]
      });
      if (!result.ok) return failure(result.error);
      const row = result.value[0];
      if (!row) return success(null);
      return mapAccessContext(row);
    }
  };
}
