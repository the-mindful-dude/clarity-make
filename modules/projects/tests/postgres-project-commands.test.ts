import { describe, expect, it, vi } from "vitest";
import { failure, success } from "@repo/core/client";
import type { ActorContext, DomainEvent, PersistencePort, PersistenceSession, SqlStatement } from "@repo/core/client";
import { createPostgresProjectCommandAdapter } from "../src/postgres-project-commands.js";

const actor: ActorContext = { actorId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", correlationId: "project-command-test" };
const workspaceId = "11111111-1111-4111-8111-111111111111";
const projectId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const recordedEvents: DomainEvent[] = [];
const outboxForSession = () => ({
  enqueue: async (event: DomainEvent) => { recordedEvents.push(event); return success(undefined); }
});

function persistence(rows: readonly Record<string, unknown>[] = []) {
  const statements: SqlStatement[] = [];
  const query = vi.fn(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
    statements.push(statement);
    if (statement.text.includes('SELECT "organization_id" FROM "workspaces"')) {
      return [{ organization_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
    }
    if (statement.text.includes('FROM "organizations"')) {
      return [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
    }
    if (statement.text.includes('FROM "workspaces"')) return [{ id: workspaceId }] as readonly T[];
    if (statement.text.includes('FROM "workspace_memberships"')) return [{ role: "editor" }] as readonly T[];
    return rows as readonly T[];
  });
  const session: PersistenceSession = { query };
  const transaction = vi.fn(async <T>(work: (session: PersistenceSession) => Promise<T>) => {
    try { return success(await work(session)); }
    catch { return failure({ code: "PERSISTENCE_TRANSACTION_FAILED", message: "The transaction was rolled back.", retryable: false }); }
  });
  const port = { query, transaction } as unknown as PersistencePort;
  return { port, statements, query };
}

describe("PostgreSQL project command adapter", () => {
  it("creates a draft project only after locking an editor membership in the target Workspace", async () => {
    const { port, statements, query } = persistence([{ id: projectId, name: "New project", workspace_id: workspaceId, description: "A project", status: "draft", updated_at: "2026-12-20T12:00:00.000000Z" }]);
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await expect(adapter.create(actor, { workspaceId, name: "  New project  ", description: "A project" })).resolves.toEqual(success({
      id: projectId, name: "New project", workspaceId, description: "A project", status: "draft", updatedAt: "2026-12-20T12:00:00.000000Z"
    }));
    expect(statements[0]?.text).toContain('SELECT "organization_id" FROM "workspaces"');
    expect(statements[1]?.text).toContain('FROM "organizations"');
    expect(statements[1]?.text).toContain('FOR SHARE');
    expect(statements[2]?.text).toContain('FROM "workspaces"');
    expect(statements[2]?.text).toContain('FOR SHARE');
    expect(statements[3]?.text).toContain("FOR SHARE OF membership, organization_membership");
    expect(statements[3]?.values).toEqual([workspaceId, actor.actorId]);
    expect(statements[3]?.text).toContain('INNER JOIN "organization_memberships" AS organization_membership');
    expect(statements[3]?.text).toContain('organization_membership."user_id" = $2::uuid');
    expect(statements[4]?.values).toEqual([actor.actorId, workspaceId, "New project", "A project"]);
    expect(statements[4]?.text).toContain("'draft', false, 0");
    expect(statements[4]?.text).toContain('RETURNING "id", "name", "workspace_id", "description"');
    expect(recordedEvents.at(-1)).toMatchObject({
      type: "project.created.v1", correlationId: actor.correlationId,
      payload: { projectId, workspaceId, actorId: actor.actorId, name: "New project" }
    });
  });

  it("locks Organization and Workspace parents before Project and membership rows on metadata writes", async () => {
    const statements: SqlStatement[] = [];
    const query = vi.fn(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
      statements.push(statement);
      if (statement.text.includes('SELECT "organization_id" FROM "workspaces"')) {
        return [{ organization_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "organizations"')) {
        return [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "workspaces"')) return [{ id: workspaceId }] as readonly T[];
      if (statement.text.includes('SELECT "workspace_id" FROM "workflows"')) {
        return [{ workspace_id: workspaceId }] as readonly T[];
      }
      if (statement.text.includes('SELECT "organization_id" FROM "workspaces"')) {
        return [{ organization_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "organizations"')) return [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      if (statement.text.includes('FROM "workspaces"')) return [{ id: workspaceId }] as readonly T[];
      if (statement.text.includes('FROM "workflows"')) {
        return [{ id: projectId, name: "Project", workspace_id: workspaceId, status: "draft", updated_at: "2026-12-20T12:00:00.000000Z" }] as readonly T[];
      }
      if (statement.text.includes('FROM "workspace_memberships"')) return [{ role: "editor" }] as readonly T[];
      return [{ id: projectId, name: "Renamed", workspace_id: workspaceId, description: null, status: "draft", updated_at: "2026-12-20T12:00:01.000000Z" }] as readonly T[];
    });
    const session: PersistenceSession = { query };
    const port = {
      query,
      transaction: vi.fn(async <T>(work: (session: PersistenceSession) => Promise<T>) => success(await work(session)))
    } as unknown as PersistencePort;
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await expect(adapter.update(actor, {
      projectId, expectedUpdatedAt: "2026-12-20T12:00:00.000000Z", name: "Renamed"
    })).resolves.toMatchObject({ ok: true, value: { name: "Renamed" } });

    expect(statements[0]?.text).toContain('FROM "workflows"');
    expect(statements[0]?.text).not.toContain("FOR UPDATE");
    expect(statements[1]?.text).toContain('SELECT "organization_id" FROM "workspaces"');
    expect(statements[2]?.text).toContain('FROM "organizations"');
    expect(statements[2]?.text).toContain("FOR SHARE");
    expect(statements[3]?.text).toContain('FROM "workspaces"');
    expect(statements[3]?.text).toContain("FOR SHARE");
    expect(statements[4]?.text).toContain('FROM "workflows"');
    expect(statements[4]?.text).toContain("FOR UPDATE");
    expect(statements[5]?.text).toContain('FROM "workspace_memberships"');
    expect(statements[5]?.text).toContain("FOR SHARE OF membership, organization_membership");
    expect(statements[6]?.text).toContain('UPDATE "workflows"');
  });

  it("rolls back a write when PostgreSQL returns a malformed persisted description", async () => {
    const { port } = persistence([{
      id: projectId, name: "Malformed", workspace_id: workspaceId,
      description: 17, status: "draft", updated_at: "2026-12-20T12:00:00.000000Z"
    }]);
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await expect(adapter.create(actor, { workspaceId, name: "Malformed" })).resolves.toMatchObject({
      ok: false, error: { code: "PROJECT_PERSISTENCE_UNAVAILABLE", retryable: false }
    });
  });

  it("rejects invalid description types before opening a create transaction", async () => {
    const { port } = persistence();
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await expect(adapter.create(actor, {
      workspaceId,
      name: "Invalid description",
      description: 42
    } as unknown as Parameters<typeof adapter.create>[1])).resolves.toMatchObject({
      ok: false, error: { code: "PROJECT_INPUT_INVALID" }
    });
    expect(port.transaction).not.toHaveBeenCalled();
  });

  it("fails closed when no matching Organization and Workspace membership row exists", async () => {
    const { port, statements, query } = persistence();
    query.mockImplementation(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
      statements.push(statement);
      if (statement.text.includes('SELECT "organization_id" FROM "workspaces"')) {
        return [{ organization_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "organizations"')) {
        return [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "workspaces"')) return [{ id: workspaceId }] as readonly T[];
      if (statement.text.includes('SELECT "organization_id" FROM "workspaces"')) {
        return [{ organization_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "organizations"')) {
        return [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "workspaces"')) return [{ id: workspaceId }] as readonly T[];
      if (statement.text.includes('FROM "workspace_memberships"')) return [] as readonly T[];
      return [] as readonly T[];
    });
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await expect(adapter.create(actor, { workspaceId, name: "Denied" })).resolves.toMatchObject({
      ok: false, error: { code: "PROJECT_WORKSPACE_FORBIDDEN" }
    });
    expect(query).toHaveBeenCalledTimes(4);
    expect(query.mock.calls[0]?.[0].text).toContain('SELECT "organization_id" FROM "workspaces"');
    expect(query.mock.calls[1]?.[0].text).toContain('FROM "organizations"');
    expect(query.mock.calls[2]?.[0].text).toContain('FROM "workspaces"');
    expect(query.mock.calls[3]?.[0].text).toContain('INNER JOIN "organization_memberships" AS organization_membership');
  });

  it("updates only supplied metadata and preserves explicit null descriptions", async () => {
    const { port, statements, query } = persistence();
    query.mockImplementation(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
      statements.push(statement);
      if (statement.text.includes('SELECT "organization_id" FROM "workspaces"')) {
        return [{ organization_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "organizations"')) {
        return [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "workspaces"')) return [{ id: workspaceId }] as readonly T[];
      if (statement.text.includes('FROM "workflows"')) return [{ id: projectId, name: "Old", workspace_id: workspaceId, status: "draft", updated_at: "2026-12-20T12:00:00.000000Z" }] as readonly T[];
      if (statement.text.includes('FROM "workspace_memberships"')) return [{ role: "admin" }] as readonly T[];
      return [{ id: projectId, name: "Renamed", workspace_id: workspaceId, description: null, status: "draft", updated_at: "2026-12-20T12:00:00.000000Z" }] as readonly T[];
    });
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await expect(adapter.update(actor, { projectId, expectedUpdatedAt: "2026-12-20T12:00:00.000000Z", description: null })).resolves.toEqual(success({
      id: projectId, name: "Renamed", workspaceId, description: null, status: "draft", updatedAt: "2026-12-20T12:00:00.000000Z"
    }));
    const update = statements.find(statement => statement.text.includes('UPDATE "workflows"'));
    expect(update?.text).toContain('"description" = $2');
    expect(update?.text).toContain('RETURNING "id", "name", "workspace_id", "description"');
    expect(update?.text).toContain('"workspace_id" = $3');
    expect(update?.values).toEqual([projectId, null, workspaceId]);
    expect(update?.text).toContain('"updated_at" = now()');
    expect(recordedEvents.at(-1)).toMatchObject({
      type: "project.metadata-updated.v1", correlationId: actor.correlationId,
      payload: { projectId, workspaceId, actorId: actor.actorId, changedFields: ["description"] }
    });
  });

  it("enforces lifecycle transitions and synchronizes the legacy is_active flag", async () => {
    const { port, statements, query } = persistence();
    query.mockImplementation(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
      statements.push(statement);
      if (statement.text.includes('SELECT "organization_id" FROM "workspaces"')) {
        return [{ organization_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "organizations"')) {
        return [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "workspaces"')) return [{ id: workspaceId }] as readonly T[];
      if (statement.text.includes('FROM "workflows"')) return [{ id: projectId, name: "Project", workspace_id: workspaceId, status: "draft", updated_at: "2026-12-20T12:00:00.000000Z" }] as readonly T[];
      if (statement.text.includes('FROM "workspace_memberships"')) return [{ role: "editor" }] as readonly T[];
      return [{ id: projectId, name: "Project", workspace_id: workspaceId, description: null, status: "active", updated_at: "2026-12-20T12:00:00.000000Z" }] as readonly T[];
    });
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await expect(adapter.transition(actor, { projectId, status: "active", expectedUpdatedAt: "2026-12-20T12:00:00.000000Z" })).resolves.toEqual(success({
      id: projectId, name: "Project", workspaceId, description: null, status: "active", updatedAt: "2026-12-20T12:00:00.000000Z"
    }));
    expect(statements[0]?.text).toContain('SELECT "workspace_id" FROM "workflows"');
    expect(statements[1]?.text).toContain('SELECT "organization_id" FROM "workspaces"');
    expect(statements[2]?.text).toContain('FROM "organizations"');
    expect(statements[2]?.text).toContain("FOR SHARE");
    expect(statements[3]?.text).toContain('FROM "workspaces"');
    expect(statements[3]?.text).toContain("FOR SHARE");
    expect(statements[4]?.text).toContain('FROM "workflows"');
    expect(statements[4]?.text).toContain("FOR UPDATE");
    expect(statements[5]?.text).toContain('FROM "workspace_memberships"');
    expect(statements[5]?.text).toContain("FOR SHARE OF membership, organization_membership");
    const update = statements.find(statement => statement.text.includes('UPDATE "workflows"'));
    expect(update?.text).toContain('"is_active" = ($2 = \'active\')');
    expect(update?.values).toEqual([projectId, "active", workspaceId]);
    expect(update?.text).toContain('"updated_at" = now()');
    expect(recordedEvents.at(-1)).toMatchObject({
      type: "project.lifecycle-transitioned.v1", correlationId: actor.correlationId,
      payload: { projectId, workspaceId, actorId: actor.actorId, previousStatus: "draft", status: "active" }
    });
    expect(update?.text).toContain('RETURNING "id", "name", "workspace_id", "description"');
  });

  it("fails closed before locking a Project when tenant parent locks cannot be acquired for a lifecycle transition", async () => {
    const { port, statements, query } = persistence();
    query.mockImplementation(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
      statements.push(statement);
      if (statement.text.includes('SELECT "workspace_id" FROM "workflows"')) {
        return [{ workspace_id: workspaceId }] as readonly T[];
      }
      if (statement.text.includes('SELECT "organization_id" FROM "workspaces"')) {
        return [{ organization_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "organizations"')) return [] as readonly T[];
      return [] as readonly T[];
    });
    const eventCount = recordedEvents.length;
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await expect(adapter.transition(actor, {
      projectId, status: "active", expectedUpdatedAt: "2026-12-20T12:00:00.000000Z"
    })).resolves.toMatchObject({
      ok: false, error: { code: "PROJECT_NOT_FOUND_OR_FORBIDDEN" }
    });
    expect(statements.some(statement => statement.text.includes('FROM "workflows"') && statement.text.includes("FOR UPDATE"))).toBe(false);
    expect(statements.some(statement => statement.text.includes('UPDATE "workflows"'))).toBe(false);
    expect(recordedEvents).toHaveLength(eventCount);
  });

  it("rejects invalid lifecycle transitions without issuing an update", async () => {
    const { port, statements, query } = persistence();
    query.mockImplementation(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
      statements.push(statement);
      if (statement.text.includes('SELECT "organization_id" FROM "workspaces"')) {
        return [{ organization_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "organizations"')) {
        return [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "workspaces"')) return [{ id: workspaceId }] as readonly T[];
      if (statement.text.includes('FROM "workflows"')) return [{ id: projectId, name: "Project", workspace_id: workspaceId, status: "archived", updated_at: "2026-12-20T12:00:00.000000Z" }] as readonly T[];
      if (statement.text.includes('FROM "workspace_memberships"')) return [{ role: "admin" }] as readonly T[];
      return [] as readonly T[];
    });
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await expect(adapter.transition(actor, { projectId, status: "active", expectedUpdatedAt: "2026-12-20T12:00:00.000000Z" })).resolves.toMatchObject({
      ok: false, error: { code: "PROJECT_TRANSITION_INVALID" }
    });
    expect(statements.some(statement => statement.text.includes('UPDATE "workflows"'))).toBe(false);
  });

  it("sanitizes transaction failures", async () => {
    const { port } = persistence();
    vi.mocked(port.transaction).mockResolvedValueOnce(failure({
      code: "DATABASE_SECRET", message: "sensitive connection details", retryable: true
    }) as never);
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await expect(adapter.create(actor, { workspaceId, name: "Project" })).resolves.toEqual({
      ok: false,
      error: { code: "PROJECT_PERSISTENCE_UNAVAILABLE", message: "The project change could not be completed.", retryable: true }
    });
  });

  it("requires Workspace Admin authorization to archive a project", async () => {
    const { port, statements, query } = persistence();
    query.mockImplementation(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
      statements.push(statement);
      if (statement.text.includes('SELECT "organization_id" FROM "workspaces"')) {
        return [{ organization_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "organizations"')) {
        return [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "workspaces"')) return [{ id: workspaceId }] as readonly T[];
      if (statement.text.includes('FROM "workflows"')) return [{ id: projectId, name: "Project", workspace_id: workspaceId, status: "active", updated_at: "2026-12-20T12:00:00.000000Z" }] as readonly T[];
      if (statement.text.includes('FROM "workspace_memberships"')) {
        return (statement.text.includes(`"role" = 'admin'`) ? [] : [{ role: "editor" }]) as readonly T[];
      }
      return [] as readonly T[];
    });
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await expect(adapter.transition(actor, { projectId, status: "archived", expectedUpdatedAt: "2026-12-20T12:00:00.000000Z" })).resolves.toMatchObject({
      ok: false, error: { code: "PROJECT_WORKSPACE_FORBIDDEN" }
    });
    expect(statements.some(statement => statement.text.includes('UPDATE "workflows"'))).toBe(false);
    expect(statements.find(statement => statement.text.includes('FROM "workspace_memberships"'))?.text).toContain("'admin'");
    expect(statements.find(statement => statement.text.includes('FROM "workspace_memberships"'))?.text).toContain('FOR SHARE OF membership, organization_membership');
  });


  it("rejects stale metadata writes with a conflict instead of overwriting newer project state", async () => {
    const { port, statements, query } = persistence();
    query.mockImplementation(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
      statements.push(statement);
      if (statement.text.includes('SELECT "organization_id" FROM "workspaces"')) {
        return [{ organization_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "organizations"')) {
        return [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "workspaces"')) return [{ id: workspaceId }] as readonly T[];
      if (statement.text.includes('FROM "workflows"')) return [{ id: projectId, name: "Newer name", workspace_id: workspaceId, status: "draft", updated_at: "2026-12-20T12:00:05.000000Z" }] as readonly T[];
      if (statement.text.includes('FROM "workspace_memberships"')) return [{ role: "editor" }] as readonly T[];
      return [] as readonly T[];
    });
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await expect(adapter.update(actor, { projectId, expectedUpdatedAt: "2026-12-20T12:00:00.000000Z", name: "Stale name" })).resolves.toMatchObject({
      ok: false, error: { code: "PROJECT_VERSION_CONFLICT", retryable: false }
    });
    expect(statements.some(statement => statement.text.includes('UPDATE "workflows"'))).toBe(false);
  });

  it("requires a parseable project version before lifecycle transitions", async () => {
    const { port, query } = persistence();
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await expect(adapter.transition(actor, { projectId, status: "active", expectedUpdatedAt: "not-a-date" })).resolves.toMatchObject({
      ok: false, error: { code: "PROJECT_INPUT_INVALID" }
    });
    expect(query).not.toHaveBeenCalled();
  });


  it("rejects stale lifecycle transitions with the same version-conflict contract", async () => {
    const { port, statements, query } = persistence();
    query.mockImplementation(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
      statements.push(statement);
      if (statement.text.includes('SELECT "organization_id" FROM "workspaces"')) {
        return [{ organization_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "organizations"')) {
        return [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "workspaces"')) return [{ id: workspaceId }] as readonly T[];
      if (statement.text.includes('FROM "workflows"')) return [{ id: projectId, name: "Project", workspace_id: workspaceId, status: "draft", updated_at: "2026-12-20T12:00:05.000000Z" }] as readonly T[];
      if (statement.text.includes('FROM "workspace_memberships"')) return [{ role: "editor" }] as readonly T[];
      return [] as readonly T[];
    });
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await expect(adapter.transition(actor, { projectId, status: "active", expectedUpdatedAt: "2026-12-20T12:00:00.000000Z" })).resolves.toMatchObject({
      ok: false, error: { code: "PROJECT_VERSION_CONFLICT", retryable: false }
    });
    expect(statements.some(statement => statement.text.includes('UPDATE "workflows"'))).toBe(false);
  });


  it("normalizes whitespace-only descriptions to null on creation", async () => {
    const { port, statements } = persistence([{ id: projectId, name: "Project", workspace_id: workspaceId, description: null, status: "draft", updated_at: "2026-12-20T12:00:00.000000Z" }]);
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await expect(adapter.create(actor, { workspaceId, name: "Project", description: "   " })).resolves.toMatchObject({
      ok: true, value: { id: projectId }
    });
    expect(statements[1]?.values).toEqual([actor.actorId, workspaceId, "Project", null]);
    expect(statements[1]?.text).toContain('RETURNING "id", "name", "workspace_id", "description"');
  });

  it("normalizes whitespace-only descriptions to null on metadata updates", async () => {
    const { port, statements, query } = persistence();
    query.mockImplementation(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
      statements.push(statement);
      if (statement.text.includes('SELECT "organization_id" FROM "workspaces"')) {
        return [{ organization_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "organizations"')) {
        return [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "workspaces"')) return [{ id: workspaceId }] as readonly T[];
      if (statement.text.includes('FROM "workflows"')) return [{ id: projectId, name: "Project", workspace_id: workspaceId, status: "draft", updated_at: "2026-12-20T12:00:00.000000Z" }] as readonly T[];
      if (statement.text.includes('FROM "workspace_memberships"')) return [{ role: "editor" }] as readonly T[];
      return [{ id: projectId, name: "Project", workspace_id: workspaceId, description: null, status: "draft", updated_at: "2026-12-20T12:00:00.000000Z" }] as readonly T[];
    });
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await adapter.update(actor, { projectId, expectedUpdatedAt: "2026-12-20T12:00:00.000000Z", description: "   " });
    const update = statements.find(statement => statement.text.includes('UPDATE "workflows"'));
    expect(update?.values[1]).toBeNull();
  });

  it("rejects parseable but non-database timestamp tokens before opening a transaction", async () => {
    const { port, query } = persistence();
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await expect(adapter.update(actor, { projectId, expectedUpdatedAt: "2026-12-20", name: "Invalid token" })).resolves.toMatchObject({
      ok: false, error: { code: "PROJECT_INPUT_INVALID" }
    });
    expect(query).not.toHaveBeenCalled();
  });

  it("keeps archived projects immutable until an authorized lifecycle restore", async () => {
    const { port, statements, query } = persistence();
    query.mockImplementation(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
      statements.push(statement);
      if (statement.text.includes('SELECT "organization_id" FROM "workspaces"')) {
        return [{ organization_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "organizations"')) {
        return [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "workspaces"')) return [{ id: workspaceId }] as readonly T[];
      if (statement.text.includes('FROM "workflows"')) return [{ id: projectId, name: "Archived", workspace_id: workspaceId, status: "archived", updated_at: "2026-12-20T12:00:00.000000Z" }] as readonly T[];
      if (statement.text.includes('FROM "workspace_memberships"')) return [{ role: "admin" }] as readonly T[];
      return [] as readonly T[];
    });
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await expect(adapter.update(actor, {
      projectId, expectedUpdatedAt: "2026-12-20T12:00:00.000000Z", name: "Changed after archive"
    })).resolves.toMatchObject({
      ok: false, error: { code: "PROJECT_ARCHIVED", retryable: false }
    });
    expect(statements.some(statement => statement.text.includes('UPDATE "workflows"'))).toBe(false);
  });

  it("rolls back a project write when the transactional audit enqueue fails", async () => {
    const { port, statements, query } = persistence();
    query.mockImplementation(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
      statements.push(statement);
      if (statement.text.includes('SELECT "organization_id" FROM "workspaces"')) {
        return [{ organization_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "organizations"')) {
        return [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }] as readonly T[];
      }
      if (statement.text.includes('FROM "workspaces"')) return [{ id: workspaceId }] as readonly T[];
      if (statement.text.includes('FROM "workflows"')) return [{
        id: projectId, name: "Before", workspace_id: workspaceId, status: "draft",
        updated_at: "2026-12-20T12:00:00.000000Z"
      }] as readonly T[];
      if (statement.text.includes('FROM "workspace_memberships"')) return [{ role: "editor" }] as readonly T[];
      return [{
        id: projectId, name: "After", workspace_id: workspaceId, description: null, status: "draft",
        updated_at: "2026-12-20T12:00:01.000000Z"
      }] as readonly T[];
    });
    const adapter = createPostgresProjectCommandAdapter(port, () => ({
      enqueue: async () => failure({ code: "OUTBOX_UNAVAILABLE", message: "Unavailable", retryable: true })
    }));
    await expect(adapter.update(actor, {
      projectId, expectedUpdatedAt: "2026-12-20T12:00:00.000000Z", name: "After"
    })).resolves.toMatchObject({
      ok: false, error: { code: "PROJECT_PERSISTENCE_UNAVAILABLE", retryable: false }
    });
    expect(statements.some(statement => statement.text.includes('UPDATE "workflows"'))).toBe(true);
    expect(port.transaction).toHaveBeenCalledTimes(1);
  });

  it("rejects missing request correlation before opening a mutation transaction", async () => {
    const { port } = persistence();
    const adapter = createPostgresProjectCommandAdapter(port, outboxForSession);
    await expect(adapter.create({ actorId: actor.actorId, correlationId: "" }, {
      workspaceId, name: "Uncorrelated"
    })).resolves.toMatchObject({ ok: false, error: { code: "PROJECT_INPUT_INVALID" } });
    expect(port.transaction).not.toHaveBeenCalled();
  });

});
