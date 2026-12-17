import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/core/client";
import type { PersistencePort, PersistenceSession, SqlStatement } from "@repo/core/client";
import { createPostgresOrganizationAccessAdapter } from "../src/postgres-access.adapter.js";

function setup(rows: readonly Record<string, unknown>[]) {
  const query = vi.fn(async <T extends Record<string, unknown>>(_statement: SqlStatement) =>
    success(rows as readonly T[])
  );
  const persistence: PersistencePort = {
    query,
    transaction: vi.fn(async <T>(_work: (session: PersistenceSession) => Promise<T>) => success(undefined as T))
  };
  return { adapter: createPostgresOrganizationAccessAdapter(persistence), query };
}

describe("PostgreSQL Organization access adapter", () => {
  it("resolves the actor's role from the requested Organization membership", async () => {
    const { adapter, query } = setup([{ role: "admin" }]);
    await expect(adapter.getAuthorizationContext({
      organizationId: "organization-1",
      actorId: "actor-1"
    })).resolves.toEqual(success({
      organizationId: "organization-1",
      actorId: "actor-1",
      role: "admin"
    }));
    expect(query.mock.calls[0]?.[0]?.text).toContain('FROM "organization_memberships"');
    expect(query.mock.calls[0]?.[0]?.values).toEqual(["organization-1", "actor-1"]);
  });

  it("returns null when the authenticated actor has no membership", async () => {
    const { adapter } = setup([]);
    await expect(adapter.getAuthorizationContext({
      organizationId: "organization-1",
      actorId: "outsider"
    })).resolves.toEqual(success(null));
  });

  it("fails closed when persisted role data is malformed", async () => {
    const { adapter } = setup([{ role: "superuser" }]);
    await expect(adapter.getAuthorizationContext({
      organizationId: "organization-1",
      actorId: "actor-1"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_ACCESS_ROW_INVALID" }
    });
  });

  it.each(["", " ", "\t", " organization-1 "])(
    "rejects malformed Organization identifiers (%j) without querying persistence",
    async organizationId => {
      const { adapter, query } = setup([]);
      await expect(adapter.getAuthorizationContext({
        organizationId,
        actorId: "actor-1"
      })).resolves.toMatchObject({
        ok: false,
        error: { code: "INVALID_ORGANIZATION_ACCESS_SCOPE" }
      });
      expect(query).not.toHaveBeenCalled();
    }
  );

  it.each(["", " ", "\t", " actor-1 "])(
    "rejects malformed actor identifiers (%j) without querying persistence",
    async actorId => {
      const { adapter, query } = setup([]);
      await expect(adapter.getAuthorizationContext({
        organizationId: "organization-1",
        actorId
      })).resolves.toMatchObject({
        ok: false,
        error: { code: "INVALID_ORGANIZATION_ACCESS_SCOPE" }
      });
      expect(query).not.toHaveBeenCalled();
    }
  );
});
