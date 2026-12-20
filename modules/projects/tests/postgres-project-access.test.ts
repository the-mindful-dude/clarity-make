import { describe, expect, it, vi } from "vitest";
import { failure, success } from "@repo/core/client";
import type { PersistencePort, SqlStatement } from "@repo/core/client";
import { createPostgresProjectAccessAdapter } from "../src/postgres-project-access.js";

const actor = { actorId: "actor-1", correlationId: "request-1" };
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
      success([{ id: projectId, name: "Workflow project", workspaceId: workspaceA, updatedAt: "2026-12-20 12:00:00+00" }])
    );
    expect(query).toHaveBeenCalledWith({
      text: expect.stringContaining('WHERE "workspace_id" = ANY($1::uuid[])'),
      values: [[workspaceA, workspaceB]]
    });
    expect(query.mock.calls[0]?.[0]?.text).toContain('ORDER BY "workflows"."updated_at" DESC, "workflows"."id" ASC');
    expect(query.mock.calls[0]?.[0]?.text).toContain('"updated_at"::text AS "updated_at"');
  });

  it("rejects empty, duplicate, oversized or malformed Workspace scopes before querying", async () => {
    const { port, query } = persistence();
    const adapter = createPostgresProjectAccessAdapter(port);

    for (const scope of [[], [workspaceA, workspaceA], ["not-a-uuid"], Array.from({ length: 501 }, () => workspaceA)]) {
      await expect(adapter.listAccessibleProjects(actor, scope)).resolves.toMatchObject({
        ok: false,
        error: { code: "PROJECT_ACCESS_SCOPE_INVALID" }
      });
    }
    await expect(adapter.listAccessibleProjects({ ...actor, actorId: " " }, [workspaceA])).resolves.toMatchObject({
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

});
