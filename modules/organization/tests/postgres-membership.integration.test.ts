import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabaseClient } from "@neuron/db/server";
import { createPostgresEventOutboxTransactionAdapter, createPostgresPersistenceAdapter } from "@repo/core/server";
import type { PersistencePort } from "@repo/core/client";
import { createPostgresOrganizationMembershipRepository } from "../src/postgres-memberships.repository.js";

const databaseUrl = process.env.DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("PostgreSQL Organization membership lifecycle", () => {
  const client = databaseUrl ? createDatabaseClient(databaseUrl) : undefined;
  const persistence: PersistencePort | undefined = client
    ? createPostgresPersistenceAdapter(client)
    : undefined;
  const prefix = randomUUID();
  const ownerA = randomUUID();
  const memberA = randomUUID();
  const ownerB = randomUUID();
  const memberB = randomUUID();
  const memberC = randomUUID();
  const memberD = randomUUID();
  const organizationA = randomUUID();
  const organizationB = randomUUID();
  const organizationC = randomUUID();
  const workspaceB = randomUUID();

  async function query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values: readonly unknown[] = []
  ): Promise<readonly T[]> {
    const result = await persistence!.query<T>({ text, values });
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  }

  beforeAll(async () => {
    await query('INSERT INTO "auth"."users" ("id") VALUES ($1), ($2), ($3), ($4), ($5), ($6)', [
      ownerA, memberA, ownerB, memberB, memberC, memberD
    ]);
    const setup = await persistence!.transaction(async session => {
      await session.query({
        text: 'INSERT INTO "organizations" ("id", "name", "created_by") VALUES ($1, $2, $3), ($4, $5, $6), ($7, $8, $3)',
        values: [organizationA, prefix + "-organization-a", ownerA, organizationB, prefix + "-organization-b", ownerB, organizationC, prefix + "-organization-c"]
      });
      await session.query({
        text: 'INSERT INTO "organization_memberships" ("organization_id", "user_id", "role") VALUES ($1, $2, $3), ($1, $4, $5), ($6, $7, $8), ($6, $9, $10), ($6, $11, $12), ($13, $14, $15)',
        values: [organizationA, ownerA, "owner", memberA, "member", organizationB, ownerB, "owner", memberB, "member", memberC, "member", organizationC, ownerA, "owner"]
      });
      await session.query({
        text: 'INSERT INTO "organization_memberships" ("organization_id", "user_id", "role") VALUES ($1, $2, $3)',
        values: [organizationB, memberD, "member"]
      });
      await session.query({
        text: 'INSERT INTO "workspaces" ("id", "organization_id", "name", "user_id") VALUES ($1, $2, $3, $4)',
        values: [workspaceB, organizationB, prefix + "-workspace-b", ownerB]
      });
      await session.query({
        text: 'INSERT INTO "workspace_memberships" ("workspace_id", "organization_id", "user_id", "role") VALUES ($1, $2, $3, \'admin\')',
        values: [workspaceB, organizationB, memberD]
      });
      return true;
    });
    if (!setup.ok) throw new Error(setup.error.message);
  });

  afterAll(async () => {
    try {
      if (persistence) {
        await persistence.query({
          text: 'DELETE FROM "event_outbox" WHERE "id" IN (SELECT "event_id" FROM "event_log" WHERE "payload"->>$2 = ANY($1::text[]))',
          values: [[organizationA, organizationB], "organizationId"]
        });
        await persistence.query({
          text: 'DELETE FROM "event_log" WHERE "payload"->>$2 = ANY($1::text[])',
          values: [[organizationA, organizationB], "organizationId"]
        });
        await persistence.query({
          text: 'DELETE FROM "organizations" WHERE "id" = ANY($1::uuid[])',
          values: [[organizationA, organizationB, organizationC]]
        });
        await persistence.query({
          text: 'DELETE FROM "auth"."users" WHERE "id" = ANY($1::uuid[])',
          values: [[ownerA, memberA, ownerB, memberB, memberC, memberD]]
        });
      }
    } finally {
      if (client) await client.end({ timeout: 5 });
    }
  });

  it("transfers ownership atomically while preserving the single-Owner database invariant", async () => {
    const memberships = createPostgresOrganizationMembershipRepository(persistence!, createPostgresEventOutboxTransactionAdapter);
    await expect(memberships.transferOwnership({
      organizationId: organizationA,
      currentOwnerId: ownerA,
      nextOwnerId: memberA,
      actorId: ownerA,
      correlationId: "membership-integration"
    })).resolves.toMatchObject({ ok: true, value: true });

    const transferEvents = await query<{ event_type: string; correlation_id: string; payload: Record<string, unknown> }>(
      'SELECT "event_type", "payload", "correlation_id" FROM "event_log" WHERE "payload" @> $1::jsonb',
      [{ organizationId: organizationA, previousOwnerId: ownerA, nextOwnerId: memberA }]
    );
    expect(transferEvents).toHaveLength(1);
    expect(transferEvents[0]).toMatchObject({
      event_type: "organization.ownership-transferred.v1",
      correlation_id: "membership-integration",
      payload: { actorId: ownerA, previousOwnerId: ownerA, nextOwnerId: memberA }
    });

    const rows = await query<{ user_id: string; role: string }>(
      'SELECT "user_id", "role" FROM "organization_memberships" WHERE "organization_id" = $1 ORDER BY "user_id"',
      [organizationA]
    );
    expect(rows).toEqual(
      expect.arrayContaining([
        { user_id: ownerA, role: "admin" },
        { user_id: memberA, role: "owner" }
      ])
    );

    const owners = await query<{ count: number }>(
      'SELECT count(*)::int AS "count" FROM "organization_memberships" WHERE "organization_id" = $1 AND "role" = \'owner\'',
      [organizationA]
    );
    expect(owners).toEqual([{ count: 1 }]);
  });

  it("does not transfer ownership to a member from another Organization", async () => {
    const memberships = createPostgresOrganizationMembershipRepository(persistence!, createPostgresEventOutboxTransactionAdapter);
    await expect(memberships.transferOwnership({
      organizationId: organizationA,
      currentOwnerId: memberA,
      nextOwnerId: memberB,
      actorId: memberA,
      correlationId: "membership-integration"
    })).resolves.toMatchObject({ ok: true, value: false });

    const rows = await query<{ user_id: string; role: string }>(
      'SELECT "user_id", "role" FROM "organization_memberships" WHERE "organization_id" = $1 ORDER BY "user_id"',
      [organizationA]
    );
    expect(rows).toEqual(
      expect.arrayContaining([
        { user_id: ownerA, role: "admin" },
        { user_id: memberA, role: "owner" }
      ])
    );
  });

  it("records Organization role changes and removals in immutable audit history", async () => {
    const invitationId = randomUUID();
    await query(
      'INSERT INTO "organization_invitations" ("id", "organization_id", "normalized_email", "role", "token_hash", "invited_by", "expires_at") VALUES ($1, $2, $3, \'member\', $4, $5, $6)',
      [invitationId, organizationA, prefix + "-historical-inviter@example.com", randomUUID().replaceAll("-", "").padEnd(64, "0"), ownerA, new Date(Date.now() + 60_000)]
    );
    const memberships = createPostgresOrganizationMembershipRepository(persistence!, createPostgresEventOutboxTransactionAdapter);
    await expect(memberships.changeRole({
      organizationId: organizationA,
      userId: ownerA,
      actorId: memberA,
     correlationId: "membership-integration",
      correlationId: "membership-integration",
      expectedRole: "admin",
      nextRole: "member"
    })).resolves.toMatchObject({ ok: true, value: true });
    await expect(memberships.remove({
      organizationId: organizationA,
      userId: ownerA,
      actorId: memberA,
     correlationId: "membership-integration",
      correlationId: "membership-integration",
      expectedRole: "member"
    })).resolves.toMatchObject({ ok: true, value: true });
    const retainedInvitation = await query<{ invited_by: string; status: string }>(
      'SELECT "invited_by", "status" FROM "organization_invitations" WHERE "id" = $1',
      [invitationId]
    );
    expect(retainedInvitation).toEqual([{ invited_by: ownerA, status: "pending" }]);

    const events = await query<{ event_type: string; correlation_id: string; payload: Record<string, unknown> }>(
      'SELECT "event_type", "payload", "correlation_id" FROM "event_log" WHERE "payload" @> $1::jsonb ORDER BY "recorded_sequence"',
      [{ organizationId: organizationA, userId: ownerA }]
    );
    expect(events.map(event => event.event_type)).toEqual([
      "organization.membership-role-changed.v1",
      "organization.membership-removed.v1"
    ]);
    expect(events[0]).toMatchObject({ correlation_id: "membership-integration" });
    expect(events[1]).toMatchObject({ correlation_id: "membership-integration" });
    expect(events[0]?.payload).toMatchObject({
      previousRole: "admin",
      role: "member",
      actorId: memberA
    });
    expect(events[1]?.payload).toMatchObject({
      previousRole: "member",
      actorId: memberA
    });
  });

  it("preserves the final Workspace Admin across Organization membership cascades", async () => {
    const memberships = createPostgresOrganizationMembershipRepository(persistence!, createPostgresEventOutboxTransactionAdapter);
    await expect(memberships.remove({
      organizationId: organizationB,
      userId: memberD,
      actorId: ownerB,
     correlationId: "membership-integration",
      correlationId: "membership-integration",
      expectedRole: "member"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "ORGANIZATION_MEMBER_IS_LAST_WORKSPACE_ADMIN" }
    });

    const retained = await query<{ organization_role: string; workspace_role: string }>(
      'SELECT om."role" AS "organization_role", wm."role" AS "workspace_role" FROM "organization_memberships" om INNER JOIN "workspace_memberships" wm ON wm."organization_id" = om."organization_id" AND wm."user_id" = om."user_id" WHERE om."organization_id" = $1 AND om."user_id" = $2 AND wm."workspace_id" = $3',
      [organizationB, memberD, workspaceB]
    );
    expect(retained).toEqual([{ organization_role: "member", workspace_role: "admin" }]);

    await query(
      'INSERT INTO "workspace_memberships" ("workspace_id", "organization_id", "user_id", "role") VALUES ($1, $2, $3, \'admin\')',
      [workspaceB, organizationB, memberC]
    );
    await expect(memberships.remove({
      organizationId: organizationB,
      userId: memberD,
      actorId: ownerB,
     correlationId: "membership-integration",
      correlationId: "membership-integration",
      expectedRole: "member"
    })).resolves.toEqual({ ok: true, value: true });

    const remainingAdmins = await query<{ user_id: string }>(
      'SELECT "user_id" FROM "workspace_memberships" WHERE "workspace_id" = $1 AND "role" = \'admin\' ORDER BY "user_id"',
      [workspaceB]
    );
    expect(remainingAdmins).toEqual([{ user_id: memberC }]);
    const removalEvents = await query<{ count: number }>(
      'SELECT count(*)::int AS "count" FROM "event_log" WHERE "event_type" = \'organization.membership-removed.v1\' AND "payload" @> $1::jsonb',
      [{ organizationId: organizationB, userId: memberD }]
    );
    expect(removalEvents).toEqual([{ count: 1 }]);

  });

  it("rechecks the actor's persisted role before membership mutations", async () => {
    const memberships = createPostgresOrganizationMembershipRepository(persistence!, createPostgresEventOutboxTransactionAdapter);
    await expect(memberships.remove({
      organizationId: organizationB, userId: ownerB, actorId: memberB, expectedRole: "member"
    })).resolves.toMatchObject({ ok: true, value: false });
    await expect(memberships.changeRole({
      organizationId: organizationB, userId: memberB, actorId: memberB,
      correlationId: "membership-integration",
      expectedRole: "member", nextRole: "admin"
    })).resolves.toMatchObject({ ok: true, value: false });
    const rows = await query<{ user_id: string; role: string }>(
      'SELECT "user_id", "role" FROM "organization_memberships" WHERE "organization_id" = $1 ORDER BY "user_id"',
      [organizationB]
    );
    expect(rows).toEqual(expect.arrayContaining([
      { user_id: ownerB, role: "owner" }, { user_id: memberB, role: "member" }
    ]));
  });

  it("does not change or remove memberships through a different Organization scope", async () => {
    const memberships = createPostgresOrganizationMembershipRepository(persistence!, createPostgresEventOutboxTransactionAdapter);
    await expect(memberships.changeRole({
      organizationId: organizationA,
      userId: memberB,
      actorId: ownerA,
     correlationId: "membership-integration",
      correlationId: "membership-integration",
      expectedRole: "member",
      nextRole: "admin"
    })).resolves.toMatchObject({ ok: true, value: false });
    await expect(memberships.remove({
      organizationId: organizationA,
      userId: memberB,
      actorId: ownerA,
     correlationId: "membership-integration",
      correlationId: "membership-integration",
      expectedRole: "member"
    })).resolves.toMatchObject({ ok: true, value: false });

    const rows = await query<{ role: string }>(
      'SELECT "role" FROM "organization_memberships" WHERE "organization_id" = $1 AND "user_id" = $2',
      [organizationB, memberB]
    );
    expect(rows).toEqual([{ role: "member" }]);
  });
  it("rejects direct Organization creation without an Owner at transaction commit", async () => {
    const unownedOrganizationId = randomUUID();
    const creation = await persistence!.transaction(async session => {
      await session.query({
        text: 'INSERT INTO "organizations" ("id", "name", "created_by") VALUES ($1, $2, $3)',
        values: [unownedOrganizationId, prefix + "-unowned-organization", ownerA]
      });
      return true;
    });
    expect(creation.ok).toBe(false);
    const persisted = await query<{ id: string }>(
      'SELECT "id" FROM "organizations" WHERE "id" = $1',
      [unownedOrganizationId]
    );
    expect(persisted).toHaveLength(0);
  });

  it("enforces the one-Owner invariant at transaction commit, including direct membership writes", async () => {
    const demotion = await persistence!.transaction(async session => {
      await session.query({
        text: `UPDATE "organization_memberships" SET "role" = 'admin'
          WHERE "organization_id" = $1 AND "user_id" = $2 AND "role" = 'owner'`,
        values: [organizationB, ownerB]
      });
      return true;
    });
    expect(demotion.ok).toBe(false);

    const deletion = await persistence!.transaction(async session => {
      await session.query({
        text: `DELETE FROM "organization_memberships"
          WHERE "organization_id" = $1 AND "user_id" = $2 AND "role" = 'owner'`,
        values: [organizationB, ownerB]
      });
      return true;
    });
    expect(deletion.ok).toBe(false);

    const owners = await query<{ user_id: string; role: string }>(
      'SELECT "user_id", "role" FROM "organization_memberships" WHERE "organization_id" = $1 AND "role" = \'owner\'',
      [organizationB]
    );
    expect(owners).toEqual([{ user_id: ownerB, role: "owner" }]);
    const movedOwner = await persistence!.transaction(async session => {
      await session.query({
        text: 'UPDATE "organization_memberships" SET "organization_id" = $2 WHERE "organization_id" = $1 AND "user_id" = $3 AND "role" = \'owner\'',
        values: [organizationB, organizationC, ownerB]
      });
      return true;
    });
    expect(movedOwner.ok).toBe(false);
  });

  it("rejects mismatched ownership actors and serializes concurrent ownership transfers", async () => {
    const memberships = createPostgresOrganizationMembershipRepository(persistence!, createPostgresEventOutboxTransactionAdapter);

    await expect(memberships.transferOwnership({
      organizationId: organizationB,
      currentOwnerId: ownerB,
      nextOwnerId: memberB,
      actorId: memberB,
      correlationId: "membership-integration"
    })).resolves.toMatchObject({ ok: true, value: false });

    const results = await Promise.all([
      memberships.transferOwnership({
        organizationId: organizationB,
        currentOwnerId: ownerB,
        nextOwnerId: memberB,
        actorId: ownerB,
      correlationId: "membership-integration"
      }),
      memberships.transferOwnership({
        organizationId: organizationB,
        currentOwnerId: ownerB,
        nextOwnerId: memberC,
        actorId: ownerB,
      correlationId: "membership-integration"
      })
    ]);
    expect(results.filter(result => result.ok && result.value)).toHaveLength(1);

    const owners = await query<{ user_id: string; role: string }>(
      'SELECT "user_id", "role" FROM "organization_memberships" WHERE "organization_id" = $1 AND "role" = \'owner\'',
      [organizationB]
    );
    expect(owners).toHaveLength(1);
    expect([memberB, memberC]).toContain(owners[0]?.user_id);

    const transferEvents = await query<{ event_type: string; correlation_id: string; payload: Record<string, unknown> }>(
      'SELECT "event_type", "payload", "correlation_id" FROM "event_log" WHERE "event_type" = \'organization.ownership-transferred.v1\' AND "payload" @> $1::jsonb',
      [{ organizationId: organizationB }]
    );
    expect(transferEvents).toHaveLength(1);
    expect(transferEvents[0]?.event_type).toBe("organization.ownership-transferred.v1");
    expect(transferEvents[0]?.correlation_id).toBe("membership-integration");
    expect([memberB, memberC]).toContain(transferEvents[0]?.payload.nextOwnerId);
  });


});
