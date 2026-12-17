import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/core/client";
import type {
  PersistencePort,
  PersistenceSession,
  SqlStatement
} from "@repo/core/client";
import {
  createPostgresOrganizationInvitationRepository
} from "../src/postgres-invitations.repository.js";

function setup(options: {
  readonly query?: (statement: SqlStatement) => readonly Record<string, unknown>[];
  readonly transactionQuery?: (statement: SqlStatement) => readonly Record<string, unknown>[];
} = {}) {
  const query = vi.fn(async <T extends Record<string, unknown>>(statement: SqlStatement) =>
    success((options.query?.(statement) ?? []) as readonly T[])
  );
  const transactionQuery = vi.fn(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
    if (statement.text.includes('WITH "event_clock"')) {
      return [{ accepted: true, history_recorded: true }] as readonly T[];
    }
    return (options.transactionQuery?.(statement) ?? []) as readonly T[];
  });
  const session: PersistenceSession = { query: transactionQuery };
  const transaction = vi.fn(async <T>(work: (session: PersistenceSession) => Promise<T>) =>
    success(await work(session))
  );
  const persistence: PersistencePort = { query, transaction };
  return {
    repository: createPostgresOrganizationInvitationRepository(persistence),
    query,
    transaction,
    transactionQuery
  };
}

const createInput = {
  organizationId: "organization-1",
  normalizedEmail: "person@example.com",
  role: "member" as const,
  tokenHash: "a".repeat(64),
  invitedBy: "owner-1",
  createdAt: new Date("2026-12-16T10:00:00.000Z"),
  expiresAt: new Date("2026-12-23T10:00:00.000Z")
};

describe("PostgreSQL Organization invitation repository", () => {
  it("revokes a previous pending invitation and inserts only a token digest in one transaction", async () => {
    const { repository, transaction, transactionQuery } = setup({
      transactionQuery: (statement) => statement.text.includes('INSERT INTO "organization_invitations"')
        ? [{ id: "invitation-2" }]
        : []
    });
    await expect(repository.createOrReplacePending(createInput)).resolves.toEqual(
      success({ id: "invitation-2" })
    );
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transactionQuery).toHaveBeenCalledTimes(4);
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain("pg_advisory_xact_lock");
    expect(transactionQuery.mock.calls[0]?.[0]?.values).toEqual([
      "organization-1",
      "person@example.com"
    ]);
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("SET \"status\" = 'revoked'");
    expect(transactionQuery.mock.calls[1]?.[0]?.values).toEqual([
      "organization-1",
      "person@example.com"
    ]);
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain("INSERT INTO \"organization_invitations\"");
    expect(transactionQuery.mock.calls[2]?.[0]?.values).toEqual([
      "organization-1",
      "person@example.com",
      "member",
      "a".repeat(64),
      "owner-1",
      createInput.expiresAt,
      createInput.createdAt
    ]);
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain('WITH "event_clock"');
  });

  it("locks a pending invitation, verifies expiry and email, then creates membership and accepts atomically", async () => {
    const { repository, transactionQuery } = setup({
      transactionQuery: (statement) => {
        if (statement.text.includes("SELECT")) return [{
          id: "invitation-1",
          organization_id: "organization-1",
          normalized_email: "person@example.com",
          role: "member",
          status: "pending",
          is_unexpired: true
        }];
        if (statement.text.includes("INSERT INTO \"organization_memberships\"")) {
          return [{ user_id: "invitee-1" }];
        }
        if (statement.text.includes("UPDATE \"organization_invitations\"")) {
          return [{ id: "invitation-1" }];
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
      organizationId: "organization-1",
      role: "member"
    }));
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain("FOR UPDATE");
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain("clock_timestamp()");
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("ON CONFLICT (\"organization_id\", \"user_id\") DO NOTHING");
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain("SET \"status\" = 'accepted'");
  });

  it("does not create membership when the invitation email does not match", async () => {
    const { repository, transactionQuery } = setup({
      transactionQuery: () => [{
        id: "invitation-1",
        organization_id: "organization-1",
        normalized_email: "other@example.com",
        role: "member",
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

  it("marks expired invitations expired without creating membership", async () => {
    const { repository, transactionQuery } = setup({
      transactionQuery: (statement) => statement.text.includes("SELECT")
        ? [{
            id: "invitation-1",
            organization_id: "organization-1",
            normalized_email: "person@example.com",
            role: "member",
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
    expect(transactionQuery).toHaveBeenCalledTimes(3);
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("SET \"status\" = 'expired'");
  });

  it("does not overwrite an existing Organization membership", async () => {
    const { repository, transactionQuery } = setup({
      transactionQuery: (statement) => {
        if (statement.text.includes("SELECT")) return [{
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
      tokenHash: "b".repeat(64),
      normalizedEmail: "person@example.com",
      userId: "invitee-1"
    })).resolves.toEqual(success({ kind: "already-member" }));
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("ON CONFLICT");
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain("SET \"status\" = 'revoked'");
  });

  it("revokes only a pending invitation in the requested Organization and appends its audit event", async () => {
    const { repository, transactionQuery } = setup({
      transactionQuery: (statement) => statement.text.includes('UPDATE "organization_invitations"')
        ? [{ id: "invitation-1", role: "member" }]
        : []
    });
    await expect(repository.revokePending({
      organizationId: "organization-1",
      invitationId: "invitation-1",
      revokedBy: "owner-1",
      allowedRoles: ["member"]
    })).resolves.toEqual(success(true));
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain('"organization_id" = $2');
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain("\"status\" = 'pending'");
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain('"role" = ANY($3::text[])');
    expect(transactionQuery.mock.calls[0]?.[0]?.values).toEqual(["invitation-1", "organization-1", ["member"]]);
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain('WITH "event_clock"');
  });
});
