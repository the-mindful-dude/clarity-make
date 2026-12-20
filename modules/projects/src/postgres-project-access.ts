import { failure, success } from "@repo/core/client";
import type { ActorContext, PersistencePort, Result } from "@repo/core/client";
import type { ProjectAccessPort, ProjectPage, ProjectPageRequest, ProjectSummary } from "./contracts.js";
interface ProjectRow extends Record<string, unknown> { id: string; name: string; workspace_id: string; updated_at: string; description?: string | null; status?: string; created_at?: string; }
interface ProjectCursor { readonly updatedAt: string; readonly id: string; }
const INVALID_SCOPE = { code: "PROJECT_ACCESS_SCOPE_INVALID", message: "A valid actor and a bounded list of Workspace IDs are required.", retryable: false } as const;
const INVALID_PAGE = { code: "PROJECT_ACCESS_PAGE_INVALID", message: "The project page size or continuation cursor is invalid.", retryable: false } as const;
const INVALID_ROW = { code: "PROJECT_ACCESS_ROW_INVALID", message: "A persisted project summary could not be decoded.", retryable: false } as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:[+-]\d{2}(?::?\d{2})?|Z)$/;
function validScope(actor: ActorContext, workspaceIds: readonly string[]): boolean {
  return typeof actor?.actorId === "string" && UUID.test(actor.actorId) && Array.isArray(workspaceIds) &&
    workspaceIds.length <= 500 && workspaceIds.every(id => typeof id === "string" && UUID.test(id)) &&
    new Set(workspaceIds).size === workspaceIds.length;
}
function decodeCursor(value: unknown): ProjectCursor | null | false {
  if (value === undefined) return null;
  if (typeof value !== "string" || value.length === 0 || value.length > 256 || !/^[A-Za-z0-9_-]+$/.test(value)) return false;
  try {
    const decoded = Buffer.from(value, "base64url").toString("utf8");
    if (Buffer.from(decoded, "utf8").toString("base64url") !== value) return false;
    const separator = decoded.lastIndexOf("|");
    if (separator <= 0) return false;
    const updatedAt = decoded.slice(0, separator);
    const id = decoded.slice(separator + 1);
    if (!TIMESTAMP.test(updatedAt) || !Number.isFinite(Date.parse(updatedAt)) || !UUID.test(id)) return false;
    return { updatedAt, id };
  } catch { return false; }
}
function encodeCursor(row: ProjectSummary): string { return Buffer.from(`${row.updatedAt}|${row.id}`, "utf8").toString("base64url"); }
function validLimit(value: unknown): boolean { return value === undefined || (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 100); }
function decode(rows: readonly ProjectRow[]): Result<readonly ProjectSummary[]> {
  const projects: ProjectSummary[] = [];
  for (const row of rows) {
    if (typeof row.id !== "string" || !UUID.test(row.id) || typeof row.name !== "string" || row.name.trim().length === 0 ||
        typeof row.workspace_id !== "string" || !UUID.test(row.workspace_id) ||
        typeof row.updated_at !== "string" || !TIMESTAMP.test(row.updated_at) || !Number.isFinite(Date.parse(row.updated_at))) return failure(INVALID_ROW);
    projects.push({ id: row.id, name: row.name, workspaceId: row.workspace_id, updatedAt: row.updated_at });
  }
  return success(projects);
}
/** Stable keyset pagination over workflow-backed projects; cursors never grant access. */
export function createPostgresProjectAccessAdapter(persistence: PersistencePort): ProjectAccessPort {
  return {
    async listAccessibleProjects(actor, workspaceIds, page?: ProjectPageRequest) {
      if (!validScope(actor, workspaceIds)) return failure(INVALID_SCOPE);
      const limit = page?.limit ?? 50;
      const cursor = decodeCursor(page?.cursor);
      if (!validLimit(page?.limit) || cursor === false) return failure(INVALID_PAGE);
      if (workspaceIds.length === 0) return success({ items: [], nextCursor: null });
      const result = await persistence.query<ProjectRow>({
        text: `SELECT workflow."id", workflow."name", workflow."workspace_id", workflow."updated_at"::text AS "updated_at"
          FROM "workflows" AS workflow
          INNER JOIN "workspaces" AS workspace ON workspace."id" = workflow."workspace_id"
          INNER JOIN "workspace_memberships" AS membership
            ON membership."workspace_id" = workflow."workspace_id"
            AND membership."organization_id" = workspace."organization_id"
            AND membership."user_id" = $2::uuid
            AND membership."role" IN ('admin', 'editor', 'viewer')
          INNER JOIN "organization_memberships" AS organization_membership
            ON organization_membership."organization_id" = workspace."organization_id"
            AND organization_membership."user_id" = $2::uuid
          WHERE workflow."workspace_id" = ANY($1::uuid[])
            AND ($3::timestamptz IS NULL OR workflow."updated_at" < $3::timestamptz
              OR (workflow."updated_at" = $3::timestamptz AND workflow."id" > $4::uuid))
          ORDER BY workflow."updated_at" DESC, workflow."id" ASC
          LIMIT $5::integer`,
        values: [workspaceIds, actor.actorId, cursor?.updatedAt ?? null, cursor?.id ?? null, limit + 1]
      });
      if (!result.ok) return failure({ code: "PROJECT_ACCESS_UNAVAILABLE", message: "Accessible projects could not be loaded.", retryable: result.error.retryable });
      const decoded = decode(result.value);
      if (!decoded.ok) return decoded;
      const hasMore = decoded.value.length > limit;
      const items = hasMore ? decoded.value.slice(0, limit) : decoded.value;
      const last = items[items.length - 1];
      return success({ items, nextCursor: hasMore && last ? encodeCursor(last) : null });
    },
    async getAccessibleProject(actor, projectId) {
      if (typeof actor?.actorId !== "string" || !UUID.test(actor.actorId) || typeof projectId !== "string" || !UUID.test(projectId)) {
        return failure({ code: "PROJECT_ACCESS_INPUT_INVALID", message: "A valid actor and project ID are required.", retryable: false });
      }
      const result = await persistence.query<ProjectRow>({
        text: `SELECT workflow."id", workflow."name", workflow."workspace_id", workflow."description", workflow."status",
            workflow."created_at"::text AS "created_at", workflow."updated_at"::text AS "updated_at"
          FROM "workflows" AS workflow
          INNER JOIN "workspaces" AS workspace ON workspace."id" = workflow."workspace_id"
          INNER JOIN "workspace_memberships" AS membership
            ON membership."workspace_id" = workflow."workspace_id"
            AND membership."organization_id" = workspace."organization_id"
            AND membership."user_id" = $2::uuid
          INNER JOIN "organization_memberships" AS organization_membership
            ON organization_membership."organization_id" = workspace."organization_id"
            AND organization_membership."user_id" = $2::uuid
          WHERE workflow."id" = $1::uuid AND membership."role" IN ('admin', 'editor', 'viewer')
          LIMIT 1`,
        values: [projectId, actor.actorId]
      });
      if (!result.ok) return failure({ code: "PROJECT_ACCESS_UNAVAILABLE", message: "The project could not be loaded.", retryable: result.error.retryable });
      const row = result.value[0];
      if (!row) return failure({ code: "PROJECT_NOT_FOUND_OR_FORBIDDEN", message: "The project does not exist or is not accessible to the authenticated actor.", retryable: false });
      if (typeof row.id !== "string" || !UUID.test(row.id) || typeof row.name !== "string" || row.name.trim().length === 0 ||
          typeof row.workspace_id !== "string" || !UUID.test(row.workspace_id) || (row.description !== null && typeof row.description !== "string") ||
          typeof row.status !== "string" || !["draft", "active", "archived"].includes(row.status) ||
          typeof row.created_at !== "string" || !Number.isFinite(Date.parse(row.created_at)) ||
          typeof row.updated_at !== "string" || !Number.isFinite(Date.parse(row.updated_at))) {
        return failure({ code: "PROJECT_ACCESS_ROW_INVALID", message: "A persisted project detail could not be decoded.", retryable: false });
      }
      return success({ id: row.id, name: row.name, workspaceId: row.workspace_id, description: row.description ?? null,
        status: row.status as "draft" | "active" | "archived", createdAt: row.created_at, updatedAt: row.updated_at });
    }
  };
}
