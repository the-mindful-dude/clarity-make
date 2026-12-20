import { failure, success } from "@repo/core/client";
import type { ActorContext, PersistencePort, Result } from "@repo/core/client";
import type { ProjectAccessPort, ProjectSummary } from "./contracts.js";

interface ProjectRow extends Record<string, unknown> {
  id: string;
  name: string;
  workspace_id: string;
  updated_at: string;
}

const INVALID_SCOPE = {
  code: "PROJECT_ACCESS_SCOPE_INVALID",
  message: "A valid actor and a bounded list of Workspace IDs are required.",
  retryable: false
} as const;
const INVALID_ROW = {
  code: "PROJECT_ACCESS_ROW_INVALID",
  message: "A persisted project summary could not be decoded.",
  retryable: false
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validScope(actor: ActorContext, workspaceIds: readonly string[]): boolean {
  return typeof actor?.actorId === "string" &&
    actor.actorId.trim().length > 0 &&
    actor.actorId.length <= 200 &&
    Array.isArray(workspaceIds) &&
    workspaceIds.length > 0 &&
    workspaceIds.length <= 500 &&
    workspaceIds.every(id => typeof id === "string" && UUID.test(id)) &&
    new Set(workspaceIds).size === workspaceIds.length;
}

function decode(rows: readonly ProjectRow[]): Result<readonly ProjectSummary[]> {
  const projects: ProjectSummary[] = [];
  for (const row of rows) {
    if (
      typeof row.id !== "string" || !UUID.test(row.id) ||
      typeof row.name !== "string" || row.name.trim().length === 0 ||
      typeof row.workspace_id !== "string" || !UUID.test(row.workspace_id) ||
      typeof row.updated_at !== "string" || !Number.isFinite(Date.parse(row.updated_at))
    ) return failure(INVALID_ROW);
    projects.push({ id: row.id, name: row.name, workspaceId: row.workspace_id, updatedAt: row.updated_at });
  }
  return success(projects);
}

/**
 * Lists the existing workflow-backed project records strictly within the
 * authenticated actor's persisted Workspace membership scope.
 *
 * Workspace membership is the authorization boundary; workflow ownership is
 * deliberately not used as a substitute for Workspace access.
 */
export function createPostgresProjectAccessAdapter(
  persistence: PersistencePort
): ProjectAccessPort {
  return {
    async listAccessibleProjects(actor, workspaceIds) {
      if (!validScope(actor, workspaceIds)) return failure(INVALID_SCOPE);
      const result = await persistence.query<ProjectRow>({
        text: `SELECT "id", "name", "workspace_id", "updated_at"::text AS "updated_at"
          FROM "workflows"
          WHERE "workspace_id" = ANY($1::uuid[])
          ORDER BY "workflows"."updated_at" DESC, "workflows"."id" ASC`,
        values: [workspaceIds]
      });
      if (!result.ok) {
        return failure({
          code: "PROJECT_ACCESS_UNAVAILABLE",
          message: "Accessible projects could not be loaded.",
          retryable: result.error.retryable
        });
      }
      return decode(result.value);
    }
  };
}
