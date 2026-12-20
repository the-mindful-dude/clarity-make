import { failure, success } from "@repo/core/client";
import type { ActorContext, PersistencePort, PersistenceSession, Result } from "@repo/core/client";
import type { ProjectCommandPort, ProjectLifecycleStatus, ProjectMutationResult } from "./contracts.js";
interface ProjectRow extends Record<string, unknown> { id: string; name: string; workspace_id: string; status: string; updated_at: string; }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUSES: readonly ProjectLifecycleStatus[] = ["draft", "active", "archived"];
const INVALID_INPUT = { code: "PROJECT_INPUT_INVALID", message: "A valid actor and project input are required.", retryable: false } as const;
const FORBIDDEN = { code: "PROJECT_WORKSPACE_FORBIDDEN", message: "The authenticated actor cannot modify projects in this Workspace.", retryable: false } as const;
const NOT_FOUND = { code: "PROJECT_NOT_FOUND_OR_FORBIDDEN", message: "The project does not exist or is not accessible to the authenticated actor.", retryable: false } as const;
const TRANSITION_INVALID = { code: "PROJECT_TRANSITION_INVALID", message: "The requested project lifecycle transition is not allowed.", retryable: false } as const;
const VERSION_CONFLICT = { code: "PROJECT_VERSION_CONFLICT", message: "The project changed after it was loaded. Refresh it and retry the change.", retryable: false } as const;
const PROJECT_ARCHIVED = { code: "PROJECT_ARCHIVED", message: "Archived projects are read-only. Restore the project before changing its metadata.", retryable: false } as const;
function validActor(actor: ActorContext): boolean { return typeof actor?.actorId === "string" && UUID.test(actor.actorId); }
function validName(name: unknown): name is string { return typeof name === "string" && name.trim().length > 0 && name.trim().length <= 160; }
function validDescription(value: unknown): boolean { return value === null || (typeof value === "string" && value.length <= 10000); }
function normalizeDescription(value: string | null | undefined): string | null { return typeof value === "string" ? (value.trim() || null) : null; }
function validExpectedUpdatedAt(value: unknown): value is string { return typeof value === "string" && value.length <= 64 && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:[+-]\d{2}(?::?\d{2})?|Z)$/.test(value) && Number.isFinite(Date.parse(value)); }
function decode(row: ProjectRow): Result<ProjectMutationResult> {
  if (typeof row.id !== "string" || !UUID.test(row.id) || typeof row.name !== "string" || !row.name.trim() ||
      typeof row.workspace_id !== "string" || !UUID.test(row.workspace_id) ||
      typeof row.status !== "string" || !STATUSES.includes(row.status as ProjectLifecycleStatus) ||
      typeof row.updated_at !== "string" || !validExpectedUpdatedAt(row.updated_at)) {
    return failure({ code: "PROJECT_ROW_INVALID", message: "The persisted project could not be decoded.", retryable: false });
  }
  return success({ id: row.id, name: row.name, workspaceId: row.workspace_id, status: row.status as ProjectLifecycleStatus, updatedAt: row.updated_at });
}
async function requireEditor(session: PersistenceSession, workspaceId: string, actorId: string): Promise<boolean> {
  const rows = await session.query({
    text: `SELECT "role" FROM "workspace_memberships"
      WHERE "workspace_id" = $1::uuid AND "user_id" = $2::uuid
        AND "role" IN ('admin', 'editor') FOR SHARE`,
    values: [workspaceId, actorId]
  });
  return rows.length === 1;
}
async function requireWorkspaceAdmin(session: PersistenceSession, workspaceId: string, actorId: string): Promise<boolean> {
  const rows = await session.query({
    text: `SELECT "role" FROM "workspace_memberships"
      WHERE "workspace_id" = $1::uuid AND "user_id" = $2::uuid AND "role" = 'admin'
      FOR SHARE`,
    values: [workspaceId, actorId]
  });
  return rows.length === 1;
}
async function runMutation(persistence: PersistencePort, work: (session: PersistenceSession) => Promise<Result<ProjectMutationResult>>): Promise<Result<ProjectMutationResult>> {
  const result = await persistence.transaction(work);
  if (!result.ok) return failure({ code: "PROJECT_PERSISTENCE_UNAVAILABLE", message: "The project change could not be completed.", retryable: result.error.retryable });
  return result.value;
}
/** Workspace membership is checked and locked inside the same transaction as every project write. */
export function createPostgresProjectCommandAdapter(persistence: PersistencePort): ProjectCommandPort {
  return {
    async create(actor, input) {
      const name = typeof input?.name === "string" ? input.name.trim() : "";
      const description = normalizeDescription(input?.description);
      if (!validActor(actor) || !UUID.test(input?.workspaceId ?? "") || !validName(name) || !validDescription(description)) return failure(INVALID_INPUT);
      return runMutation(persistence, async session => {
        if (!await requireEditor(session, input.workspaceId, actor.actorId)) return failure(FORBIDDEN);
        const rows = await session.query<ProjectRow>({
          text: `INSERT INTO "workflows" ("user_id", "workspace_id", "name", "description", "status", "is_active", "runs")
            VALUES ($1::uuid, $2::uuid, $3, $4, 'draft', false, 0)
            RETURNING "id", "name", "workspace_id", "status", "updated_at"::text AS "updated_at"`,
          values: [actor.actorId, input.workspaceId, name, description]
        });
        return rows[0] ? decode(rows[0]) : failure({ code: "PROJECT_CREATE_FAILED", message: "The project could not be created.", retryable: false });
      });
    },
    async update(actor, input) {
      if (!validActor(actor) || !UUID.test(input?.projectId ?? "") || !validExpectedUpdatedAt(input?.expectedUpdatedAt) ||
          (input.name === undefined && input.description === undefined) ||
          (input.name !== undefined && !validName(input.name)) ||
          (input.description !== undefined && !validDescription(input.description))) return failure(INVALID_INPUT);
      return runMutation(persistence, async session => {
        const existing = await session.query<ProjectRow>({
          text: `SELECT "id", "name", "workspace_id", "status" FROM "workflows" WHERE "id" = $1::uuid FOR UPDATE`,
          values: [input.projectId]
        });
        const current = existing[0];
        if (!current || !UUID.test(String(current.workspace_id))) return failure(NOT_FOUND);
        if (!await requireEditor(session, current.workspace_id, actor.actorId)) return failure(NOT_FOUND);
        if (current.status === "archived") return failure(PROJECT_ARCHIVED);
        if (current.status !== "draft" && current.status !== "active") return failure({ code: "PROJECT_ROW_INVALID", message: "The persisted project could not be decoded.", retryable: false });
        const assignments: string[] = [];
        const values: unknown[] = [input.projectId];
        if (input.name !== undefined) { values.push(input.name.trim()); assignments.push(`"name" = $${values.length}`); }
        if (input.description !== undefined) { values.push(normalizeDescription(input.description)); assignments.push('"description" = ' + String.fromCharCode(36) + values.length); }
        values.push(current.workspace_id);
        const workspaceParameter = values.length;
        values.push(input.expectedUpdatedAt);
        assignments.push('"updated_at" = now()');
        const rows = await session.query<ProjectRow>({
          text: `UPDATE "workflows" SET ${assignments.join(", ")}
            WHERE "id" = $1::uuid AND "workspace_id" = $${workspaceParameter}::uuid
              AND "updated_at" = $${values.length}::timestamptz
            RETURNING "id", "name", "workspace_id", "status", "updated_at"::text AS "updated_at"`,
          values
        });
        return rows[0] ? decode(rows[0]) : failure(VERSION_CONFLICT);
      });
    },
    async transition(actor, input) {
      if (!validActor(actor) || !UUID.test(input?.projectId ?? "") || !input || !STATUSES.includes(input.status) || !validExpectedUpdatedAt(input.expectedUpdatedAt)) return failure(INVALID_INPUT);
      return runMutation(persistence, async session => {
        const existing = await session.query<ProjectRow>({
          text: `SELECT "id", "name", "workspace_id", "status" FROM "workflows" WHERE "id" = $1::uuid FOR UPDATE`,
          values: [input.projectId]
        });
        const current = existing[0];
        if (!current || !UUID.test(String(current.workspace_id))) return failure(NOT_FOUND);
        const authorized = input.status === "archived"
          ? await requireWorkspaceAdmin(session, current.workspace_id, actor.actorId)
          : await requireEditor(session, current.workspace_id, actor.actorId);
        if (!authorized) return failure(input.status === "archived" ? FORBIDDEN : NOT_FOUND);
        const allowed: Record<ProjectLifecycleStatus, readonly ProjectLifecycleStatus[]> = {
          draft: ["active", "archived"], active: ["draft", "archived"], archived: ["draft"]
        };
        if (!STATUSES.includes(current.status as ProjectLifecycleStatus) || !allowed[current.status as ProjectLifecycleStatus].includes(input.status)) return failure(TRANSITION_INVALID);
        const rows = await session.query<ProjectRow>({
          text: `UPDATE "workflows" SET "status" = $2::workflow_status, "is_active" = ($2 = 'active'), "updated_at" = now()
            WHERE "id" = $1::uuid AND "workspace_id" = $3::uuid AND "updated_at" = $4::timestamptz
            RETURNING "id", "name", "workspace_id", "status", "updated_at"::text AS "updated_at"`,
          values: [input.projectId, input.status, current.workspace_id, input.expectedUpdatedAt]
        });
        return rows[0] ? decode(rows[0]) : failure(VERSION_CONFLICT);
      });
    }
  };
}
 + values.length); }
        values.push(current.workspace_id);
        const workspaceParameter = values.length;
        values.push(input.expectedUpdatedAt);
        assignments.push('"updated_at" = now()');
        const rows = await session.query<ProjectRow>({
          text: `UPDATE "workflows" SET ${assignments.join(", ")}
            WHERE "id" = $1::uuid AND "workspace_id" = $${workspaceParameter}::uuid
              AND "updated_at" = $${values.length}::timestamptz
            RETURNING "id", "name", "workspace_id", "status", "updated_at"::text AS "updated_at"`,
          values
        });
        return rows[0] ? decode(rows[0]) : failure(VERSION_CONFLICT);
      });
    },
    async transition(actor, input) {
      if (!validActor(actor) || !UUID.test(input?.projectId ?? "") || !input || !STATUSES.includes(input.status) || !validExpectedUpdatedAt(input.expectedUpdatedAt)) return failure(INVALID_INPUT);
      return runMutation(persistence, async session => {
        const existing = await session.query<ProjectRow>({
          text: `SELECT "id", "name", "workspace_id", "status" FROM "workflows" WHERE "id" = $1::uuid FOR UPDATE`,
          values: [input.projectId]
        });
        const current = existing[0];
        if (!current || !UUID.test(String(current.workspace_id))) return failure(NOT_FOUND);
        const authorized = input.status === "archived"
          ? await requireWorkspaceAdmin(session, current.workspace_id, actor.actorId)
          : await requireEditor(session, current.workspace_id, actor.actorId);
        if (!authorized) return failure(input.status === "archived" ? FORBIDDEN : NOT_FOUND);
        const allowed: Record<ProjectLifecycleStatus, readonly ProjectLifecycleStatus[]> = {
          draft: ["active", "archived"], active: ["draft", "archived"], archived: ["draft"]
        };
        if (!STATUSES.includes(current.status as ProjectLifecycleStatus) || !allowed[current.status as ProjectLifecycleStatus].includes(input.status)) return failure(TRANSITION_INVALID);
        const rows = await session.query<ProjectRow>({
          text: `UPDATE "workflows" SET "status" = $2::workflow_status, "is_active" = ($2 = 'active'), "updated_at" = now()
            WHERE "id" = $1::uuid AND "workspace_id" = $3::uuid AND "updated_at" = $4::timestamptz
            RETURNING "id", "name", "workspace_id", "status", "updated_at"::text AS "updated_at"`,
          values: [input.projectId, input.status, current.workspace_id, input.expectedUpdatedAt]
        });
        return rows[0] ? decode(rows[0]) : failure(VERSION_CONFLICT);
      });
    }
  };
}
