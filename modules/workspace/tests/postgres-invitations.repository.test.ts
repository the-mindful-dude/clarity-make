import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/core/client";
import type {
  PersistencePort,
  PersistenceSession,
  SqlStatement
} from "@repo/core/client";
import { createPostgresWorkspaceInvitationRepository } from "../src/postgres-invitations.repository.js";

function setup(options: {
  readonly query?: (statement: SqlStatement) => readonly Record<string, unknown>[];
  readonly transactionQuery?: (statement: SqlStatement) => readonly Record<string, unknown>[];
} = {}) {
  const query = vi.fn(async <T extends Record<string, unknown>>(statement: SqlStatement) =>
    success((options.query?.(statement) ?? []) as readonly T[])
  );
  const transactionQuery = vi.fn(async <T extends Record<string, unknown>>(statement: SqlStatement) =>
    (options.transactionQuery?.(statement) ?? []) as readonly T[]
  );
  const session: PersistenceSession = { query: transactionQuery };
  const transaction = vi.fn(async <T>(work: (session: PersistenceSession) => Promise<T>) =>
    success(await work(session))
  );
  const persistence: PersistencePort = { query, transaction };
  return {
    repository: createPostgresWorkspaceInvitationRepository(persistence),
    query,
    transaction,
    transactionQuery
  };
}

const input = {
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
  it("serializes replacement and stores only a digest in a transaction", async () => {
    const { repository, transaction, transactionQuery } = setup({
      transactionQuery: (statement) => statement.text.includes("RETURNING \"id\"")
        ? [{ id: "workspace-invitation-2" }]
        : []
    });
    await expect(repository.createOrReplacePending(input)).resolves.toEqual(
      success({ id: "workspace-invitation-2" })
    );
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transactionQuery).toHaveBeenCalledTimes(3);
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain("pg_advisory_xact_lock");
    expect(transactionQuery.mock.calls[0]?.[0]?.values).toEqual([
      "workspace-1",
      "person@example.com"
    ]);
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("SET \"status\" = 'revoked'");
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain("INSERT INTO \"workspace_invitations\"");
    expect(transactionQuery.mock.calls[2]?.[0]?.values).toEqual([
      "workspace-1",
      "organization-1",
      "person@example.com",
      "editor",
      "a".repeat(64),
      "workspace-admin-1",
      input.expiresAt,
      input.createdAt
    ]);
  });

  it("locks and consumes the invitation while creating Organization and Workspace memberships atomically", async () => {
    const { repository, transactionQuery } = setup({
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
        if (statement.text.includes("INSERT INTO \"workspace_memberships\"")) {
          return [{ user_id: "invitee-1" }];
        }
        if (statement.text.includes("UPDATE \"workspace_invitations\"")) {
          return [{ id: "workspace-invitation-1" }];
        }
        return [];
      }
    });
    await expect(repository.acceptPending({
      tokenHash: "b".repeat(64),
      normalizedEmail: "person@example.com",
      userId: "invitee-1"
    })).resolves.toEqual(success({
      kind: "accepted",
      workspaceId: "workspace-1",
      organizationId: "organization-1",
      role: "editor"
    }));
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain("FOR UPDATE");
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("INSERT INTO \"organization_memberships\"");
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("ON CONFLICT");
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain("INSERT INTO \"workspace_memberships\"");
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain("SET \"status\" = 'accepted'");
  });

  it("does not create membership when the invitation email does not match", async () => {
    const { repository, transactionQuery } = setup({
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
      tokenHash: "b".repeat(64),
      normalizedEmail: "person@example.com",
      userId: "invitee-1"
    })).resolves.toEqual(success({ kind: "invalid" }));
    expect(transactionQuery).toHaveBeenCalledTimes(1);
  });

  it("expires an invitation without adding either membership", async () => {
    const { repository, transactionQuery } = setup({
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
      tokenHash: "b".repeat(64),
      normalizedEmail: "person@example.com",
      userId: "invitee-1"
    })).resolves.toEqual(success({ kind: "expired" }));
    expect(transactionQuery).toHaveBeenCalledTimes(2);
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("SET \"status\" = 'expired'");
  });

  it("does not duplicate an existing Workspace membership", async () => {
    const { repository, transactionQuery } = setup({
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
      tokenHash: "b".repeat(64),
      normalizedEmail: "person@example.com",
      userId: "invitee-1"
    })).resolves.toEqual(success({ kind: "already-member" }));
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain("ON CONFLICT");
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain("SET \"status\" = 'revoked'");
  });

  it("revokes only a pending invitation in the requested Workspace", async () => {
    const { repository, query } = setup({
      query: () => [{ id: "workspace-invitation-1" }]
    });
    await expect(repository.revokePending({
      workspaceId: "workspace-1",
      invitationId: "workspace-invitation-1",
      allowedRoles: ["editor", "viewer"]
    })).resolves.toEqual(success(true));
    expect(query.mock.calls[0]?.[0]?.text).toContain("\"workspace_id\" = $2");
    expect(query.mock.calls[0]?.[0]?.text).toContain("\"status\" = 'pending'");
    expect(query.mock.calls[0]?.[0]?.text).toContain("\"role\" = ANY($3::text[])");
    expect(query.mock.calls[0]?.[0]?.values).toEqual(["workspace-invitation-1", "workspace-1", ["editor", "viewer"]]);
  });
});
