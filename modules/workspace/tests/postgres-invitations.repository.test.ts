import { describe, expect, it, vi } from "vitest";
import { failure, success } from "@repo/core/client";
import type {
  DomainEvent,
  PersistencePort,
  PersistenceSession,
  SqlStatement
} from "@repo/core/client";
import { createPostgresWorkspaceInvitationRepository } from "../src/postgres-invitations.repository.js";

function setup(options: {
  readonly transactionQuery?: (statement: SqlStatement) => readonly Record<string, unknown>[];
  readonly outboxFails?: boolean;
} = {}) {
  const query = vi.fn(async <T extends Record<string, unknown>>() => success([] as readonly T[]));
  const transactionQuery = vi.fn(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
    const configured = options.transactionQuery?.(statement);
    if (configured && configured.length > 0) return configured as readonly T[];
    if (statement.text.includes('FROM "organizations"')) return [{ id: "organization-1" }] as unknown as readonly T[];
    if (statement.text.includes('FROM "workspaces"')) return [{ id: "workspace-1", organization_id: "organization-1" }] as unknown as readonly T[];
    if (statement.text.includes('FROM "organization_memberships"')) return [{ role: "member" }] as unknown as readonly T[];
    if (statement.text.includes('FROM "workspace_memberships"')) return [{ role: "admin" }] as unknown as readonly T[];
    return (configured ?? []) as readonly T[];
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
    ? failure({
        code: "OUTBOX_WRITE_FAILED",
        message: "The audit event could not be stored.",
        retryable: false
      })
    : success(undefined));
  const outboxForSession = vi.fn((_session: PersistenceSession) => ({ enqueue }));
  const persistence: PersistencePort = { query, transaction };
  return {
    repository: createPostgresWorkspaceInvitationRepository(persistence, outboxForSession),
    query,
    transaction,
    transactionQuery,
    enqueue,
    outboxForSession,
    session
  };
}

const input = {
  correlationId: "workspace-repository-request",
  workspaceId: "workspace-1",
  organizationId: "organization-1",
  normalizedEmail: "person@example.com",
  role: "editor" as const,
  tokenHash: "a".repeat(64),
  invitedBy: "workspace-admin-1",
  createdAt: new Date("2026-12-16T10:00:00.000Z"),
  expiresAt: new Date("2026-12-23T10:00:00.000Z")
};

describe("PostgreSQL Workspace invitation repository", () => {
  it("rejects invitation issuance when persisted membership no longer grants authority", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      transactionQuery: statement => statement.text.includes('FROM "organization_memberships"')
        ? [{ role: "member" }]
        : statement.text.includes('FROM "workspace_memberships"')
          ? [{ role: "editor" }]
          : []
    });
    await expect(repository.createOrReplacePending(input)).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_INVITATION_FORBIDDEN", retryable: false }
    });
    expect(transactionQuery).toHaveBeenCalledTimes(4);
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain('FROM "organization_memberships"');
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain('FROM "workspace_memberships"');
    expect(enqueue).not.toHaveBeenCalled();
    expect(transactionQuery.mock.calls.some(([statement]) => statement.text.includes("pg_advisory_xact_lock"))).toBe(false);
  });

  it("serializes replacement, stores only a digest and appends issuance/replacement events atomically", async () => {
    const { repository, transaction, transactionQuery, enqueue, outboxForSession, session } = setup({
      transactionQuery: (statement) => {
        if (statement.text.includes('UPDATE "workspace_invitations"')) {
          return [{ id: "workspace-invitation-1", role: "viewer" }];
        }
        if (statement.text.includes('INSERT INTO "workspace_invitations"')) {
          return [{ id: "workspace-invitation-2" }];
        }
        return [];
      }
    });
    await expect(repository.createOrReplacePending(input)).resolves.toEqual(
      success({ id: "workspace-invitation-2" })
    );
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transactionQuery).toHaveBeenCalledTimes(7);
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain('FROM "organizations"');
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain("FOR KEY SHARE");
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain('FROM "workspaces"');
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("FOR KEY SHARE");
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain('FROM "organization_memberships"');
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain("FOR SHARE");
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain('FROM "workspace_memberships"');
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain("FOR SHARE");
    expect(transactionQuery.mock.calls[4]?.[0]?.text).toContain("pg_advisory_xact_lock");
    expect(transactionQuery.mock.calls[5]?.[0]?.text).toContain('RETURNING "id", "role"');
    expect(transactionQuery.mock.calls[6]?.[0]?.text).toContain('INSERT INTO "workspace_invitations"');
    expect(transactionQuery.mock.calls[6]?.[0]?.values).toEqual([
      input.id, "workspace-1", "organization-1", "person@example.com", "editor",
      "a".repeat(64), "workspace-admin-1", input.expiresAt, input.createdAt
    ]);
    expect(outboxForSession).toHaveBeenCalledTimes(2);
    expect(outboxForSession).toHaveBeenCalledWith(session);
    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(enqueue.mock.calls[0]?.[0]).toMatchObject({
      type: "workspace.invitation-state-changed.v1",
      correlationId: "workspace-repository-request",
      payload: {
        workspaceId: "workspace-1",
        organizationId: "organization-1",
        invitationId: "workspace-invitation-1",
        previousStatus: "pending",
        status: "revoked",
        reason: "replaced",
        actorId: "workspace-admin-1"
      }
    });
    expect(enqueue.mock.calls[1]?.[0]).toMatchObject({
      type: "workspace.invitation-state-changed.v1",
      payload: {
        invitationId: "workspace-invitation-2",
        previousStatus: null,
        status: "pending",
        reason: "issued",
        actorId: "workspace-admin-1"
      }
    });
  });

  it("creates both memberships and appends membership/acceptance events atomically", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      transactionQuery: (statement) => {
        if (statement.text.includes("SELECT")) return [{
          id: "workspace-invitation-1",
          workspace_id: "workspace-1",
          organization_id: "organization-1",
          normalized_email: "person@example.com",
          role: "editor",
          status: "pending",
          is_unexpired: true
        }];
        if (statement.text.includes('INSERT INTO "workspace_memberships"')) return [{ user_id: "invitee-1" }];
        if (statement.text.includes('UPDATE "workspace_invitations"')) return [{ id: "workspace-invitation-1" }];
        return [];
      }
    });
    await expect(repository.acceptPending({
      correlationId: "workspace-repository-request",
      tokenHash: "b".repeat(64),
      normalizedEmail: "person@example.com",
      userId: "invitee-1"
    })).resolves.toEqual(success({
      kind: "accepted",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      role: "editor"
    }));
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain('FROM "workspace_invitations"');
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain('FROM "organizations"');
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain('FROM "workspaces"');
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain("FOR UPDATE");
    expect(transactionQuery.mock.calls[4]?.[0]?.text).toContain('INSERT INTO "organization_memberships"');
    expect(transactionQuery.mock.calls[5]?.[0]?.text).toContain('INSERT INTO "workspace_memberships"');
    expect(transactionQuery.mock.calls[6]?.[0]?.text).toContain('SET "status" = \'accepted\'');
    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(enqueue.mock.calls[0]?.[0]).toMatchObject({
      type: "workspace.membership-created.v1",
      correlationId: "workspace-repository-request",
      payload: {
        workspaceId: "workspace-1",
        organizationId: "organization-1",
        userId: "invitee-1",
        role: "editor",
        invitationId: "workspace-invitation-1"
      }
    });
    expect(enqueue.mock.calls[1]?.[0]).toMatchObject({
      type: "workspace.invitation-state-changed.v1",
      payload: { status: "accepted", actorId: "invitee-1", reason: "accepted" }
    });
  });

  it("does not create membership or events when the invitation email does not match", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      transactionQuery: () => [{
        id: "workspace-invitation-1",
        workspace_id: "workspace-1",
        organization_id: "organization-1",
        normalized_email: "other@example.com",
        role: "editor",
        status: "pending",
        is_unexpired: true
      }]
    });
    await expect(repository.acceptPending({
      correlationId: "workspace-repository-request",
      tokenHash: "b".repeat(64),
      normalizedEmail: "person@example.com",
      userId: "invitee-1"
    })).resolves.toEqual(success({ kind: "invalid" }));
    expect(transactionQuery).toHaveBeenCalledTimes(4);
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain('FROM "workspace_invitations"');
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain('FROM "organizations"');
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain('FROM "workspaces"');
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain("FOR UPDATE");
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("marks expired invitations and records the transition", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      transactionQuery: (statement) => statement.text.includes("SELECT")
        ? [{
            id: "workspace-invitation-1",
            workspace_id: "workspace-1",
            organization_id: "organization-1",
            normalized_email: "person@example.com",
            role: "editor",
            status: "pending",
            is_unexpired: false
          }]
        : []
    });
    await expect(repository.acceptPending({
      correlationId: "workspace-repository-request",
      tokenHash: "b".repeat(64),
      normalizedEmail: "person@example.com",
      userId: "invitee-1"
    })).resolves.toEqual(success({ kind: "expired" }));
    expect(transactionQuery.mock.calls[4]?.[0]?.text).toContain('SET "status" = \'expired\'');
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      type: "workspace.invitation-state-changed.v1",
      payload: expect.objectContaining({ status: "expired", actorId: null, subjectUserId: null, reason: "expired" })
    }));
  });

  it("revokes redundant invitations when the user already belongs to the Workspace", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      transactionQuery: (statement) => {
        if (statement.text.includes("SELECT")) return [{
          id: "workspace-invitation-1",
          workspace_id: "workspace-1",
          organization_id: "organization-1",
          normalized_email: "person@example.com",
          role: "editor",
          status: "pending",
          is_unexpired: true
        }];
        return [];
      }
    });
    await expect(repository.acceptPending({
      correlationId: "workspace-repository-request",
      tokenHash: "b".repeat(64),
      normalizedEmail: "person@example.com",
      userId: "invitee-1"
    })).resolves.toEqual(success({ kind: "already-member" }));
    expect(transactionQuery.mock.calls[6]?.[0]?.text).toContain('SET "status" = \'revoked\'');
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      type: "workspace.invitation-state-changed.v1",
      payload: expect.objectContaining({ status: "revoked", actorId: "invitee-1", reason: "already-member" })
    }));
  });

  it("revokes only a pending invitation in the requested Workspace and audits the trusted actor", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      transactionQuery: (statement) => statement.text.includes('UPDATE "workspace_invitations"')
        ? [{ id: "workspace-invitation-1", role: "editor", organization_id: "organization-1" }]
        : []
    });
    await expect(repository.revokePending({
      correlationId: "workspace-repository-request",
      workspaceId: "workspace-1",
      invitationId: "workspace-invitation-1",
      revokedBy: "workspace-admin-1",
      allowedRoles: ["editor", "viewer"]
    })).resolves.toEqual(success(true));
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain('FROM "organization_memberships"');
    expect(transactionQuery.mock.calls[4]?.[0]?.text).toContain('FROM "workspace_memberships"');
    expect(transactionQuery.mock.calls[5]?.[0]?.text).toContain('"workspace_id" = $2');
    expect(transactionQuery.mock.calls[5]?.[0]?.text).toContain('"organization_id" = $4');
    expect(transactionQuery.mock.calls[5]?.[0]?.text).toContain('"status" = \'pending\'');
    expect(transactionQuery.mock.calls[5]?.[0]?.values).toEqual([
      "workspace-invitation-1", "workspace-1", ["editor", "viewer"], "organization-1"
    ]);
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      type: "workspace.invitation-state-changed.v1",
      payload: expect.objectContaining({ actorId: "workspace-admin-1", reason: "revoked", status: "revoked" })
    }));
  });

  it("rejects Workspace invitation revocation when persisted authority is stale", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      transactionQuery: statement => {
        if (statement.text.includes('FROM "organization_memberships"')) return [{ role: "member" }];
        if (statement.text.includes('FROM "workspace_memberships"')) return [{ role: "editor" }];
        return [];
      }
    });
    await expect(repository.revokePending({
      correlationId: "workspace-repository-request",
      workspaceId: "workspace-1",
      invitationId: "workspace-invitation-1",
      revokedBy: "former-admin",
      allowedRoles: ["editor", "viewer"]
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "WORKSPACE_INVITATION_FORBIDDEN", retryable: false }
    });
    expect(transactionQuery).toHaveBeenCalledTimes(5);
    expect(transactionQuery.mock.calls.some(([statement]) => statement.text.includes('UPDATE "workspace_invitations"'))).toBe(false);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("expires due invitations in a bounded, skip-locked batch and audits each transition in the same transaction", async () => {
    const { repository, transaction, transactionQuery, enqueue } = setup({
      transactionQuery: (statement) => {
        if (statement.text.includes('UPDATE "workspace_invitations" AS "invitation"')) return [
          { id: "expired-1", workspace_id: "workspace-1", organization_id: "organization-1", role: "editor" },
          { id: "expired-2", workspace_id: "workspace-2", organization_id: "organization-2", role: "viewer" }
        ];
        if (statement.text.includes('FROM "workspace_invitations"')) return [
          { organization_id: "organization-2", workspace_id: "workspace-2" },
          { organization_id: "organization-1", workspace_id: "workspace-1" }
        ];
        if (statement.text.includes('FROM "organizations"')) return [{ id: "organization-1" }, { id: "organization-2" }];
        if (statement.text.includes('FROM "workspaces"')) return [
          { id: "workspace-1", organization_id: "organization-1" },
          { id: "workspace-2", organization_id: "organization-2" }
        ];
        return [];
      }
    });
    await expect(repository.expirePending({ limit: 75 })).resolves.toEqual(success(2));
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transactionQuery).toHaveBeenCalledTimes(4);
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain('FROM "workspace_invitations"');
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain('FROM "organizations"');
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain('ORDER BY "id" ASC');
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("FOR KEY SHARE");
    expect(transactionQuery.mock.calls[1]?.[0]?.values).toEqual([["organization-1", "organization-2"]]);
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain('FROM "workspaces"');
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain("FOR KEY SHARE");
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain("FOR UPDATE SKIP LOCKED");
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain('"expires_at" <= clock_timestamp()');
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain('ORDER BY "expires_at" ASC, "id" ASC');
    expect(transactionQuery.mock.calls[3]?.[0]?.values).toEqual([75, ["organization-1", "organization-2"], ["workspace-1", "workspace-2"]]);
    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(enqueue).toHaveBeenNthCalledWith(1, expect.objectContaining({
      type: "workspace.invitation-state-changed.v1",
      payload: {
        workspaceId: "workspace-1",
        organizationId: "organization-1",
        invitationId: "expired-1",
        previousStatus: "pending",
        status: "expired",
        role: "editor",
        actorId: null,
        subjectUserId: null,
        reason: "expired"
      }
    }));
    expect(enqueue.mock.calls[0]?.[0]?.correlationId).toBe(enqueue.mock.calls[1]?.[0]?.correlationId);
  });

  it("rejects invalid expiry batch sizes without opening a transaction", async () => {
    const { repository, transaction } = setup();
    await expect(repository.expirePending({ limit: 0 })).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_WORKSPACE_INVITATION_EXPIRY_BATCH" }
    });
    await expect(repository.expirePending({ limit: 501 })).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_WORKSPACE_INVITATION_EXPIRY_BATCH" }
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rolls back an expiry batch when an audit event cannot be appended", async () => {
    const { repository, enqueue } = setup({
      outboxFails: true,
      transactionQuery: (statement) => {
        if (statement.text.includes('UPDATE "workspace_invitations" AS "invitation"')) return [{ id: "expired-1", workspace_id: "workspace-1", organization_id: "organization-1", role: "editor" }];
        if (statement.text.includes('FROM "workspace_invitations"')) return [{ organization_id: "organization-1", workspace_id: "workspace-1" }];
        return [];
      }
    });
    await expect(repository.expirePending({ limit: 10 })).resolves.toMatchObject({
      ok: false,
      error: { code: "PERSISTENCE_TRANSACTION_FAILED" }
    });
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it("rolls back the invitation write when the durable audit append fails", async () => {
    const { repository, enqueue } = setup({
      outboxFails: true,
      transactionQuery: (statement) => statement.text.includes('INSERT INTO "workspace_invitations"')
        ? [{ id: "workspace-invitation-2" }]
        : []
    });
    await expect(repository.createOrReplacePending(input)).resolves.toMatchObject({
      ok: false,
      error: { code: "PERSISTENCE_TRANSACTION_FAILED" }
    });
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
});
