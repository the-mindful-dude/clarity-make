import { describe, expect, it, vi } from "vitest";
import { failure, success } from "@repo/core/client";
import type { DomainEvent, PersistencePort, PersistenceSession, SqlStatement } from "@repo/core/client";
import { createPostgresWorkspaceMembershipRepository } from "../src/postgres-memberships.repository.js";

function setup(options: {
  readonly rows?: readonly Record<string, unknown>[];
  readonly queryResults?: readonly (readonly Record<string, unknown>[])[];
  readonly outboxFails?: boolean;
  readonly actorOrganizationRole?: string | null;
  readonly actorWorkspaceRole?: string | null;
} = {}) {
  const query = vi.fn(async <T extends Record<string, unknown>>() => success([] as readonly T[]));
  let queryIndex = 0;
  const transactionQuery = vi.fn(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
    const indexedRows = options.queryResults?.[queryIndex];
    queryIndex += 1;
    if (indexedRows !== undefined) return indexedRows as readonly T[];
    if (statement.text.includes('SELECT "id" FROM "organizations"')) return [{ id: "organization-1" }] as readonly T[];
    if (statement.text.includes('SELECT "id" FROM "workspaces"')) return [{ id: "workspace-1" }] as readonly T[];
    if (statement.text.startsWith('SELECT "role"') && statement.text.includes('FROM "organization_memberships"')) {
      const role = options.actorOrganizationRole === undefined ? "admin" : options.actorOrganizationRole;
      return (role ? [{ role }] : []) as readonly T[];
    }
    if (statement.text.startsWith('SELECT "role"') && statement.text.includes('FROM "workspace_memberships"')) {
      return (options.actorWorkspaceRole ? [{ role: options.actorWorkspaceRole }] : []) as readonly T[];
    }
    return (options.rows ?? []) as readonly T[];
  });
  const session: PersistenceSession = { query: transactionQuery };
  const transaction = vi.fn(async <T>(work: (session: PersistenceSession) => Promise<T>) => {
    try {
      return success(await work(session));
    } catch {
      return failure({
        code: "PERSISTENCE_TRANSACTION_FAILED",
        message: "The persistence transaction could not be completed.",
        retryable: false
      });
    }
  });
  const enqueue = vi.fn(async (_event: DomainEvent) => options.outboxFails
    ? failure({ code: "OUTBOX_WRITE_FAILED", message: "Audit append failed.", retryable: false })
    : success(undefined));
  const outboxForSession = vi.fn((_session: PersistenceSession) => ({ enqueue }));
  const persistence: PersistencePort = { query, transaction };
  return {
    repository: createPostgresWorkspaceMembershipRepository(persistence, outboxForSession),
    query,
    transaction,
    transactionQuery,
    enqueue,
    outboxForSession,
    session
  };
}

describe("PostgreSQL Workspace membership repository", () => {
  it("changes a role within Workspace and Organization scope and appends the role-change event atomically", async () => {
    const { repository, transactionQuery, enqueue, outboxForSession, session } = setup({
      rows: [{ user_id: "viewer-1", role: "editor" }]
    });
    await expect(repository.changeRole({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      userId: "viewer-1",
      actorId: "admin-1",
      expectedRole: "viewer",
      nextRole: "editor",
      allowedRoles: ["editor", "viewer"]
    })).resolves.toEqual(success("changed"));
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain('FROM "organizations"');
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain('FROM "workspaces"');
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("FOR UPDATE");
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain('FROM "organization_memberships"');
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain("FOR SHARE");
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain('FROM "workspace_memberships"');
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain("FOR SHARE");
    expect(transactionQuery.mock.calls[4]?.[0]?.text).toContain('"workspace_id" = $1');
    expect(transactionQuery.mock.calls[4]?.[0]?.text).toContain('"organization_id" = $2');
    expect(transactionQuery.mock.calls[4]?.[0]?.text).toContain('"role" = ANY($6::text[])');
    expect(transactionQuery.mock.calls[4]?.[0]?.values).toEqual([
      "workspace-1", "organization-1", "viewer-1", "viewer", "editor", ["editor", "viewer"]
    ]);
    expect(outboxForSession).toHaveBeenCalledWith(session);
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      type: "workspace.membership-role-changed.v1",
      payload: {
        workspaceId: "workspace-1",
        organizationId: "organization-1",
        userId: "viewer-1",
        previousRole: "viewer",
        role: "editor",
        actorId: "admin-1"
      }
    }));
  });

  it("refuses a role change outside the caller's assignable role set before SQL", async () => {
    const { repository, transactionQuery } = setup();
    await expect(repository.changeRole({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      userId: "member-1",
      actorId: "admin-1",
      expectedRole: "editor",
      nextRole: "admin",
      allowedRoles: ["editor", "viewer"]
    })).resolves.toEqual(success("not-found-or-changed"));
    expect(transactionQuery).not.toHaveBeenCalled();
  });

  it("removes a membership only within the scoped Workspace and appends a removal event", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      rows: [{ user_id: "viewer-1", role: "viewer" }]
    });
    await expect(repository.remove({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      userId: "viewer-1",
      actorId: "admin-1",
      expectedRole: "viewer",
      allowedRoles: ["editor", "viewer"]
    })).resolves.toEqual(success("changed"));
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain('FROM "organizations"');
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain('FROM "workspaces"');
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain('FROM "organization_memberships"');
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain('FROM "workspace_memberships"');
    expect(transactionQuery.mock.calls[4]?.[0]?.text).toContain('DELETE FROM "workspace_memberships"');
    expect(transactionQuery.mock.calls[4]?.[0]?.text).toContain('"role" = ANY($5::text[])');
    expect(transactionQuery.mock.calls[4]?.[0]?.values).toEqual([
      "workspace-1", "organization-1", "viewer-1", "viewer", ["editor", "viewer"]
    ]);
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      type: "workspace.membership-removed.v1",
      payload: {
        workspaceId: "workspace-1",
        organizationId: "organization-1",
        userId: "viewer-1",
        previousRole: "viewer",
        actorId: "admin-1"
      }
    }));
  });

  it("does not remove a Workspace Admin when the actor cannot assign that role", async () => {
    const { repository, transactionQuery } = setup();
    await expect(repository.remove({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      userId: "admin-1",
      actorId: "workspace-admin-2",
      expectedRole: "admin",
      allowedRoles: ["editor", "viewer"]
    })).resolves.toEqual(success("not-found-or-changed"));
    expect(transactionQuery).not.toHaveBeenCalled();
  });


  it("serializes administrator demotion and refuses to demote the final Workspace Admin", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      queryResults: [
        [{ id: "organization-1" }],
        [{ id: "workspace-1" }],
        [{ role: "admin" }],
        [],
        [{ user_id: "admin-1", role: "admin" }],
        []
      ]
    });
    await expect(repository.changeRole({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1", organizationId: "organization-1",
      userId: "admin-1", actorId: "org-admin",
      expectedRole: "admin", nextRole: "editor",
      allowedRoles: ["admin", "editor", "viewer"]
    })).resolves.toEqual(success("last-admin"));
    expect(transactionQuery).toHaveBeenCalledTimes(6);
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain('FROM "organizations"');
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain('FROM "workspaces"');
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain('FROM "organization_memberships"');
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain('FROM "workspace_memberships"');
    expect(transactionQuery.mock.calls[4]?.[0]?.text).toContain('WHERE "workspace_id" = $1 AND "organization_id" = $2 AND "user_id" = $3');
    expect(transactionQuery.mock.calls[4]?.[0]?.values).toEqual(["workspace-1", "organization-1", "admin-1"]);
    expect(transactionQuery.mock.calls[5]?.[0]?.text).toContain('"role" = \'admin\'');
    expect(transactionQuery.mock.calls[5]?.[0]?.values).toEqual(["workspace-1", "organization-1", "admin-1"]);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("allows removing an administrator when another administrator remains", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      queryResults: [
        [{ id: "organization-1" }],
        [{ id: "workspace-1" }],
        [{ role: "admin" }],
        [],
        [{ user_id: "admin-1", role: "admin" }],
        [{ user_id: "admin-2", role: "admin" }],
        [{ user_id: "admin-1", role: "admin" }]
      ]
    });
    await expect(repository.remove({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1", organizationId: "organization-1",
      userId: "admin-1", actorId: "org-admin",
      expectedRole: "admin", allowedRoles: ["admin", "editor", "viewer"]
    })).resolves.toEqual(success("changed"));
    expect(transactionQuery).toHaveBeenCalledTimes(7);
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain('FROM "organizations"');
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain('FROM "workspaces"');
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("FOR UPDATE");
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      type: "workspace.membership-removed.v1"
    }));
  });

  it("fails closed when the actor's persisted role no longer authorizes Workspace membership changes", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      actorOrganizationRole: "member",
      actorWorkspaceRole: "editor",
      rows: [{ user_id: "target-1", role: "viewer" }]
    });
    await expect(repository.changeRole({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1", organizationId: "organization-1",
      userId: "target-1", actorId: "former-admin",
      expectedRole: "viewer", nextRole: "editor",
      allowedRoles: ["admin", "editor", "viewer"]
    })).resolves.toEqual(success("forbidden"));
    await expect(repository.remove({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1", organizationId: "organization-1",
      userId: "target-1", actorId: "former-admin",
      expectedRole: "viewer", allowedRoles: ["admin", "editor", "viewer"]
    })).resolves.toEqual(success("forbidden"));
    expect(transactionQuery.mock.calls.filter(([statement]) =>
      statement.text.includes('UPDATE "workspace_memberships"') ||
      statement.text.includes('DELETE FROM "workspace_memberships"')
    )).toHaveLength(0);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("does not allow a persisted Workspace Admin to mutate another Admin despite a broader stale access snapshot", async () => {
    const { repository, transactionQuery } = setup({
      actorOrganizationRole: "member",
      actorWorkspaceRole: "admin"
    });
    await expect(repository.remove({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1", organizationId: "organization-1",
      userId: "target-admin", actorId: "workspace-admin",
      expectedRole: "admin", allowedRoles: ["admin", "editor", "viewer"]
    })).resolves.toEqual(success("forbidden"));
    expect(transactionQuery).toHaveBeenCalledTimes(4);
  });

  it("rolls back a role change when its audit append fails", async () => {
    const { repository, enqueue } = setup({
      rows: [{ user_id: "viewer-1", role: "editor" }],
      outboxFails: true
    });
    await expect(repository.changeRole({
      correlationId: "workspace-membership-request",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      userId: "viewer-1",
      actorId: "admin-1",
      expectedRole: "viewer",
      nextRole: "editor",
      allowedRoles: ["editor", "viewer"]
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "PERSISTENCE_TRANSACTION_FAILED" }
    });
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
});
