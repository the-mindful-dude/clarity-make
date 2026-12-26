import { describe, expect, it, vi } from "vitest";
import { failure, success } from "@repo/core/client";
import type {
  DomainEvent,
  PersistencePort,
  PersistenceSession,
  SqlStatement
} from "@repo/core/client";
import { createPostgresOrganizationMembershipRepository } from "../src/postgres-memberships.repository.js";

function setup(options: {
  readonly transactionQuery?: (statement: SqlStatement) => readonly Record<string, unknown>[];
  readonly outboxFails?: boolean;
} = {}) {
  const query = vi.fn(async <T extends Record<string, unknown>>() => success([] as readonly T[]));
  const transactionQuery = vi.fn(async <T extends Record<string, unknown>>(statement: SqlStatement) =>
    (options.transactionQuery?.(statement) ?? []) as readonly T[]
  );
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
    repository: createPostgresOrganizationMembershipRepository(persistence, outboxForSession),
    query,
    transaction,
    transactionQuery,
    enqueue,
    outboxForSession,
    session
  };
}

describe("PostgreSQL Organization membership repository", () => {
  it("changes a role only when the expected current role still matches and appends an audit event", async () => {
    const { repository, transactionQuery, enqueue, outboxForSession, session } = setup({
      transactionQuery: (statement) => statement.text.includes('FROM "organizations"')
        ? [{ id: "organization-1" }]
        : statement.text.includes('FROM "organization_memberships"') && statement.text.includes("FOR SHARE")
          ? [{ role: "owner" }]
          : statement.text.includes("UPDATE \"organization_memberships\"")
            ? [{ user_id: "member-1", role: "admin" }]
            : []
    });
    await expect(repository.changeRole({
      organizationId: "organization-1",
      userId: "member-1",
      actorId: "owner-1",
      correlationId: "membership-request",
      expectedRole: "member",
      nextRole: "admin"
    })).resolves.toEqual(success(true));
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain('FROM "organizations"');
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain("FOR KEY SHARE");
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("FOR SHARE");
    expect(transactionQuery.mock.calls[1]?.[0]?.values).toEqual(["organization-1", "owner-1"]);
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain('"role" = $3');
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain('"role" <> \'owner\'');
    expect(transactionQuery.mock.calls[2]?.[0]?.values).toEqual([
      "organization-1", "member-1", "member", "admin"
    ]);
    expect(outboxForSession).toHaveBeenCalledWith(session);
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      type: "organization.membership-role-changed.v1",
      correlationId: "membership-request",
      payload: expect.objectContaining({
        organizationId: "organization-1",
        userId: "member-1",
        previousRole: "member",
        role: "admin",
        actorId: "owner-1"
      })
    }));
  });

  it("never removes the Owner, even if the adapter is called directly", async () => {
    const { repository, transactionQuery } = setup();
    await expect(repository.remove({
      organizationId: "organization-1",
      userId: "owner-1",
      actorId: "owner-1",
      correlationId: "membership-request",
      expectedRole: "owner"
    })).resolves.toEqual(success(false));
    expect(transactionQuery).not.toHaveBeenCalled();
  });

  it("removes a membership only if its persisted role matches and appends a removal event", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      transactionQuery: (statement) => statement.text.includes('FROM "organizations"')
        ? [{ id: "organization-1" }]
        : statement.text.includes('FROM "organization_memberships"') && statement.text.includes("FOR SHARE")
          ? [{ role: "owner" }]
          : statement.text.includes('DELETE FROM "organization_memberships"')
            ? [{ user_id: "member-1", role: "member" }]
            : []
    });
    await expect(repository.remove({
      organizationId: "organization-1",
      userId: "member-1",
      actorId: "owner-1",
      correlationId: "membership-request",
      expectedRole: "member"
    })).resolves.toEqual(success(true));
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain('FROM "organizations"');
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain("FOR UPDATE");
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("FOR SHARE");
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain('FROM "workspaces"');
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain('NOT EXISTS');
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain('DELETE FROM "organization_memberships"');
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain('"role" = $3');
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      type: "organization.membership-removed.v1",
      correlationId: "membership-request",
      payload: expect.objectContaining({
        organizationId: "organization-1",
        userId: "member-1",
        previousRole: "member",
        actorId: "owner-1"
      })
    }));
  });

  it("refuses an Organization cascade that would remove the last Workspace Admin", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      transactionQuery: statement => statement.text.includes('FROM "organizations"')
        ? [{ id: "organization-1" }]
        : statement.text.includes('FROM "organization_memberships"') && statement.text.includes("FOR SHARE")
          ? [{ role: "owner" }]
          : statement.text.includes('FROM "workspaces"')
            ? [{ id: "workspace-1" }]
            : []
    });
    await expect(repository.remove({
      organizationId: "organization-1",
      userId: "member-1",
      actorId: "owner-1",
      correlationId: "membership-request",
      expectedRole: "member"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_MEMBER_IS_LAST_WORKSPACE_ADMIN", retryable: false }
    });
    expect(transactionQuery.mock.calls.some(([statement]) =>
      statement.text.includes('DELETE FROM "organization_memberships"')
    )).toBe(false);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("rejects a stale non-Owner actor inside the transaction before changing another member", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      transactionQuery: (statement) => statement.text.includes('FROM "organizations"')
        ? [{ id: "organization-1" }]
        : statement.text.includes('FROM "organization_memberships"') && statement.text.includes("FOR SHARE")
          ? [{ role: "admin" }]
          : []
    });
    await expect(repository.changeRole({
      organizationId: "organization-1", userId: "member-1", actorId: "former-owner",
      correlationId: "membership-request",
      expectedRole: "member", nextRole: "admin"
    })).resolves.toEqual(success(false));
    expect(transactionQuery).toHaveBeenCalledTimes(2);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("serializes ownership transfer and audits the owner change in the same transaction", async () => {
    const { repository, transaction, transactionQuery, enqueue } = setup({
      transactionQuery: (statement) => {
        if (statement.text.includes("SELECT") && statement.text.includes("IN ($2, $3)")) {
          return [
            { user_id: "owner-1", role: "owner" },
            { user_id: "member-1", role: "member" }
          ];
        }
        if (statement.text.includes("SELECT") && statement.text.includes('FROM "organizations"')) {
          return [{ id: "organization-1" }];
        }
        if (statement.text.includes("SET \"role\" = 'admin'")) return [{ user_id: "owner-1" }];
        if (statement.text.includes("SET \"role\" = 'owner'")) return [{ user_id: "member-1" }];
        return [];
      }
    });
    await expect(repository.transferOwnership({
      organizationId: "organization-1",
      currentOwnerId: "owner-1",
      nextOwnerId: "member-1",
      actorId: "owner-1",
      correlationId: "membership-request",
    })).resolves.toEqual(success(true));
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain('FROM "organizations"');
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain("FOR UPDATE");
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("FOR UPDATE");
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain("SET \"role\" = 'admin'");
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain("SET \"role\" = 'owner'");
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      type: "organization.ownership-transferred.v1",
      correlationId: "membership-request",
      payload: expect.objectContaining({
        organizationId: "organization-1",
        previousOwnerId: "owner-1",
        nextOwnerId: "member-1",
        actorId: "owner-1"
      })
    }));
  });

  it("does not mutate memberships when the target is not an Organization member", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      transactionQuery: (statement) => statement.text.includes("IN ($2, $3)")
        ? [{ user_id: "owner-1", role: "owner" }]
        : statement.text.includes('FROM "organizations"')
          ? [{ id: "organization-1" }]
          : []
    });
    await expect(repository.transferOwnership({
      organizationId: "organization-1",
      currentOwnerId: "owner-1",
      nextOwnerId: "missing-user",
      actorId: "owner-1",
      correlationId: "membership-request",
    })).resolves.toEqual(success(false));
    expect(transactionQuery).toHaveBeenCalledTimes(2);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("rolls back membership changes when the audit append fails", async () => {
    const { repository, enqueue } = setup({
      outboxFails: true,
      transactionQuery: (statement) => statement.text.includes('FROM "organizations"')
        ? [{ id: "organization-1" }]
        : statement.text.includes('FROM "organization_memberships"') && statement.text.includes("FOR SHARE")
          ? [{ role: "owner" }]
          : statement.text.includes("UPDATE \"organization_memberships\"")
            ? [{ user_id: "member-1", role: "admin" }]
            : []
    });
    await expect(repository.changeRole({
      organizationId: "organization-1",
      userId: "member-1",
      actorId: "owner-1",
      correlationId: "membership-request",
      expectedRole: "member",
      nextRole: "admin"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "PERSISTENCE_TRANSACTION_FAILED" }
    });
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
});
