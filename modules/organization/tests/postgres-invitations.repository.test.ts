import { describe, expect, it, vi } from "vitest";
import { failure, success } from "@repo/core/client";
import type {
  DomainEvent,
  PersistencePort,
  PersistenceSession,
  SqlStatement
} from "@repo/core/client";
import {
  createPostgresOrganizationInvitationRepository
} from "../src/postgres-invitations.repository.js";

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
    ? failure({
        code: "OUTBOX_WRITE_FAILED",
        message: "The audit event could not be stored.",
        retryable: false
      })
    : success(undefined));
  const outboxForSession = vi.fn((_session: PersistenceSession) => ({ enqueue }));
  const persistence: PersistencePort = { query, transaction };
  return {
    repository: createPostgresOrganizationInvitationRepository(persistence, outboxForSession),
    query,
    transaction,
    transactionQuery,
    session,
    enqueue,
    outboxForSession
  };
}

const createInput = {
  correlationId: "invitation-request",
  id: "invitation-new",
  organizationId: "organization-1",
  normalizedEmail: "person@example.com",
  role: "member" as const,
  tokenHash: "a".repeat(64),
  invitedBy: "owner-1",
  createdAt: new Date("2026-12-16T10:00:00.000Z"),
  expiresAt: new Date("2026-12-23T10:00:00.000Z")
};

describe("PostgreSQL Organization invitation repository", () => {
  it("replaces a pending invitation, inserts only a token digest and appends both audit events in one transaction", async () => {
    const { repository, transaction, transactionQuery, enqueue, outboxForSession, session } = setup({
      transactionQuery: (statement) => {
        if (statement.text.includes('FROM "organizations"')) return [{ id: "organization-1" }];
        if (statement.text.includes('FROM "organization_memberships"') && statement.text.includes("FOR SHARE")) return [{ role: "owner" }];
        if (statement.text.includes('UPDATE "organization_invitations"')) {
          return [{ id: "invitation-1", role: "member" }];
        }
        if (statement.text.includes('INSERT INTO "organization_invitations"')) {
          return [{ id: "invitation-2" }];
        }
        return [];
      }
    });
    await expect(repository.createOrReplacePending(createInput)).resolves.toEqual(
      success({ id: "invitation-2" })
    );
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transactionQuery).toHaveBeenCalledTimes(5);
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain('FROM "organizations"');
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain("FOR KEY SHARE");
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("FOR SHARE");
    expect(transactionQuery.mock.calls[1]?.[0]?.values).toEqual(["organization-1", "owner-1"]);
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain("pg_advisory_xact_lock");
    expect(transactionQuery.mock.calls[2]?.[0]?.values).toEqual(["organization-1", "person@example.com"]);
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain('RETURNING "id", "role"');
    expect(transactionQuery.mock.calls[4]?.[0]?.text).toContain('INSERT INTO "organization_invitations"');
    expect(transactionQuery.mock.calls[4]?.[0]?.values).toEqual([
      createInput.id,
      "organization-1",
      "person@example.com",
      "member",
      "a".repeat(64),
      "owner-1",
      createInput.expiresAt,
      createInput.createdAt
    ]);
    expect(outboxForSession).toHaveBeenCalledTimes(2);
    expect(outboxForSession).toHaveBeenCalledWith(session);
    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(enqueue.mock.calls[0]?.[0]).toMatchObject({
      type: "organization.invitation-state-changed.v1",
      correlationId: "invitation-request",
      payload: { invitationId: "invitation-1", status: "revoked", reason: "replaced" }
    });
    expect(enqueue.mock.calls[1]?.[0]).toMatchObject({
      type: "organization.invitation-state-changed.v1",
      correlationId: "invitation-request",
      payload: { invitationId: "invitation-2", status: "pending", reason: "issued" }
    });
  });

  it("locks a pending invitation, creates membership and appends membership and acceptance events atomically", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      transactionQuery: (statement) => {
        if (statement.text.includes('FROM "organization_invitations"') && !statement.text.includes("FOR UPDATE")) {
          return [{ organization_id: "organization-1" }];
        }
        if (statement.text.includes('FROM "organizations"')) return [{ id: "organization-1" }];
        if (statement.text.includes('FROM "organization_invitations"') && statement.text.includes("FOR UPDATE")) return [{
          id: "invitation-1",
          organization_id: "organization-1",
          normalized_email: "person@example.com",
          role: "member",
          status: "pending",
          is_unexpired: true
        }];
        if (statement.text.includes('INSERT INTO "organization_memberships"')) {
          return [{ user_id: "invitee-1" }];
        }
        if (statement.text.includes('UPDATE "organization_invitations"')) {
          return [{ id: "invitation-1" }];
        }
        return [];
      }
    });
    await expect(repository.acceptPending({
      correlationId: "invitation-request",
      tokenHash: "b".repeat(64),
      normalizedEmail: "person@example.com",
      userId: "invitee-1"
    })).resolves.toEqual(success({
      kind: "accepted",
      organizationId: "organization-1",
      role: "member"
    }));
    expect(transactionQuery).toHaveBeenCalledTimes(5);
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain('FROM "organization_invitations"');
    expect(transactionQuery.mock.calls[0]?.[0]?.text).not.toContain("FOR UPDATE");
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain('FROM "organizations"');
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("FOR KEY SHARE");
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain("FOR UPDATE");
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain("clock_timestamp()");
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain('ON CONFLICT ("organization_id", "user_id") DO NOTHING');
    expect(transactionQuery.mock.calls[4]?.[0]?.text).toContain('SET "status" = \'accepted\'');
    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(enqueue.mock.calls[0]?.[0]).toMatchObject({
      type: "organization.membership-created.v1",
      correlationId: "invitation-request",
      payload: { userId: "invitee-1", invitationId: "invitation-1" }
    });
    expect(enqueue.mock.calls[1]?.[0]).toMatchObject({
      type: "organization.invitation-state-changed.v1",
      correlationId: "invitation-request",
      payload: { status: "accepted", actorId: "invitee-1" }
    });
  });

  it("does not create membership or audit events when the invitation email does not match", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      transactionQuery: (statement) => {
        if (statement.text.includes('FROM "organization_invitations"') && !statement.text.includes("FOR UPDATE")) {
          return [{ organization_id: "organization-1" }];
        }
        if (statement.text.includes('FROM "organizations"')) return [{ id: "organization-1" }];
        if (statement.text.includes('FROM "organization_invitations"') && statement.text.includes("FOR UPDATE")) return [{
          id: "invitation-1",
          organization_id: "organization-1",
          normalized_email: "other@example.com",
          role: "member",
          status: "pending",
          is_unexpired: true
        }];
        return [];
      }
    });
    await expect(repository.acceptPending({
      correlationId: "invitation-request",
      tokenHash: "b".repeat(64),
      normalizedEmail: "person@example.com",
      userId: "invitee-1"
    })).resolves.toEqual(success({ kind: "invalid" }));
    expect(transactionQuery).toHaveBeenCalledTimes(3);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("marks expired invitations expired and records the transition", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      transactionQuery: (statement) => {
        if (statement.text.includes('FROM "organization_invitations"') && !statement.text.includes("FOR UPDATE")) {
          return [{ organization_id: "organization-1" }];
        }
        if (statement.text.includes('FROM "organizations"')) return [{ id: "organization-1" }];
        if (statement.text.includes('FROM "organization_invitations"') && statement.text.includes("FOR UPDATE")) return [{
          id: "invitation-1",
          organization_id: "organization-1",
          normalized_email: "person@example.com",
          role: "member",
          status: "pending",
          is_unexpired: false
        }];
        return [];
      }
    });
    await expect(repository.acceptPending({
      correlationId: "invitation-request",
      tokenHash: "b".repeat(64),
      normalizedEmail: "person@example.com",
      userId: "invitee-1"
    })).resolves.toEqual(success({ kind: "expired" }));
    expect(transactionQuery).toHaveBeenCalledTimes(4);
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain('SET "status" = \'expired\'');
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      type: "organization.invitation-state-changed.v1",
      correlationId: "invitation-request",
      payload: expect.objectContaining({ status: "expired", actorId: null, subjectUserId: null, reason: "expired" })
    }));
  });

  it("does not overwrite an existing Organization membership and audits the redundant invitation revocation", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      transactionQuery: (statement) => {
        if (statement.text.includes('FROM "organization_invitations"') && !statement.text.includes("FOR UPDATE")) {
          return [{ organization_id: "organization-1" }];
        }
        if (statement.text.includes('FROM "organizations"')) return [{ id: "organization-1" }];
        if (statement.text.includes('FROM "organization_invitations"') && statement.text.includes("FOR UPDATE")) return [{
          id: "invitation-1",
          organization_id: "organization-1",
          normalized_email: "person@example.com",
          role: "member",
          status: "pending",
          is_unexpired: true
        }];
        return [];
      }
    });
    await expect(repository.acceptPending({
      correlationId: "invitation-request",
      tokenHash: "b".repeat(64),
      normalizedEmail: "person@example.com",
      userId: "invitee-1"
    })).resolves.toEqual(success({ kind: "already-member" }));
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain("ON CONFLICT");
    expect(transactionQuery.mock.calls[4]?.[0]?.text).toContain('SET "status" = \'revoked\'');
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      type: "organization.invitation-state-changed.v1",
      correlationId: "invitation-request",
      payload: expect.objectContaining({ status: "revoked", reason: "already-member", actorId: "invitee-1" })
    }));
  });

  it("revokes only a pending invitation in the requested Organization and appends its audit event", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      transactionQuery: (statement) => statement.text.includes('FROM "organizations"')
        ? [{ id: "organization-1" }]
        : statement.text.includes('FROM "organization_memberships"') && statement.text.includes("FOR SHARE")
          ? [{ role: "owner" }]
          : statement.text.includes('UPDATE "organization_invitations"')
            ? [{ id: "invitation-1", role: "member" }]
            : []
    });
    await expect(repository.revokePending({
      correlationId: "invitation-request",
      organizationId: "organization-1",
      invitationId: "invitation-1",
      revokedBy: "owner-1",
      allowedRoles: ["member"]
    })).resolves.toEqual(success(true));
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain("FOR KEY SHARE");
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("FOR SHARE");
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain('"organization_id" = $2');
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain('"status" = \'pending\'');
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain('"role" = ANY($3::text[])');
    expect(transactionQuery.mock.calls[2]?.[0]?.values).toEqual(["invitation-1", "organization-1", ["member"]]);
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      type: "organization.invitation-state-changed.v1",
      correlationId: "invitation-request",
      payload: expect.objectContaining({ status: "revoked", actorId: "owner-1", reason: "revoked" })
    }));
  });

  it("rejects invitation issuance when the persisted actor role cannot grant the requested role", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      transactionQuery: (statement) => statement.text.includes('FROM "organizations"')
        ? [{ id: "organization-1" }]
        : statement.text.includes('FROM "organization_memberships"') && statement.text.includes("FOR SHARE")
          ? [{ role: "admin" }]
          : []
    });
    await expect(repository.createOrReplacePending({ ...createInput, role: "admin" })).resolves.toMatchObject({
      ok: false, error: { code: "ORGANIZATION_INVITATION_FORBIDDEN" }
    });
    expect(transactionQuery).toHaveBeenCalledTimes(2);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("limits an Admin to revoking Member invitations and rejects non-admin actors", async () => {
    const { repository, transactionQuery, enqueue } = setup({
      transactionQuery: (statement) => statement.text.includes('FROM "organizations"')
        ? [{ id: "organization-1" }]
        : statement.text.includes('FROM "organization_memberships"') && statement.text.includes("FOR SHARE")
          ? [{ role: "admin" }]
          : statement.text.includes('UPDATE "organization_invitations"')
            ? [{ id: "invitation-1", role: "member" }]
            : []
    });
    await expect(repository.revokePending({
      correlationId: "invitation-request", organizationId: "organization-1", invitationId: "invitation-1", revokedBy: "admin-1",
      allowedRoles: ["admin", "member"]
    })).resolves.toEqual(success(true));
    expect(transactionQuery.mock.calls[2]?.[0]?.values).toEqual(["invitation-1", "organization-1", ["member"]]);
    expect(enqueue).toHaveBeenCalledTimes(1);

    const denied = setup({
      transactionQuery: (statement) => statement.text.includes('FROM "organizations"')
        ? [{ id: "organization-1" }]
        : statement.text.includes('FROM "organization_memberships"') && statement.text.includes("FOR SHARE")
          ? [{ role: "member" }]
          : []
    });
    await expect(denied.repository.revokePending({
      correlationId: "invitation-request",
      organizationId: "organization-1", invitationId: "invitation-1", revokedBy: "member-1",
      allowedRoles: ["member"]
    })).resolves.toMatchObject({ ok: false, error: { code: "ORGANIZATION_INVITATION_REVOKE_FORBIDDEN" } });
    expect(denied.transactionQuery).toHaveBeenCalledTimes(2);
    expect(denied.enqueue).not.toHaveBeenCalled();
  });

  it("expires due invitations in a bounded, skip-locked batch and audits each transition in the same transaction", async () => {
    const { repository, transaction, transactionQuery, enqueue } = setup({
      transactionQuery: (statement) => statement.text.includes('SELECT DISTINCT "organization_id"')
        ? [{ organization_id: "organization-2" }, { organization_id: "organization-1" }]
        : statement.text.includes('FROM "organizations"') && statement.text.includes("FOR KEY SHARE")
          ? [{ id: "organization-1" }, { id: "organization-2" }]
          : statement.text.includes('UPDATE "organization_invitations" AS "invitation"')
            ? [
                { id: "expired-1", organization_id: "organization-1", role: "member" },
                { id: "expired-2", organization_id: "organization-2", role: "admin" }
              ]
            : []
    });
    await expect(repository.expirePending({ limit: 100 })).resolves.toEqual(success(2));
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transactionQuery).toHaveBeenCalledTimes(3);
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain('SELECT DISTINCT "organization_id"');
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain('ORDER BY "expires_at" ASC, "id" ASC');
    expect(transactionQuery.mock.calls[0]?.[0]?.values).toEqual([100]);
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain('FROM "organizations"');
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("FOR KEY SHARE");
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain('ORDER BY "id" ASC');
    expect(transactionQuery.mock.calls[1]?.[0]?.values).toEqual([["organization-2", "organization-1"]]);
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain("FOR UPDATE SKIP LOCKED");
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain('"expires_at" <= clock_timestamp()');
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain('ORDER BY "expires_at" ASC, "id" ASC');
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain('"organization_id" = ANY($2::uuid[])');
    expect(transactionQuery.mock.calls[2]?.[0]?.values).toEqual([100, ["organization-1", "organization-2"]]);
    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(enqueue).toHaveBeenNthCalledWith(1, expect.objectContaining({
      type: "organization.invitation-state-changed.v1",
      payload: {
        organizationId: "organization-1",
        invitationId: "expired-1",
        previousStatus: "pending",
        status: "expired",
        role: "member",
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
      error: { code: "INVALID_ORGANIZATION_INVITATION_EXPIRY_BATCH" }
    });
    await expect(repository.expirePending({ limit: 501 })).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_ORGANIZATION_INVITATION_EXPIRY_BATCH" }
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rolls back an expiry batch when an audit event cannot be appended", async () => {
    const { repository, enqueue } = setup({
      outboxFails: true,
      transactionQuery: () => [{ id: "expired-1", organization_id: "organization-1", role: "member" }]
    });
    await expect(repository.expirePending({ limit: 10 })).resolves.toMatchObject({
      ok: false,
      error: { code: "PERSISTENCE_TRANSACTION_FAILED" }
    });
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it("fails the domain transaction when the durable audit append fails", async () => {
    const { repository, enqueue } = setup({
      outboxFails: true,
      transactionQuery: (statement) => statement.text.includes('FROM "organizations"')
        ? [{ id: "organization-1" }]
        : statement.text.includes('FROM "organization_memberships"') && statement.text.includes("FOR SHARE")
          ? [{ role: "owner" }]
          : statement.text.includes('INSERT INTO "organization_invitations"')
            ? [{ id: "invitation-2" }]
            : []
    });
    await expect(repository.createOrReplacePending(createInput)).resolves.toMatchObject({
      ok: false,
      error: { code: "PERSISTENCE_TRANSACTION_FAILED" }
    });
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
});
