import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/core/client";
import type {
  PersistencePort,
  PersistenceSession,
  SqlStatement
} from "@repo/core/client";
import { createPostgresOrganizationMembershipRepository } from "../src/postgres-memberships.repository.js";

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
    repository: createPostgresOrganizationMembershipRepository(persistence),
    query,
    transaction,
    transactionQuery
  };
}

describe("PostgreSQL Organization membership repository", () => {
  it("changes a role only when the expected current role still matches", async () => {
    const { repository, query } = setup({ query: () => [{ user_id: "member-1", role: "admin" }] });
    await expect(repository.changeRole({
      organizationId: "organization-1",
      userId: "member-1",
      expectedRole: "member",
      nextRole: "admin"
    })).resolves.toEqual(success(true));
    expect(query.mock.calls[0]?.[0]?.text).toContain('"role" = $3');
    expect(query.mock.calls[0]?.[0]?.text).toContain('"role" <> \'owner\'');
    expect(query.mock.calls[0]?.[0]?.values).toEqual([
      "organization-1",
      "member-1",
      "member",
      "admin"
    ]);
  });

  it("never removes the Owner, even if the adapter is called directly", async () => {
    const { repository, query } = setup();
    await expect(repository.remove({
      organizationId: "organization-1",
      userId: "owner-1",
      expectedRole: "owner"
    })).resolves.toEqual(success(false));
    expect(query).not.toHaveBeenCalled();
  });

  it("removes a membership only if its persisted role matches the expected role", async () => {
    const { repository, query } = setup({ query: () => [{ user_id: "member-1", role: "member" }] });
    await expect(repository.remove({
      organizationId: "organization-1",
      userId: "member-1",
      expectedRole: "member"
    })).resolves.toEqual(success(true));
    expect(query.mock.calls[0]?.[0]?.text).toContain('DELETE FROM "organization_memberships"');
    expect(query.mock.calls[0]?.[0]?.text).toContain('"role" = $3');
  });

  it("serializes ownership transfer and demotes before promoting the next Owner", async () => {
    const { repository, transaction, transactionQuery } = setup({
      transactionQuery: (statement) => {
        if (statement.text.includes("SELECT") && statement.text.includes("IN ($2, $3)")) {
          return [
            { user_id: "owner-1", role: "owner" },
            { user_id: "member-1", role: "member" }
          ];
        }
        if (statement.text.includes("SET \"role\" = 'admin'")) return [{ user_id: "owner-1" }];
        if (statement.text.includes("SET \"role\" = 'owner'")) return [{ user_id: "member-1" }];
        return [];
      }
    });
    await expect(repository.transferOwnership({
      organizationId: "organization-1",
      currentOwnerId: "owner-1",
      nextOwnerId: "member-1"
    })).resolves.toEqual(success(true));
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain('FROM "organizations"');
    expect(transactionQuery.mock.calls[0]?.[0]?.text).toContain("FOR UPDATE");
    expect(transactionQuery.mock.calls[1]?.[0]?.text).toContain("FOR UPDATE");
    expect(transactionQuery.mock.calls[2]?.[0]?.text).toContain("SET \"role\" = 'admin'");
    expect(transactionQuery.mock.calls[3]?.[0]?.text).toContain("SET \"role\" = 'owner'");
  });

  it("does not mutate memberships when the target is not an Organization member", async () => {
    const { repository, transactionQuery } = setup({
      transactionQuery: (statement) => statement.text.includes("IN ($2, $3)")
        ? [{ user_id: "owner-1", role: "owner" }]
        : []
    });
    await expect(repository.transferOwnership({
      organizationId: "organization-1",
      currentOwnerId: "owner-1",
      nextOwnerId: "missing-user"
    })).resolves.toEqual(success(false));
    expect(transactionQuery).toHaveBeenCalledTimes(2);
  });
});
