import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/core/client";
import type { PersistencePort, PersistenceSession, SqlStatement } from "@repo/core/client";
import { createPostgresWorkspaceMembershipRepository } from "../src/postgres-memberships.repository.js";

function setup(rows: readonly Record<string, unknown>[] = []) {
  const query = vi.fn(async <T extends Record<string, unknown>>(statement: SqlStatement) =>
    success(rows as readonly T[])
  );
  const persistence: PersistencePort = {
    query,
    transaction: vi.fn(async <T>(_work: (session: PersistenceSession) => Promise<T>) => success(undefined as T))
  };
  return { repository: createPostgresWorkspaceMembershipRepository(persistence), query };
}

describe("PostgreSQL Workspace membership repository", () => {
  it("changes a role within the expected Workspace and Organization and assignable role set", async () => {
    const { repository, query } = setup([{ user_id: "viewer-1", role: "editor" }]);
    await expect(repository.changeRole({
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      userId: "viewer-1",
      expectedRole: "viewer",
      nextRole: "editor",
      allowedRoles: ["editor", "viewer"]
    })).resolves.toEqual(success(true));
    expect(query.mock.calls[0]?.[0]?.text).toContain('"workspace_id" = $1');
    expect(query.mock.calls[0]?.[0]?.text).toContain('"organization_id" = $2');
    expect(query.mock.calls[0]?.[0]?.text).toContain('"role" = ANY($6::text[])');
    expect(query.mock.calls[0]?.[0]?.text).toContain('$5 = ANY($6::text[])');
    expect(query.mock.calls[0]?.[0]?.values).toEqual([
      "workspace-1",
      "organization-1",
      "viewer-1",
      "viewer",
      "editor",
      ["editor", "viewer"]
    ]);
  });

  it("refuses a role change outside the caller's assignable role set before SQL", async () => {
    const { repository, query } = setup();
    await expect(repository.changeRole({
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      userId: "member-1",
      expectedRole: "editor",
      nextRole: "admin",
      allowedRoles: ["editor", "viewer"]
    })).resolves.toEqual(success(false));
    expect(query).not.toHaveBeenCalled();
  });

  it("removes a membership only within the scoped Workspace and allowed role set", async () => {
    const { repository, query } = setup([{ user_id: "viewer-1", role: "viewer" }]);
    await expect(repository.remove({
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      userId: "viewer-1",
      expectedRole: "viewer",
      allowedRoles: ["editor", "viewer"]
    })).resolves.toEqual(success(true));
    expect(query.mock.calls[0]?.[0]?.text).toContain('DELETE FROM "workspace_memberships"');
    expect(query.mock.calls[0]?.[0]?.text).toContain('"role" = ANY($5::text[])');
    expect(query.mock.calls[0]?.[0]?.values).toEqual([
      "workspace-1",
      "organization-1",
      "viewer-1",
      "viewer",
      ["editor", "viewer"]
    ]);
  });

  it("does not remove a Workspace Admin when the actor cannot assign that role", async () => {
    const { repository, query } = setup();
    await expect(repository.remove({
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      userId: "admin-1",
      expectedRole: "admin",
      allowedRoles: ["editor", "viewer"]
    })).resolves.toEqual(success(false));
    expect(query).not.toHaveBeenCalled();
  });
});
