import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/core/client";
import type { PersistencePort, PersistenceSession, SqlStatement } from "@repo/core/client";
import { createPostgresWorkspaceAccessAdapter } from "../src/postgres-access.adapter.js";

function setup(rows: readonly Record<string, unknown>[]) {
  const query = vi.fn(async <T extends Record<string, unknown>>(_statement: SqlStatement) =>
    success(rows as readonly T[])
  );
  const transaction = vi.fn(async <T>(_work: (session: PersistenceSession) => Promise<T>) =>
    success(undefined as T)
  );
  const persistence: PersistencePort = { query, transaction };
  return { adapter: createPostgresWorkspaceAccessAdapter(persistence), query };
}

describe("PostgreSQL Workspace access adapter", () => {
  it("lists only explicit Workspace memberships joined to the same Organization membership", async () => {
    const { adapter, query } = setup([
      { workspace_id: "workspace-1" },
      { workspace_id: "workspace-2" }
    ]);
    await expect(adapter.listAccessibleWorkspaceIds("actor-1")).resolves.toEqual(
      success(["workspace-1", "workspace-2"])
    );
    const statement = query.mock.calls[0]?.[0];
    expect(statement?.text).toContain('INNER JOIN "organization_memberships"');
    expect(statement?.text).toContain('"organization_memberships"."organization_id" = "workspace_memberships"."organization_id"');
    expect(statement?.values).toEqual(["actor-1"]);
  });

  it("returns a Workspace role together with trusted Organization administration context", async () => {
    const { adapter, query } = setup([{
      organization_member: true,
      organization_administrator: false,
      workspace_role: "editor"
    }]);
    await expect(adapter.getWorkspaceAuthorizationContext({
      workspaceId: "workspace-1",
      actorId: "actor-1"
    })).resolves.toEqual(success({
      organizationMember: true,
      organizationAdministrator: false,
      role: "editor"
    }));
    expect(query.mock.calls[0]?.[0]?.text).toContain('LEFT JOIN "organization_memberships"');
    expect(query.mock.calls[0]?.[0]?.text).toContain('LEFT JOIN "workspace_memberships"');
  });

  it("does not turn Organization administration into Workspace content membership", async () => {
    const { adapter } = setup([{
      organization_member: true,
      organization_administrator: true,
      workspace_role: null
    }]);
    const context = await adapter.getWorkspaceAuthorizationContext({
      workspaceId: "workspace-1",
      actorId: "organization-admin"
    });
    expect(context).toEqual(success({
      organizationMember: true,
      organizationAdministrator: true,
      role: null
    }));
  });

  it("resolves Project access through the Project's Workspace membership", async () => {
    const { adapter, query } = setup([{
      organization_member: true,
      organization_administrator: false,
      workspace_role: "viewer"
    }]);
    await expect(adapter.getProjectAuthorizationContext({
      projectId: "project-1",
      actorId: "actor-1"
    })).resolves.toEqual(success({
      organizationMember: true,
      organizationAdministrator: false,
      role: "viewer"
    }));
    expect(query.mock.calls[0]?.[0]?.text).toContain('FROM "workflows"');
    expect(query.mock.calls[0]?.[0]?.text).toContain('INNER JOIN "workspaces"');
    expect(query.mock.calls[0]?.[0]?.text).toContain('AND "workspace_memberships"."organization_id" = "workspaces"."organization_id"');
  });

  it("returns no access context for an unknown Workspace or Project", async () => {
    const { adapter } = setup([]);
    await expect(adapter.getWorkspaceAuthorizationContext({
      workspaceId: "missing",
      actorId: "actor-1"
    })).resolves.toEqual(success(null));
    await expect(adapter.getProjectAuthorizationContext({
      projectId: "missing",
      actorId: "actor-1"
    })).resolves.toEqual(success(null));
  });

  it.each(["", " ", "\t", " actor-1 "])(
    "rejects malformed actor identifiers (%j) before issuing a query",
    async actorId => {
      const { adapter, query } = setup([]);
      await expect(adapter.listAccessibleWorkspaceIds(actorId)).resolves.toMatchObject({
        ok: false,
        error: { code: "INVALID_WORKSPACE_ACCESS_ACTOR" }
      });
      expect(query).not.toHaveBeenCalled();
    }
  );

  it.each(["", " ", "\t", " workspace-1 "])(
    "rejects malformed Workspace scope identifiers (%j) before querying",
    async workspaceId => {
      const { adapter, query } = setup([]);
      await expect(adapter.getWorkspaceAuthorizationContext({
        workspaceId,
        actorId: "actor-1"
      })).resolves.toMatchObject({
        ok: false,
        error: { code: "INVALID_WORKSPACE_ACCESS_SCOPE" }
      });
      expect(query).not.toHaveBeenCalled();
    }
  );

  it.each(["", " ", "\t", " project-1 "])(
    "rejects malformed Project scope identifiers (%j) before querying",
    async projectId => {
      const { adapter, query } = setup([]);
      await expect(adapter.getProjectAuthorizationContext({
        projectId,
        actorId: "actor-1"
      })).resolves.toMatchObject({
        ok: false,
        error: { code: "INVALID_PROJECT_ACCESS_SCOPE" }
      });
      expect(query).not.toHaveBeenCalled();
    }
  );

  it("fails closed on malformed persisted access context", async () => {
    const { adapter } = setup([{
      organization_member: false,
      organization_administrator: true,
      workspace_role: "admin"
    }]);
    await expect(adapter.getWorkspaceAuthorizationContext({
      workspaceId: "workspace-1",
      actorId: "actor-1"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_ACCESS_ROW_INVALID" }
    });
  });

  it.each(["", " ", " workspace-1 ", "\t"])(
    "rejects malformed persisted Workspace identifiers (%j)",
    async workspaceId => {
      const { adapter, query } = setup([{ workspace_id: workspaceId }]);
      await expect(adapter.listAccessibleWorkspaceIds("actor-1")).resolves.toMatchObject({
        ok: false,
        error: { code: "WORKSPACE_ACCESS_ROW_INVALID" }
      });
      expect(query).toHaveBeenCalledTimes(1);
    }
  );

  it("propagates persistence failures instead of treating them as missing Workspace access", async () => {
    const query = vi.fn(async () => ({
      ok: false as const,
      error: { code: "DATABASE_UNAVAILABLE", message: "Database unavailable", retryable: true }
    }));
    const persistence: PersistencePort = {
      query,
      transaction: vi.fn(async <T>(_work: (session: PersistenceSession) => Promise<T>) =>
        success(undefined as T))
    };
    const adapter = createPostgresWorkspaceAccessAdapter(persistence);

    await expect(adapter.getWorkspaceAuthorizationContext({
      workspaceId: "workspace-1",
      actorId: "actor-1"
    })).resolves.toEqual({
      ok: false,
      error: { code: "DATABASE_UNAVAILABLE", message: "Database unavailable", retryable: true }
    });
  });
});
