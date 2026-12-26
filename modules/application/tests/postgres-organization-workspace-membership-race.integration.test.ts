import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabaseClient } from "@neuron/db/server";
import { createPostgresEventOutboxTransactionAdapter, createPostgresPersistenceAdapter } from "@repo/core/server";
import type { PersistencePort } from "@repo/core/client";
import { createPostgresOrganizationMembershipRepository } from "@repo/organization/server";
import { createPostgresWorkspaceMembershipRepository } from "@repo/workspace/server";

const databaseUrl = process.env.DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("PostgreSQL Organization/Workspace membership concurrency", () => {
  const client = databaseUrl ? createDatabaseClient(databaseUrl) : undefined;
  const persistence: PersistencePort | undefined = client
    ? createPostgresPersistenceAdapter(client)
    : undefined;
  const suffix = randomUUID();
  const ownerId = randomUUID();
  const departingAdminId = randomUUID();
  const replacementAdminId = randomUUID();
  const organizationId = randomUUID();
  const workspaceId = randomUUID();

  async function query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values: readonly unknown[] = []
  ): Promise<readonly T[]> {
    const result = await persistence!.query<T>({ text, values });
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  }

  beforeAll(async () => {
    await query(
      'INSERT INTO "auth"."users" ("id") VALUES ($1), ($2), ($3)',
      [ownerId, departingAdminId, replacementAdminId]
    );
    const setup = await persistence!.transaction(async session => {
      await session.query({
        text: 'INSERT INTO "organizations" ("id", "name", "created_by") VALUES ($1, $2, $3)',
        values: [organizationId, `membership-race-${suffix}`, ownerId]
      });
      await session.query({
        text: 'INSERT INTO "organization_memberships" ("organization_id", "user_id", "role") VALUES ($1, $2, \'owner\'), ($1, $3, \'member\'), ($1, $4, \'member\')',
        values: [organizationId, ownerId, departingAdminId, replacementAdminId]
      });
      await session.query({
        text: 'INSERT INTO "workspaces" ("id", "organization_id", "name", "user_id") VALUES ($1, $2, $3, $4)',
        values: [workspaceId, organizationId, `membership-race-workspace-${suffix}`, ownerId]
      });
      await session.query({
        text: 'INSERT INTO "workspace_memberships" ("workspace_id", "organization_id", "user_id", "role") VALUES ($1, $2, $3, \'admin\'), ($1, $2, $4, \'editor\')',
        values: [workspaceId, organizationId, departingAdminId, replacementAdminId]
      });
    });
    if (!setup.ok) throw new Error(setup.error.message);
  });

  afterAll(async () => {
    try {
      if (persistence) {
        await query('DELETE FROM "event_outbox" WHERE "id" IN (SELECT "event_id" FROM "event_log" WHERE "payload"->>\'organizationId\' = $1)', [organizationId]);
        await query('DELETE FROM "event_log" WHERE "payload"->>\'organizationId\' = $1', [organizationId]);
        await query('DELETE FROM "workspaces" WHERE "id" = $1', [workspaceId]);
        await query('DELETE FROM "organizations" WHERE "id" = $1', [organizationId]);
        await query('DELETE FROM "auth"."users" WHERE "id" = ANY($1::uuid[])', [[ownerId, departingAdminId, replacementAdminId]]);
      }
    } finally {
      if (client) await client.end({ timeout: 5 });
    }
  });

  it("serializes Organization removal behind a concurrent Workspace Admin promotion", async () => {
    const organizationMemberships = createPostgresOrganizationMembershipRepository(
      persistence!, createPostgresEventOutboxTransactionAdapter
    );
    const workspaceMemberships = createPostgresWorkspaceMembershipRepository(
      persistence!, createPostgresEventOutboxTransactionAdapter
    );

    let releaseOrganizationLock!: () => void;
    let signalOrganizationLock!: () => void;
    const organizationLockAcquired = new Promise<void>(resolve => {
      signalOrganizationLock = resolve;
    });
    const holdOrganizationLock = new Promise<void>(resolve => {
      releaseOrganizationLock = resolve;
    });

    const lockTransaction = persistence!.transaction(async session => {
      await session.query({
        text: 'SELECT "id" FROM "organizations" WHERE "id" = $1 FOR KEY SHARE',
        values: [organizationId]
      });
      signalOrganizationLock();
      await holdOrganizationLock;
    });
    await organizationLockAcquired;

    const removal = organizationMemberships.remove({
      organizationId,
      userId: departingAdminId,
      actorId: ownerId,
      correlationId: "membership-race-integration",
      expectedRole: "member"
    });
    const promotion = await workspaceMemberships.changeRole({
      correlationId: "membership-race-integration",
      workspaceId,
      organizationId,
      userId: replacementAdminId,
      actorId: ownerId,
      expectedRole: "editor",
      nextRole: "admin",
      allowedRoles: ["admin", "editor", "viewer"]
    });

    expect(promotion).toEqual({ ok: true, value: "changed" });
    releaseOrganizationLock();
    const lockResult = await lockTransaction;
    expect(lockResult.ok).toBe(true);
    await expect(removal).resolves.toEqual({ ok: true, value: true });

    const survivingAdmins = await query<{ user_id: string }>(
      'SELECT "user_id" FROM "workspace_memberships" WHERE "workspace_id" = $1 AND "role" = \'admin\' ORDER BY "user_id"',
      [workspaceId]
    );
    expect(survivingAdmins).toEqual([{ user_id: replacementAdminId }]);

    const removalEvents = await query<{ count: number }>(
      'SELECT count(*)::int AS "count" FROM "event_log" WHERE "event_type" = \'organization.membership-removed.v1\' AND "payload" @> $1::jsonb',
      [{ organizationId, userId: departingAdminId }]
    );
    const promotionEvents = await query<{ count: number }>(
      'SELECT count(*)::int AS "count" FROM "event_log" WHERE "event_type" = \'workspace.membership-role-changed.v1\' AND "payload" @> $1::jsonb',
      [{ organizationId, workspaceId, userId: replacementAdminId, role: "admin" }]
    );
    expect(removalEvents).toEqual([{ count: 1 }]);
    expect(promotionEvents).toEqual([{ count: 1 }]);
  });
  it("rejects final-Admin Organization removal when it wins the parent lock before promotion", async () => {
    const inverseOwnerId = randomUUID();
    const inverseDepartingAdminId = randomUUID();
    const inverseReplacementAdminId = randomUUID();
    const inverseOrganizationId = randomUUID();
    const inverseWorkspaceId = randomUUID();
    const inverseSuffix = randomUUID();
    const organizationMemberships = createPostgresOrganizationMembershipRepository(
      persistence!, createPostgresEventOutboxTransactionAdapter
    );
    const workspaceMemberships = createPostgresWorkspaceMembershipRepository(
      persistence!, createPostgresEventOutboxTransactionAdapter
    );

    await query(
      'INSERT INTO "auth"."users" ("id") VALUES ($1), ($2), ($3)',
      [inverseOwnerId, inverseDepartingAdminId, inverseReplacementAdminId]
    );
    const setup = await persistence!.transaction(async session => {
      await session.query({
        text: 'INSERT INTO "organizations" ("id", "name", "created_by") VALUES ($1, $2, $3)',
        values: [inverseOrganizationId, `membership-race-inverse-${inverseSuffix}`, inverseOwnerId]
      });
      await session.query({
        text: 'INSERT INTO "organization_memberships" ("organization_id", "user_id", "role") VALUES ($1, $2, \'owner\'), ($1, $3, \'member\'), ($1, $4, \'member\')',
        values: [inverseOrganizationId, inverseOwnerId, inverseDepartingAdminId, inverseReplacementAdminId]
      });
      await session.query({
        text: 'INSERT INTO "workspaces" ("id", "organization_id", "name", "user_id") VALUES ($1, $2, $3, $4)',
        values: [inverseWorkspaceId, inverseOrganizationId, `membership-race-inverse-workspace-${inverseSuffix}`, inverseOwnerId]
      });
      await session.query({
        text: 'INSERT INTO "workspace_memberships" ("workspace_id", "organization_id", "user_id", "role") VALUES ($1, $2, $3, \'admin\'), ($1, $2, $4, \'editor\')',
        values: [inverseWorkspaceId, inverseOrganizationId, inverseDepartingAdminId, inverseReplacementAdminId]
      });
    });
    if (!setup.ok) throw new Error(setup.error.message);

    let releaseParentLock!: () => void;
    let signalParentLock!: () => void;
    const parentLockAcquired = new Promise<void>(resolve => { signalParentLock = resolve; });
    const holdParentLock = new Promise<void>(resolve => { releaseParentLock = resolve; });
    const blocker = persistence!.transaction(async session => {
      await session.query({
        text: 'SELECT "id" FROM "organizations" WHERE "id" = $1 FOR UPDATE',
        values: [inverseOrganizationId]
      });
      signalParentLock();
      await holdParentLock;
    });

    let removal: ReturnType<typeof organizationMemberships.remove> | undefined;
    let promotion: ReturnType<typeof workspaceMemberships.changeRole> | undefined;
    try {
      await parentLockAcquired;
      removal = organizationMemberships.remove({
        organizationId: inverseOrganizationId,
        userId: inverseDepartingAdminId,
        actorId: inverseOwnerId,
        correlationId: "membership-race-integration",
        expectedRole: "member"
      });

      async function waitForLockWait(queryFragment: string): Promise<void> {
        const deadline = Date.now() + 5_000;
        while (Date.now() < deadline) {
          const waiting = await query<{ count: number }>(
            'SELECT count(*)::int AS "count" FROM pg_stat_activity WHERE "datname" = current_database() AND "wait_event_type" = \'Lock\' AND "query" LIKE $1',
            [`%${queryFragment}%`]
          );
          if ((waiting[0]?.count ?? 0) > 0) return;
          await new Promise(resolve => setTimeout(resolve, 10));
        }
        throw new Error(`Timed out waiting for PostgreSQL lock waiter: ${queryFragment}`);
      }

      await waitForLockWait('FOR UPDATE');
      promotion = workspaceMemberships.changeRole({
        correlationId: "membership-race-integration",
        workspaceId: inverseWorkspaceId,
        organizationId: inverseOrganizationId,
        userId: inverseReplacementAdminId,
        actorId: inverseOwnerId,
        expectedRole: "editor",
        nextRole: "admin",
        allowedRoles: ["admin", "editor", "viewer"]
      });
      await waitForLockWait('FOR KEY SHARE');

      releaseParentLock();
      const blockerResult = await blocker;
      expect(blockerResult.ok).toBe(true);
      await expect(removal).resolves.toMatchObject({
        ok: false,
        error: { code: "ORGANIZATION_MEMBER_IS_LAST_WORKSPACE_ADMIN" }
      });
      await expect(promotion).resolves.toEqual({ ok: true, value: "changed" });

      const survivingAdmins = await query<{ user_id: string }>(
        'SELECT "user_id" FROM "workspace_memberships" WHERE "workspace_id" = $1 AND "role" = \'admin\' ORDER BY "user_id"',
        [inverseWorkspaceId]
      );
      // The rejected removal leaves the departing Admin's membership intact;
      // the queued promotion then adds the replacement without stranding the Workspace.
      expect(survivingAdmins.map(row => row.user_id)).toEqual(
        [inverseDepartingAdminId, inverseReplacementAdminId].sort()
      );

      const retainedOrganizationMembership = await query<{ count: number }>(
        'SELECT count(*)::int AS "count" FROM "organization_memberships" WHERE "organization_id" = $1 AND "user_id" = $2',
        [inverseOrganizationId, inverseDepartingAdminId]
      );
      expect(retainedOrganizationMembership).toEqual([{ count: 1 }]);

      const removalEvents = await query<{ count: number }>(
        'SELECT count(*)::int AS "count" FROM "event_log" WHERE "event_type" = \'organization.membership-removed.v1\' AND "payload" @> $1::jsonb',
        [{ organizationId: inverseOrganizationId, userId: inverseDepartingAdminId }]
      );
      const promotionEvents = await query<{ count: number }>(
        'SELECT count(*)::int AS "count" FROM "event_log" WHERE "event_type" = \'workspace.membership-role-changed.v1\' AND "payload" @> $1::jsonb',
        [{ organizationId: inverseOrganizationId, workspaceId: inverseWorkspaceId, userId: inverseReplacementAdminId, role: "admin" }]
      );
      expect(removalEvents).toEqual([{ count: 0 }]);
      expect(promotionEvents).toEqual([{ count: 1 }]);
    } finally {
      releaseParentLock();
      await Promise.allSettled([
        blocker,
        ...(removal ? [removal] : []),
        ...(promotion ? [promotion] : [])
      ]);
      await query('DELETE FROM "event_outbox" WHERE "id" IN (SELECT "event_id" FROM "event_log" WHERE "payload"->>\'organizationId\' = $1)', [inverseOrganizationId]);
      await query('DELETE FROM "event_log" WHERE "payload"->>\'organizationId\' = $1', [inverseOrganizationId]);
      await query('DELETE FROM "workspaces" WHERE "id" = $1', [inverseWorkspaceId]);
      await query('DELETE FROM "organizations" WHERE "id" = $1', [inverseOrganizationId]);
      await query('DELETE FROM "auth"."users" WHERE "id" = ANY($1::uuid[])', [[inverseOwnerId, inverseDepartingAdminId, inverseReplacementAdminId]]);
    }
  });

});
