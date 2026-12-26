import { randomUUID } from "node:crypto";
import { failure, success } from "@repo/core/client";
import type { ActorContext, DomainEvent, EventOutboxPort, PersistencePort, PersistenceSession, Result } from "@repo/core/client";
import { createPostgresEventOutboxTransactionAdapter } from "@repo/core/server";
import { PROJECT_CREATED_EVENT, PROJECT_LIFECYCLE_TRANSITIONED_EVENT, PROJECT_METADATA_UPDATED_EVENT } from "./events.js";
import type { ProjectCreatedPayload, ProjectLifecycleTransitionedPayload, ProjectMetadataUpdatedPayload } from "./events.js";
import type { ProjectCommandPort, ProjectLifecycleStatus, ProjectMutationResult } from "./contracts.js";

interface ProjectRow extends Record<string, unknown> {
  id: string;
  name: string;
  workspace_id: string;
  status: string;
  updated_at: string;
  description: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUSES: readonly ProjectLifecycleStatus[] = ["draft", "active", "archived"];
type TransactionalOutboxFactory = (session: PersistenceSession) => Pick<EventOutboxPort, "enqueue">;
async function enqueueAuditEvent(session: PersistenceSession, event: DomainEvent, outboxForSession: TransactionalOutboxFactory): Promise<void> {
  const result = await outboxForSession(session).enqueue(event);
  if (!result.ok) throw new Error(result.error.code);
}
function projectEvent<T>(type: string, actor: ActorContext, payload: T): DomainEvent<string, T> {
  return { id: randomUUID(), type, version: 1, occurredAt: new Date().toISOString(), correlationId: actor.correlationId, payload };
}
const INVALID_INPUT = {
  code: "PROJECT_INPUT_INVALID",
  message: "A valid actor and project input are required.",
  retryable: false
} as const;
const FORBIDDEN = {
  code: "PROJECT_WORKSPACE_FORBIDDEN",
  message: "The authenticated actor cannot modify projects in this Workspace.",
  retryable: false
} as const;
const NOT_FOUND = {
  code: "PROJECT_NOT_FOUND_OR_FORBIDDEN",
  message: "The project does not exist or is not accessible to the authenticated actor.",
  retryable: false
} as const;
const TRANSITION_INVALID = {
  code: "PROJECT_TRANSITION_INVALID",
  message: "The requested project lifecycle transition is not allowed.",
  retryable: false
} as const;
const VERSION_CONFLICT = {
  code: "PROJECT_VERSION_CONFLICT",
  message: "The project changed after it was loaded. Refresh it and retry the change.",
  retryable: false
} as const;
const PROJECT_ARCHIVED = {
  code: "PROJECT_ARCHIVED",
  message: "Archived projects are read-only. Restore the project before changing its metadata.",
  retryable: false
} as const;

function validActor(actor: ActorContext): boolean {
  return typeof actor?.actorId === "string" &&
    UUID.test(actor.actorId) &&
    typeof actor.correlationId === "string" &&
    actor.correlationId.trim().length > 0 &&
    actor.correlationId.length <= 256;
}

function validName(name: unknown): name is string {
  return typeof name === "string" && name.trim().length > 0 && name.trim().length <= 160;
}

function validDescription(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === "string" && value.length <= 10000);
}

function normalizeDescription(value: string | null | undefined): string | null {
  return typeof value === "string" ? (value.trim() || null) : null;
}

function validExpectedUpdatedAt(value: unknown): value is string {
  return typeof value === "string" &&
    value.length <= 64 &&
    /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:[+-]\d{2}(?::?\d{2})?|Z)$/.test(value) &&
    Number.isFinite(Date.parse(value));
}

function decode(row: ProjectRow): Result<ProjectMutationResult> {
  if (
    typeof row.id !== "string" || !UUID.test(row.id) ||
    typeof row.name !== "string" || !row.name.trim() ||
    typeof row.workspace_id !== "string" || !UUID.test(row.workspace_id) ||
    typeof row.status !== "string" || !STATUSES.includes(row.status as ProjectLifecycleStatus) ||
    typeof row.updated_at !== "string" || !validExpectedUpdatedAt(row.updated_at) ||
    (row.description !== null && typeof row.description !== "string")
  ) {
    return failure({
      code: "PROJECT_ROW_INVALID",
      message: "The persisted project could not be decoded.",
      retryable: false
    });
  }

  return success({
    id: row.id,
    name: row.name,
    workspaceId: row.workspace_id,
    description: row.description,
    status: row.status as ProjectLifecycleStatus,
    updatedAt: row.updated_at
  });
}

/**
 * Acquire tenant parent locks before any membership or Project row locks.
 * Tenant deletion and membership cascades use Organization -> Workspace ->
 * child-row ordering; Project mutations must join that hierarchy to avoid a
 * child-lock/parent-lock cycle with concurrent membership revocation.
 */
async function lockWorkspaceParents(session: PersistenceSession, workspaceId: string): Promise<boolean> {
  const scopes = await session.query<{ organization_id: string }>({
    text: 'SELECT "organization_id" FROM "workspaces" WHERE "id" = $1::uuid',
    values: [workspaceId]
  });
  const organizationId = scopes[0]?.organization_id;
  if (typeof organizationId !== "string" || !UUID.test(organizationId)) return false;

  // Separate statements make the lock acquisition order explicit; a joined
  // SELECT does not guarantee which relation the PostgreSQL plan locks first.
  const organizations = await session.query<{ id: string }>({
    text: 'SELECT "id" FROM "organizations" WHERE "id" = $1::uuid FOR SHARE',
    values: [organizationId]
  });
  if (organizations.length !== 1 || organizations[0]?.id !== organizationId) return false;

  const workspaces = await session.query<{ id: string }>({
    text: 'SELECT "id" FROM "workspaces" WHERE "id" = $1::uuid AND "organization_id" = $2::uuid FOR SHARE',
    values: [workspaceId, organizationId]
  });
  return workspaces.length === 1 && workspaces[0]?.id === workspaceId;
}

async function requireEditor(
  session: PersistenceSession,
  workspaceId: string,
  actorId: string
): Promise<boolean> {
  const rows = await session.query({
    text: `SELECT membership."role" FROM "workspace_memberships" AS membership
      INNER JOIN "workspaces" AS workspace
        ON workspace."id" = membership."workspace_id"
        AND workspace."organization_id" = membership."organization_id"
      INNER JOIN "organization_memberships" AS organization_membership
        ON organization_membership."organization_id" = workspace."organization_id"
        AND organization_membership."user_id" = $2::uuid
      WHERE membership."workspace_id" = $1::uuid
        AND membership."user_id" = $2::uuid
        AND membership."role" IN ('admin', 'editor')
      FOR SHARE OF membership, organization_membership`,
    values: [workspaceId, actorId]
  });
  return rows.length === 1;
}

async function requireWorkspaceAdmin(
  session: PersistenceSession,
  workspaceId: string,
  actorId: string
): Promise<boolean> {
  const rows = await session.query({
    text: `SELECT membership."role" FROM "workspace_memberships" AS membership
      INNER JOIN "workspaces" AS workspace
        ON workspace."id" = membership."workspace_id"
        AND workspace."organization_id" = membership."organization_id"
      INNER JOIN "organization_memberships" AS organization_membership
        ON organization_membership."organization_id" = workspace."organization_id"
        AND organization_membership."user_id" = $2::uuid
      WHERE membership."workspace_id" = $1::uuid
        AND membership."user_id" = $2::uuid
        AND membership."role" = 'admin'
      FOR SHARE OF membership, organization_membership`,
    values: [workspaceId, actorId]
  });
  return rows.length === 1;
}

async function runMutation(
  persistence: PersistencePort,
  work: (session: PersistenceSession) => Promise<Result<ProjectMutationResult>>
): Promise<Result<ProjectMutationResult>> {
  const result = await persistence.transaction(work);
  if (!result.ok) {
    return failure({
      code: "PROJECT_PERSISTENCE_UNAVAILABLE",
      message: "The project change could not be completed.",
      retryable: result.error.retryable
    });
  }
  return result.value;
}

/** Workspace membership is checked and locked inside the same transaction as every project write. */
export function createPostgresProjectCommandAdapter(
  persistence: PersistencePort,
  outboxForSession: TransactionalOutboxFactory = createPostgresEventOutboxTransactionAdapter
): ProjectCommandPort {
  return {
    async create(actor, input) {
      const name = typeof input?.name === "string" ? input.name.trim() : "";
      if (
        !validActor(actor) ||
        !UUID.test(input?.workspaceId ?? "") ||
        !validName(name) ||
        !validDescription(input?.description)
      ) return failure(INVALID_INPUT);

      const description = normalizeDescription(input.description);
      return runMutation(persistence, async session => {
        if (!await lockWorkspaceParents(session, input.workspaceId)) return failure(FORBIDDEN);
        if (!await requireEditor(session, input.workspaceId, actor.actorId)) {
          return failure(FORBIDDEN);
        }

        const rows = await session.query<ProjectRow>({
          text: `INSERT INTO "workflows" ("user_id", "workspace_id", "name", "description", "status", "is_active", "runs")
            VALUES ($1::uuid, $2::uuid, $3, $4, 'draft', false, 0)
            RETURNING "id", "name", "workspace_id", "description", "status", to_char("updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updated_at"`,
          values: [actor.actorId, input.workspaceId, name, description]
        });

        const created = rows[0] ? decode(rows[0]) : failure({
          code: "PROJECT_CREATE_FAILED", message: "The project could not be created.", retryable: false
        });
        if (!created.ok) throw new Error(created.error.code);
        const payload: ProjectCreatedPayload = {
          projectId: created.value.id, workspaceId: created.value.workspaceId, actorId: actor.actorId, name: created.value.name
        };
        await enqueueAuditEvent(session, projectEvent(PROJECT_CREATED_EVENT, actor, payload), outboxForSession);
        return created;
      });
    },

    async update(actor, input) {
      if (
        !validActor(actor) ||
        !UUID.test(input?.projectId ?? "") ||
        !validExpectedUpdatedAt(input?.expectedUpdatedAt) ||
        (input.name === undefined && input.description === undefined) ||
        (input.name !== undefined && !validName(input.name)) ||
        (input.description !== undefined && !validDescription(input.description))
      ) return failure(INVALID_INPUT);

      return runMutation(persistence, async session => {
        // Resolve the immutable tenant scope first, then lock Organization and
        // Workspace parents before the Project row and membership child rows.
        const scope = await session.query<{ workspace_id: string }>({
          text: 'SELECT "workspace_id" FROM "workflows" WHERE "id" = $1::uuid',
          values: [input.projectId]
        });
        const workspaceId = scope[0]?.workspace_id;
        if (typeof workspaceId !== "string" || !UUID.test(workspaceId)) return failure(NOT_FOUND);
        if (!await lockWorkspaceParents(session, workspaceId)) return failure(NOT_FOUND);
        const existing = await session.query<ProjectRow>({
          text: `SELECT "id", "name", "workspace_id", "status",
              to_char("updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updated_at"
            FROM "workflows" WHERE "id" = $1::uuid FOR UPDATE`,
          values: [input.projectId]
        });
        const current = existing[0];

        if (!current || current.workspace_id !== workspaceId) return failure(NOT_FOUND);
        if (!await requireEditor(session, workspaceId, actor.actorId)) return failure(NOT_FOUND);
        if (current.status === "archived") return failure(PROJECT_ARCHIVED);
        if (current.updated_at !== input.expectedUpdatedAt) return failure(VERSION_CONFLICT);
        if (current.status !== "draft" && current.status !== "active") {
          return failure({
            code: "PROJECT_ROW_INVALID",
            message: "The persisted project could not be decoded.",
            retryable: false
          });
        }

        const assignments: string[] = [];
        const values: unknown[] = [input.projectId];

        if (input.name !== undefined) {
          values.push(input.name.trim());
          assignments.push(`"name" = $${values.length}`);
        }
        if (input.description !== undefined) {
          values.push(normalizeDescription(input.description));
          assignments.push(`"description" = $${values.length}`);
        }

        values.push(current.workspace_id);
        const workspaceParameter = values.length;
        assignments.push('"updated_at" = now()');

        const rows = await session.query<ProjectRow>({
          text: `UPDATE "workflows" SET ${assignments.join(", ")}
            WHERE "id" = $1::uuid AND "workspace_id" = $${workspaceParameter}::uuid
            RETURNING "id", "name", "workspace_id", "description", "status", to_char("updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updated_at"`,
          values
        });

        if (!rows[0]) return failure(VERSION_CONFLICT);
        const updated = decode(rows[0]);
        if (!updated.ok) throw new Error(updated.error.code);
        const changedFields: ("name" | "description")[] = [];
        if (input.name !== undefined) changedFields.push("name");
        if (input.description !== undefined) changedFields.push("description");
        const payload: ProjectMetadataUpdatedPayload = {
          projectId: updated.value.id, workspaceId: updated.value.workspaceId, actorId: actor.actorId, changedFields
        };
        await enqueueAuditEvent(session, projectEvent(PROJECT_METADATA_UPDATED_EVENT, actor, payload), outboxForSession);
        return updated;
      });
    },

    async transition(actor, input) {
      if (
        !validActor(actor) ||
        !UUID.test(input?.projectId ?? "") ||
        !input ||
        !STATUSES.includes(input.status) ||
        !validExpectedUpdatedAt(input.expectedUpdatedAt)
      ) return failure(INVALID_INPUT);

      return runMutation(persistence, async session => {
        const scope = await session.query<{ workspace_id: string }>({
          text: 'SELECT "workspace_id" FROM "workflows" WHERE "id" = $1::uuid',
          values: [input.projectId]
        });
        const workspaceId = scope[0]?.workspace_id;
        if (typeof workspaceId !== "string" || !UUID.test(workspaceId)) return failure(NOT_FOUND);
        if (!await lockWorkspaceParents(session, workspaceId)) return failure(NOT_FOUND);
        const existing = await session.query<ProjectRow>({
          text: `SELECT "id", "name", "workspace_id", "status",
              to_char("updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updated_at"
            FROM "workflows" WHERE "id" = $1::uuid FOR UPDATE`,
          values: [input.projectId]
        });
        const current = existing[0];

        if (!current || current.workspace_id !== workspaceId) return failure(NOT_FOUND);

        const authorized = input.status === "archived"
          ? await requireWorkspaceAdmin(session, workspaceId, actor.actorId)
          : await requireEditor(session, workspaceId, actor.actorId);
        if (!authorized) return failure(input.status === "archived" ? FORBIDDEN : NOT_FOUND);
        if (current.updated_at !== input.expectedUpdatedAt) return failure(VERSION_CONFLICT);

        const allowed: Record<ProjectLifecycleStatus, readonly ProjectLifecycleStatus[]> = {
          draft: ["active", "archived"],
          active: ["draft", "archived"],
          archived: ["draft"]
        };
        if (
          !STATUSES.includes(current.status as ProjectLifecycleStatus) ||
          !allowed[current.status as ProjectLifecycleStatus].includes(input.status)
        ) return failure(TRANSITION_INVALID);

        const rows = await session.query<ProjectRow>({
          text: `UPDATE "workflows"
            SET "status" = $2::workflow_status, "is_active" = ($2 = 'active'), "updated_at" = now()
            WHERE "id" = $1::uuid AND "workspace_id" = $3::uuid
            RETURNING "id", "name", "workspace_id", "description", "status", to_char("updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updated_at"`,
          values: [input.projectId, input.status, current.workspace_id]
        });

        if (!rows[0]) return failure(VERSION_CONFLICT);
        const transitioned = decode(rows[0]);
        if (!transitioned.ok) throw new Error(transitioned.error.code);
        const payload: ProjectLifecycleTransitionedPayload = {
          projectId: transitioned.value.id, workspaceId: transitioned.value.workspaceId, actorId: actor.actorId,
          previousStatus: current.status as ProjectLifecycleStatus, status: transitioned.value.status
        };
        await enqueueAuditEvent(session, projectEvent(PROJECT_LIFECYCLE_TRANSITIONED_EVENT, actor, payload), outboxForSession);
        return transitioned;
      });
    }
  };
}
