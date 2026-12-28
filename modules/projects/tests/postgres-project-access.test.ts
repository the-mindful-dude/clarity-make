import { describe, expect, it, vi } from "vitest";
import { failure, success } from "@repo/core/client";
import type { PersistencePort, SqlStatement } from "@repo/core/client";
import { createPostgresProjectAccessAdapter } from "../src/postgres-project-access.js";

const actor = { actorId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", correlationId: "request-1" };
const workspaceA = "11111111-1111-4111-8111-111111111111";
const workspaceB = "22222222-2222-4222-8222-222222222222";
const projectId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function persistence(rows: readonly Record<string, unknown>[] = []) {
  const query = vi.fn(async (_statement: SqlStatement) => success(rows));
  const port = {
    query,
    transaction: vi.fn()
  } as unknown as PersistencePort;
  return { port, query };
}

describe("PostgreSQL project access adapter", () => {
  it("lists workflow-backed projects only within the supplied Workspace membership scope", async () => {
    const { port, query } = persistence([
      { id: projectId, name: "Workflow project", workspace_id: workspaceA, updated_at: "2026-12-20T12:00:00.000000Z" }
    ]);
    const adapter = createPostgresProjectAccessAdapter(port);

    await expect(adapter.listAccessibleProjects(actor, [workspaceA, workspaceB])).resolves.toEqual(
      success([{ id: projectId, name: "Workflow project", workspaceId: workspaceA, updatedAt: "2026-12-20T12:00:00.000000Z" }])
    );
    expect(query).toHaveBeenCalledWith({
      text: expect.stringContaining('WHERE workflow."workspace_id" = ANY($1::uuid[])'),
      values: [[workspaceA, workspaceB], actor.actorId]
    });
    expect(query.mock.calls[0]?.[0]?.text).toContain('ORDER BY workflow."updated_at" DESC, workflow."id" ASC');
    expect(query.mock.calls[0]?.[0]?.text).toContain('INNER JOIN "workspaces" AS workspace');
    expect(query.mock.calls[0]?.[0]?.text).toContain('INNER JOIN "workspace_memberships" AS membership');
    expect(query.mock.calls[0]?.[0]?.text).toContain('membership."organization_id" = workspace."organization_id"');
    expect(query.mock.calls[0]?.[0]?.text).toContain('INNER JOIN "organization_memberships" AS organization_membership');
    expect(query.mock.calls[0]?.[0]?.text).toContain('organization_membership."user_id" = $2::uuid');
    expect(query.mock.calls[0]?.[0]?.text).toContain('membership."user_id" = $2::uuid');
    expect(query.mock.calls[0]?.[0]?.text).toContain("membership.\"role\" IN ('admin', 'editor', 'viewer')");
    expect(query.mock.calls[0]?.[0]?.text).toContain('to_char(workflow."updated_at" AT TIME ZONE \'UTC\'');
    expect(query.mock.calls[0]?.[0]?.text).toContain('YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
  });

  it("binds the authenticated actor to the live membership check, not only the caller-supplied Workspace scope", async () => {
    const { port, query } = persistence([]);
    const adapter = createPostgresProjectAccessAdapter(port);
    await expect(adapter.listAccessibleProjects(actor, [workspaceA])).resolves.toEqual(success([]));
    expect(query).toHaveBeenCalledWith(expect.objectContaining({
      values: [[workspaceA], actor.actorId],
      text: expect.stringContaining('membership."user_id" = $2::uuid')
    }));
  });

  it("returns an empty project list without querying when the actor has no Workspace memberships", async () => {
    const { port, query } = persistence();
    const adapter = createPostgresProjectAccessAdapter(port);
    await expect(adapter.listAccessibleProjects(actor, [])).resolves.toEqual(success([]));
    expect(query).not.toHaveBeenCalled();
  });

  it("rejects empty, duplicate, oversized or malformed Workspace scopes before querying", async () => {
    const { port, query } = persistence();
    const adapter = createPostgresProjectAccessAdapter(port);

    for (const scope of [[workspaceA, workspaceA], ["not-a-uuid"], Array.from({ length: 501 }, () => workspaceA)]) {
      await expect(adapter.listAccessibleProjects(actor, scope)).resolves.toMatchObject({
        ok: false,
        error: { code: "PROJECT_ACCESS_SCOPE_INVALID" }
      });
    }
    await expect(adapter.listAccessibleProjects({ ...actor, actorId: "not-a-uuid" }, [workspaceA])).resolves.toMatchObject({
      ok: false,
      error: { code: "PROJECT_ACCESS_SCOPE_INVALID" }
    });
    expect(query).not.toHaveBeenCalled();
  });

  it("fails closed when persisted project rows contain malformed identifiers or names", async () => {
    const { port } = persistence([
      { id: projectId, name: " ", workspace_id: workspaceA, updated_at: "2026-12-20T12:00:00.000000Z" }
    ]);
    const adapter = createPostgresProjectAccessAdapter(port);

    await expect(adapter.listAccessibleProjects(actor, [workspaceA])).resolves.toMatchObject({
      ok: false,
      error: { code: "PROJECT_ACCESS_ROW_INVALID", retryable: false }
    });
  });

  it("sanitizes database failures without leaking persistence details", async () => {
    const { port, query } = persistence();
    query.mockResolvedValueOnce(failure({
      code: "POSTGRES_SECRET_DETAIL",
      message: "connection string and server detail",
      retryable: true
    }));
    const adapter = createPostgresProjectAccessAdapter(port);

    await expect(adapter.listAccessibleProjects(actor, [workspaceA])).resolves.toEqual({
      ok: false,
      error: {
        code: "PROJECT_ACCESS_UNAVAILABLE",
        message: "Accessible projects could not be loaded.",
        retryable: true
      }
    });
  });

  it("fails closed when the project concurrency timestamp is missing or malformed", async () => {
    for (const updatedAt of [undefined, "not-a-timestamp"]) {
      const { port } = persistence([{ id: projectId, name: "Project", workspace_id: workspaceA, updated_at: updatedAt }]);
      const adapter = createPostgresProjectAccessAdapter(port);
      await expect(adapter.listAccessibleProjects(actor, [workspaceA])).resolves.toMatchObject({
        ok: false, error: { code: "PROJECT_ACCESS_ROW_INVALID", retryable: false }
      });
    }
  });


  it("loads project detail only for persisted Workspace members and returns persisted configuration fields", async () => {
    const detail = {
      id: projectId, name: "Workflow project", workspace_id: workspaceA,
      description: "Saved configuration", status: "active",
      created_at: "2026-12-19T10:00:00.000000Z", updated_at: "2026-12-20T12:00:00.000000Z"
    };
    const query = vi.fn(async (_statement: SqlStatement) => success([detail]));
    const adapter = createPostgresProjectAccessAdapter({ query, transaction: vi.fn() } as unknown as PersistencePort);
    await expect(adapter.getAccessibleProject({ actorId: projectId, correlationId: "detail" }, projectId)).resolves.toEqual(success({
      id: projectId, name: "Workflow project", workspaceId: workspaceA,
      description: "Saved configuration", status: "active",
      createdAt: "2026-12-19T10:00:00.000000Z", updatedAt: "2026-12-20T12:00:00.000000Z"
    }));
    expect(query).toHaveBeenCalledWith(expect.objectContaining({
      values: [projectId, projectId],
      text: expect.stringContaining('INNER JOIN "workspace_memberships"')
    }));
    expect(query.mock.calls[0]?.[0]?.text).toContain("membership.\"role\" IN ('admin', 'editor', 'viewer')");
    expect(query.mock.calls[0]?.[0]?.text).toContain('INNER JOIN "organization_memberships" AS organization_membership');
    expect(query.mock.calls[0]?.[0]?.text).toContain('organization_membership."user_id" = $2::uuid');
    expect(query.mock.calls[0]?.[0]?.text).toContain('to_char(workflow."created_at" AT TIME ZONE \'UTC\'');
    expect(query.mock.calls[0]?.[0]?.text).toContain('to_char(workflow."updated_at" AT TIME ZONE \'UTC\'');
  });

  it("does not distinguish missing projects from projects outside the actor's Workspace memberships", async () => {
    const query = vi.fn(async (_statement: SqlStatement) => success([]));
    const adapter = createPostgresProjectAccessAdapter({ query, transaction: vi.fn() } as unknown as PersistencePort);
    await expect(adapter.getAccessibleProject({ actorId: projectId, correlationId: "detail" }, projectId)).resolves.toMatchObject({
      ok: false, error: { code: "PROJECT_NOT_FOUND_OR_FORBIDDEN" }
    });
  });

});
