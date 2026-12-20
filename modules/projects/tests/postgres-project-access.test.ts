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
      { id: projectId, name: "Workflow project", workspace_id: workspaceA, updated_at: "2026-12-20 12:00:00+00" }
    ]);
    const adapter = createPostgresProjectAccessAdapter(port);

    await expect(adapter.listAccessibleProjects(actor, [workspaceA, workspaceB])).resolves.toEqual(
      success({ items: [{ id: projectId, name: "Workflow project", workspaceId: workspaceA, updatedAt: "2026-12-20 12:00:00+00" }], nextCursor: null })
    );
    expect(query).toHaveBeenCalledWith({
      text: expect.stringContaining('WHERE workflow."workspace_id" = ANY($1::uuid[])'),
      values: [[workspaceA, workspaceB], actor.actorId, null, null, 51]
    });
    expect(query.mock.calls[0]?.[0]?.text).toContain('ORDER BY workflow."updated_at" DESC, workflow."id" ASC');
    expect(query.mock.calls[0]?.[0]?.text).toContain('INNER JOIN "workspaces" AS workspace');
    expect(query.mock.calls[0]?.[0]?.text).toContain('INNER JOIN "workspace_memberships" AS membership');
    expect(query.mock.calls[0]?.[0]?.text).toContain('membership."organization_id" = workspace."organization_id"');
    expect(query.mock.calls[0]?.[0]?.text).toContain('INNER JOIN "organization_memberships" AS organization_membership');
    expect(query.mock.calls[0]?.[0]?.text).toContain('organization_membership."user_id" = $2::uuid');
    expect(query.mock.calls[0]?.[0]?.text).toContain('membership."user_id" = $2::uuid');
    expect(query.mock.calls[0]?.[0]?.text).toContain("membership.\"role\" IN ('admin', 'editor', 'viewer')");
    expect(query.mock.calls[0]?.[0]?.text).toContain('"updated_at"::text AS "updated_at"');
    expect(query.mock.calls[0]?.[0]?.text).toContain('workflow."updated_at" < $3::timestamptz');
    expect(query.mock.calls[0]?.[0]?.text).toContain('workflow."id" > $4::uuid');
    expect(query.mock.calls[0]?.[0]?.text).toContain('LIMIT $5::integer');
  });

  it("binds the authenticated actor to the live membership check, not only the caller-supplied Workspace scope", async () => {
    const { port, query } = persistence([]);
    const adapter = createPostgresProjectAccessAdapter(port);
    await expect(adapter.listAccessibleProjects(actor, [workspaceA])).resolves.toEqual(success({ items: [], nextCursor: null }));
    expect(query).toHaveBeenCalledWith(expect.objectContaining({
      values: [[workspaceA], actor.actorId, null, null, 51],
      text: expect.stringContaining('membership."user_id" = $2::uuid')
    }));
  });

  it("uses a stable keyset cursor and returns the next page without OFFSET", async () => {
    const rows = [
      { id: projectId, name: "First", workspace_id: workspaceA, updated_at: "2026-12-20 12:00:00+00" },
      { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", name: "Second", workspace_id: workspaceA, updated_at: "2026-12-20 12:00:00+00" },
      { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", name: "Third", workspace_id: workspaceB, updated_at: "2026-12-19 12:00:00+00" }
    ];
    const query = vi.fn(async (statement: SqlStatement) => success(statement.values[2] ? [rows[2]!] : rows));
    const adapter = createPostgresProjectAccessAdapter({ query, transaction: vi.fn() } as unknown as PersistencePort);
    const first = await adapter.listAccessibleProjects(actor, [workspaceA, workspaceB], { limit: 2 });
    expect(first).toMatchObject({ ok: true, value: { items: [{ id: projectId }, { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }] } });
    if (!first.ok) throw new Error("First page unexpectedly failed");
    expect(first.value.nextCursor).toEqual(expect.any(String));
    const second = await adapter.listAccessibleProjects(actor, [workspaceA, workspaceB], { limit: 2, cursor: first.value.nextCursor ?? undefined });
    expect(second).toMatchObject({ ok: true, value: { items: [{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }], nextCursor: null } });
    expect(query.mock.calls[1]?.[0]?.values).toEqual([[workspaceA, workspaceB], actor.actorId, "2026-12-20 12:00:00+00", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", 3]);
  });

  it("rejects malformed cursors and page sizes before querying", async () => {
    const { port, query } = persistence();
    const adapter = createPostgresProjectAccessAdapter(port);
    for (const page of [{ cursor: "not-a-cursor" }, { limit: 0 }, { limit: 101 }, { limit: 1.5 }]) {
      await expect(adapter.listAccessibleProjects(actor, [workspaceA], page)).resolves.toMatchObject({
        ok: false, error: { code: "PROJECT_ACCESS_PAGE_INVALID", retryable: false }
      });
    }
    expect(query).not.toHaveBeenCalled();
  });

  it("returns an empty project page without querying when the actor has no Workspace memberships", async () => {
    const { port, query } = persistence();
    const adapter = createPostgresProjectAccessAdapter(port);
    await expect(adapter.listAccessibleProjects(actor, [])).resolves.toEqual(success({ items: [], nextCursor: null }));
    expect(query).not.toHaveBeenCalled();
  });

  it("rejects duplicate, oversized or malformed Workspace scopes before querying", async () => {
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
      { id: projectId, name: " ", workspace_id: workspaceA, updated_at: "2026-12-20 12:00:00+00" }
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
      created_at: "2026-12-19 10:00:00+00", updated_at: "2026-12-20 12:00:00+00"
    };
    const query = vi.fn(async (_statement: SqlStatement) => success([detail]));
    const adapter = createPostgresProjectAccessAdapter({ query, transaction: vi.fn() } as unknown as PersistencePort);
    await expect(adapter.getAccessibleProject({ actorId: projectId, correlationId: "detail" }, projectId)).resolves.toEqual(success({
      id: projectId, name: "Workflow project", workspaceId: workspaceA,
      description: "Saved configuration", status: "active",
      createdAt: "2026-12-19 10:00:00+00", updatedAt: "2026-12-20 12:00:00+00"
    }));
    expect(query).toHaveBeenCalledWith(expect.objectContaining({
      values: [projectId, projectId],
      text: expect.stringContaining('INNER JOIN "workspace_memberships"')
    }));
    expect(query.mock.calls[0]?.[0]?.text).toContain("membership.\"role\" IN ('admin', 'editor', 'viewer')");
    expect(query.mock.calls[0]?.[0]?.text).toContain('INNER JOIN "organization_memberships" AS organization_membership');
    expect(query.mock.calls[0]?.[0]?.text).toContain('organization_membership."user_id" = $2::uuid');
  });

  it("does not distinguish missing projects from projects outside the actor's Workspace memberships", async () => {
    const query = vi.fn(async (_statement: SqlStatement) => success([]));
    const adapter = createPostgresProjectAccessAdapter({ query, transaction: vi.fn() } as unknown as PersistencePort);
    await expect(adapter.getAccessibleProject({ actorId: projectId, correlationId: "detail" }, projectId)).resolves.toMatchObject({
      ok: false, error: { code: "PROJECT_NOT_FOUND_OR_FORBIDDEN" }
    });
  });

});
