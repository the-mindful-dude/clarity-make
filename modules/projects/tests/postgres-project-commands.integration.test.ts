import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabaseClient } from "@neuron/db/server";
import { failure } from "@repo/core/client";
import type { ActorContext, PersistencePort } from "@repo/core/client";
import { createPostgresEventOutboxTransactionAdapter, createPostgresPersistenceAdapter } from "@repo/core/server";
import { createPostgresProjectAccessAdapter } from "../src/postgres-project-access.js";
import { createPostgresProjectCommandAdapter } from "../src/postgres-project-commands.js";

const databaseUrl = process.env.DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("PostgreSQL Project mutation audit integration", () => {
  const client = databaseUrl ? createDatabaseClient(databaseUrl) : undefined;
  const persistence: PersistencePort | undefined = client
    ? createPostgresPersistenceAdapter(client)
    : undefined;
  const prefix = "project-audit-" + randomUUID();
  const ownerId = randomUUID();
  const actorId = randomUUID();
  const viewerId = randomUUID();
  const organizationId = randomUUID();
  const workspaceId = randomUUID();
  const actor: ActorContext = { actorId, correlationId: prefix + "-create" };

  async function query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values: readonly unknown[] = []
  ): Promise<readonly T[]> {
    const result = await persistence!.query<T>({ text, values });
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  }

  beforeAll(async () => {
    await query('INSERT INTO "auth"."users" ("id") VALUES ($1), ($2), ($3)', [ownerId, actorId, viewerId]);
    const setup = await persistence!.transaction(async session => {
      await session.query({
        text: 'INSERT INTO "organizations" ("id", "name", "created_by") VALUES ($1, $2, $3)',
        values: [organizationId, prefix + "-organization", ownerId]
      });
      await session.query({
        text: 'INSERT INTO "organization_memberships" ("organization_id", "user_id", "role") VALUES ($1, $2, \'owner\'), ($1, $3, \'member\'), ($1, $4, \'member\')',
        values: [organizationId, ownerId, actorId, viewerId]
      });
      await session.query({
        text: 'INSERT INTO "workspaces" ("id", "organization_id", "name", "user_id") VALUES ($1, $2, $3, $4)',
        values: [workspaceId, organizationId, prefix + "-workspace", ownerId]
      });
      await session.query({
        text: 'INSERT INTO "workspace_memberships" ("workspace_id", "organization_id", "user_id", "role") VALUES ($1, $2, $3, \'editor\'), ($1, $2, $4, \'viewer\')',
        values: [workspaceId, organizationId, actorId, viewerId]
      });
      return true;
    });
    if (!setup.ok) throw new Error(setup.error.message);
  });

  afterAll(async () => {
    try {
      if (persistence) {
        await query('DELETE FROM "event_outbox" WHERE "correlation_id" LIKE $1', [prefix + "%"]);
        await query('DELETE FROM "event_log" WHERE "correlation_id" LIKE $1', [prefix + "%"]);
        await query('DELETE FROM "workflows" WHERE "workspace_id" = $1', [workspaceId]);
        await query('DELETE FROM "workspaces" WHERE "id" = $1', [workspaceId]);
        await query('DELETE FROM "organizations" WHERE "id" = $1', [organizationId]);
        await query('DELETE FROM "auth"."users" WHERE "id" = ANY($1::uuid[])', [[ownerId, actorId, viewerId]]);
      }
    } finally {
      if (client) await client.end({ timeout: 5 });
    }
  });

  it("persists create, metadata, and lifecycle audit events with the authenticated correlation ID", async () => {
    const commands = createPostgresProjectCommandAdapter(persistence!);
    const created = await commands.create(actor, { workspaceId, name: prefix + "-project", description: "Initial" });
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error(created.error.message);
    expect(created.value.status).toBe("draft");

    const access = createPostgresProjectAccessAdapter(persistence!);
    const readableProject = await access.getAccessibleProject(actor, created.value.id);
    expect(readableProject.ok).toBe(true);
    if (!readableProject.ok) throw new Error(readableProject.error.message);
    expect(readableProject.value.updatedAt).toBe(created.value.updatedAt);
    const accessibleProjects = await access.listAccessibleProjects(actor, [workspaceId]);
    expect(accessibleProjects.ok).toBe(true);
    if (!accessibleProjects.ok) throw new Error(accessibleProjects.error.message);
    expect(accessibleProjects.value.find(project => project.id === created.value.id)?.updatedAt).toBe(created.value.updatedAt);

    const viewerActor: ActorContext = { actorId: viewerId, correlationId: prefix + "-viewer" };
    const viewerRead = await access.getAccessibleProject(viewerActor, created.value.id);
    expect(viewerRead.ok).toBe(true);
    const viewerUpdate = await commands.update(viewerActor, {
      projectId: created.value.id,
      expectedUpdatedAt: created.value.updatedAt,
      description: "Viewer must not update"
    });
    expect(viewerUpdate).toMatchObject({ ok: false, error: { code: "PROJECT_NOT_FOUND_OR_FORBIDDEN" } });
    const viewerArchive = await commands.transition(viewerActor, {
      projectId: created.value.id,
      expectedUpdatedAt: created.value.updatedAt,
      status: "archived"
    });
    expect(viewerArchive).toMatchObject({ ok: false, error: { code: "PROJECT_WORKSPACE_FORBIDDEN" } });

    const createdEvents = await query<{ event_type: string; correlation_id: string; payload: Record<string, unknown> }>(
      'SELECT "event_type", "correlation_id", "payload" FROM "event_log" WHERE "payload"->>$1 = $2',
      ["projectId", created.value.id]
    );
    expect(createdEvents).toHaveLength(1);
    expect(createdEvents[0]).toMatchObject({
      event_type: "project.created.v1",
      correlation_id: actor.correlationId,
      payload: { projectId: created.value.id, workspaceId, actorId, name: prefix + "-project" }
    });

    const metadataActor = { ...actor, correlationId: prefix + "-metadata" };
    const staleMetadata = await commands.update(
      { ...metadataActor, correlationId: prefix + "-stale-metadata" },
      {
        projectId: created.value.id,
        expectedUpdatedAt: "2020-01-01T00:00:00.000000Z",
        description: "Must not be persisted"
      }
    );
    expect(staleMetadata).toMatchObject({
      ok: false,
      error: { code: "PROJECT_VERSION_CONFLICT" }
    });
    expect(await query(
      'SELECT "event_id" FROM "event_log" WHERE "correlation_id" = $1',
      [prefix + "-stale-metadata"]
    )).toEqual([]);

    const updated = await commands.update(metadataActor, {
      projectId: created.value.id,
      expectedUpdatedAt: readableProject.value.updatedAt,
      description: "Updated description"
    });
    if (!updated.ok) throw new Error("Project metadata update failed: " + updated.error.code + " — " + updated.error.message);
    expect(updated.ok).toBe(true);
    if (!updated.ok) throw new Error(updated.error.message);
    expect(updated.value.description).toBe("Updated description");

    const metadataEvents = await query<{ event_type: string; correlation_id: string; payload: Record<string, unknown> }>(
      'SELECT "event_type", "correlation_id", "payload" FROM "event_log" WHERE "payload"->>$1 = $2 AND "event_type" = $3',
      ["projectId", created.value.id, "project.metadata-updated.v1"]
    );
    expect(metadataEvents).toHaveLength(1);
    expect(metadataEvents[0]).toMatchObject({
      correlation_id: metadataActor.correlationId,
      payload: { changedFields: ["description"], actorId, workspaceId }
    });
    expect(JSON.stringify(metadataEvents[0]?.payload)).not.toContain("Updated description");

    const lifecycleActor = { ...actor, correlationId: prefix + "-lifecycle" };
    const staleLifecycle = await commands.transition(
      { ...lifecycleActor, correlationId: prefix + "-stale-lifecycle" },
      {
        projectId: created.value.id,
        expectedUpdatedAt: created.value.updatedAt,
        status: "active"
      }
    );
    expect(staleLifecycle).toMatchObject({
      ok: false,
      error: { code: "PROJECT_VERSION_CONFLICT" }
    });
    expect(await query(
      'SELECT "event_id" FROM "event_log" WHERE "correlation_id" = $1',
      [prefix + "-stale-lifecycle"]
    )).toEqual([]);

    const transitioned = await commands.transition(lifecycleActor, {
      projectId: created.value.id,
      expectedUpdatedAt: updated.value.updatedAt,
      status: "active"
    });
    expect(transitioned.ok).toBe(true);
    if (!transitioned.ok) throw new Error(transitioned.error.message);
    expect(transitioned.value.status).toBe("active");

    const lifecycleEvents = await query<{ event_type: string; correlation_id: string; payload: Record<string, unknown> }>(
      'SELECT "event_type", "correlation_id", "payload" FROM "event_log" WHERE "payload"->>$1 = $2 AND "event_type" = $3',
      ["projectId", created.value.id, "project.lifecycle-transitioned.v1"]
    );
    expect(lifecycleEvents).toHaveLength(1);
    expect(lifecycleEvents[0]).toMatchObject({
      correlation_id: lifecycleActor.correlationId,
      payload: { previousStatus: "draft", status: "active", actorId, workspaceId }
    });

    const outboxEvents = await query<{ id: string; event_type: string }>(
      'SELECT "id", "event_type" FROM "event_outbox" WHERE "correlation_id" LIKE $1 ORDER BY "event_type"',
      [prefix + "%"]
    );
    expect(outboxEvents.map(row => row.event_type).sort()).toEqual([
      "project.created.v1", "project.lifecycle-transitioned.v1", "project.metadata-updated.v1"
    ]);
  });

  it("serializes Project writes against concurrent Workspace membership revocation", async () => {
    const raceUserId = randomUUID();
    const raceCorrelation = prefix + "-membership-race";
    await query('INSERT INTO "auth"."users" ("id") VALUES ($1)', [raceUserId]);
    await query(
      'INSERT INTO "organization_memberships" ("organization_id", "user_id", "role") VALUES ($1, $2, \'member\')',
      [organizationId, raceUserId]
    );
    await query(
      'INSERT INTO "workspace_memberships" ("workspace_id", "organization_id", "user_id", "role") VALUES ($1, $2, $3, \'editor\')',
      [workspaceId, organizationId, raceUserId]
    );

    const raceActor: ActorContext = { actorId: raceUserId, correlationId: raceCorrelation + "-create" };
    const commands = createPostgresProjectCommandAdapter(persistence!);
    const created = await commands.create(raceActor, { workspaceId, name: raceCorrelation, description: "Initial" });
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error(created.error.message);

    let releaseMembershipLock!: () => void;
    let membershipLocked!: () => void;
    const lockHeld = new Promise<void>(resolve => { membershipLocked = resolve; });
    const release = new Promise<void>(resolve => { releaseMembershipLock = resolve; });
    const lockTransaction = persistence!.transaction(async session => {
      await session.query({
        text: 'SELECT "user_id" FROM "workspace_memberships" WHERE "workspace_id" = $1::uuid AND "user_id" = $2::uuid FOR UPDATE',
        values: [workspaceId, raceUserId]
      });
      membershipLocked();
      await release;
      await session.query({
        text: 'DELETE FROM "workspace_memberships" WHERE "workspace_id" = $1::uuid AND "user_id" = $2::uuid',
        values: [workspaceId, raceUserId]
      });
      await session.query({
        text: 'DELETE FROM "organization_memberships" WHERE "organization_id" = $1::uuid AND "user_id" = $2::uuid',
        values: [organizationId, raceUserId]
      });
      return true;
    });

    await lockHeld;
    const pendingUpdate = commands.update(
      { ...raceActor, correlationId: raceCorrelation + "-update" },
      { projectId: created.value.id, expectedUpdatedAt: created.value.updatedAt, description: "must not commit" }
    );
    // Wait until PostgreSQL confirms the command is blocked on the held membership row;
    // this makes the lock-winner order deterministic rather than relying on scheduler timing.
    let waitingOnMembership = false;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const activity = await query<{ waiting: boolean }>(
        `SELECT EXISTS (
          SELECT 1 FROM pg_stat_activity
          WHERE wait_event_type = 'Lock'
            AND cardinality(pg_blocking_pids(pid)) > 0
            AND query LIKE '%FROM "workspace_memberships" AS membership%'
        ) AS waiting`
      );
      if (activity[0]?.waiting) {
        waitingOnMembership = true;
        break;
      }
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    // Always release the lock holder, including on a failed wait assertion, so a
    // regression reports a bounded test failure instead of leaving an open transaction.
    releaseMembershipLock();
    if (!waitingOnMembership) {
      await lockTransaction;
      throw new Error("Project authorization query did not block on the held Workspace membership row");
    }
    // The queued authorization check now resumes only after membership deletion commits.
    const [updateResult, lockResult] = await Promise.all([pendingUpdate, lockTransaction]);
    expect(lockResult.ok).toBe(true);
    expect(updateResult).toMatchObject({
      ok: false,
      error: { code: "PROJECT_NOT_FOUND_OR_FORBIDDEN" }
    });
    expect(await query(
      'SELECT "description" FROM "workflows" WHERE "id" = $1',
      [created.value.id]
    )).toEqual([{ description: "Initial" }]);
    expect(await query(
      'SELECT "event_id" FROM "event_log" WHERE "correlation_id" = $1',
      [raceCorrelation + "-update"]
    )).toEqual([]);
    await query('DELETE FROM "workflows" WHERE "id" = $1', [created.value.id]);
    await query('DELETE FROM "auth"."users" WHERE "id" = $1', [raceUserId]);
  });

  it("waits for Organization tenant locks before locking a Project row", async () => {
    const raceCorrelation = prefix + "-parent-lock-order";
    const commands = createPostgresProjectCommandAdapter(persistence!);
    const created = await commands.create(actor, { workspaceId, name: raceCorrelation, description: "Before" });
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error(created.error.message);

    let releaseParentLock!: () => void;
    let parentLocked!: () => void;
    const lockHeld = new Promise<void>(resolve => { parentLocked = resolve; });
    const release = new Promise<void>(resolve => { releaseParentLock = resolve; });
    const lockTransaction = persistence!.transaction(async session => {
      await session.query({
        text: 'SELECT "id" FROM "organizations" WHERE "id" = $1::uuid FOR UPDATE',
        values: [organizationId]
      });
      parentLocked();
      await release;
      return true;
    });

    await lockHeld;
    const updateActor = { ...actor, correlationId: raceCorrelation + "-update" };
    const pendingUpdate = commands.update(updateActor, {
      projectId: created.value.id,
      expectedUpdatedAt: created.value.updatedAt,
      description: "After"
    });
    let waitingOnOrganization = false;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const activity = await query<{ waiting: boolean }>(
        `SELECT EXISTS (
          SELECT 1 FROM pg_stat_activity
          WHERE wait_event_type = 'Lock'
            AND cardinality(pg_blocking_pids(pid)) > 0
            AND query LIKE '%FROM "organizations" WHERE "id" = $1::uuid FOR SHARE%'
        ) AS waiting`
      );
      if (activity[0]?.waiting) {
        waitingOnOrganization = true;
        break;
      }
      await new Promise(resolve => setTimeout(resolve, 10));
    }

    // If the command is correctly blocked on the tenant parent, the Project
    // row remains independently lockable: child locks have not been acquired.
    let projectRowWasFree = false;
    if (waitingOnOrganization) {
      const probe = await query<{ id: string }>(
        'SELECT "id" FROM "workflows" WHERE "id" = $1::uuid FOR UPDATE NOWAIT',
        [created.value.id]
      );
      projectRowWasFree = probe.length === 1;
    }
    releaseParentLock();
    if (!waitingOnOrganization) {
      await lockTransaction;
      throw new Error("Project mutation did not wait on the Organization parent lock");
    }
    const [updated, lockResult] = await Promise.all([pendingUpdate, lockTransaction]);
    expect(lockResult.ok).toBe(true);
    expect(projectRowWasFree).toBe(true);
    expect(updated).toMatchObject({ ok: true, value: { description: "After" } });
    expect(await query(
      'SELECT "event_id" FROM "event_log" WHERE "correlation_id" = $1',
      [updateActor.correlationId]
    )).toHaveLength(1);
  });

  it("serializes lifecycle transitions behind tenant parent locks before acquiring the Project row", async () => {
    const raceCorrelation = prefix + "-transition-parent-lock";
    const commands = createPostgresProjectCommandAdapter(persistence!);
    const created = await commands.create(actor, { workspaceId, name: raceCorrelation });
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error(created.error.message);

    let releaseParentLock!: () => void;
    let parentLocked!: () => void;
    const lockHeld = new Promise<void>(resolve => { parentLocked = resolve; });
    const release = new Promise<void>(resolve => { releaseParentLock = resolve; });
    const lockTransaction = persistence!.transaction(async session => {
      await session.query({
        text: 'SELECT "id" FROM "organizations" WHERE "id" = $1::uuid FOR UPDATE',
        values: [organizationId]
      });
      parentLocked();
      await release;
      return true;
    });

    await lockHeld;
    const transitionActor = { ...actor, correlationId: raceCorrelation + "-transition" };
    const pendingTransition = commands.transition(transitionActor, {
      projectId: created.value.id,
      status: "active",
      expectedUpdatedAt: created.value.updatedAt
    });
    let waitingOnOrganization = false;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const activity = await query<{ waiting: boolean }>(
        `SELECT EXISTS (
          SELECT 1 FROM pg_stat_activity
          WHERE wait_event_type = 'Lock'
            AND cardinality(pg_blocking_pids(pid)) > 0
            AND query LIKE '%FROM "organizations" WHERE "id" = $1::uuid FOR SHARE%'
        ) AS waiting`
      );
      if (activity[0]?.waiting) {
        waitingOnOrganization = true;
        break;
      }
      await new Promise(resolve => setTimeout(resolve, 10));
    }

    let projectRowWasFree = false;
    if (waitingOnOrganization) {
      const probe = await query<{ id: string }>(
        'SELECT "id" FROM "workflows" WHERE "id" = $1::uuid FOR UPDATE NOWAIT',
        [created.value.id]
      );
      projectRowWasFree = probe.length === 1;
    }
    releaseParentLock();
    if (!waitingOnOrganization) {
      await lockTransaction;
      throw new Error("Project lifecycle transition did not wait on the Organization parent lock");
    }
    const [transitioned, lockResult] = await Promise.all([pendingTransition, lockTransaction]);
    expect(lockResult.ok).toBe(true);
    expect(projectRowWasFree).toBe(true);
    expect(transitioned).toMatchObject({ ok: true, value: { status: "active" } });
    expect(await query(
      'SELECT "event_id" FROM "event_log" WHERE "correlation_id" = $1',
      [transitionActor.correlationId]
    )).toHaveLength(1);
  });


  it("revalidates lifecycle authorization after a concurrent Workspace Admin downgrade", async () => {
    const raceUserId = randomUUID();
    const raceCorrelation = prefix + "-admin-downgrade-race";
    await query('INSERT INTO "auth"."users" ("id") VALUES ($1)', [raceUserId]);
    await query(
      'INSERT INTO "organization_memberships" ("organization_id", "user_id", "role") VALUES ($1, $2, \'member\')',
      [organizationId, raceUserId]
    );
    await query(
      'INSERT INTO "workspace_memberships" ("workspace_id", "organization_id", "user_id", "role") VALUES ($1, $2, $3, \'admin\')',
      [workspaceId, organizationId, raceUserId]
    );

    const commands = createPostgresProjectCommandAdapter(persistence!);
    const created = await commands.create(
      { actorId: raceUserId, correlationId: raceCorrelation + "-create" },
      { workspaceId, name: raceCorrelation }
    );
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error(created.error.message);

    let allowRoleChangeCommit!: () => void;
    let roleChangeReachedMutation!: () => void;
    const commitAllowed = new Promise<void>(resolve => { allowRoleChangeCommit = resolve; });
    const roleChangePaused = new Promise<void>(resolve => { roleChangeReachedMutation = resolve; });
    // Match the production Workspace membership lock order and hold both
    // tenant parents through the membership write and transaction commit.
    const roleChange = persistence!.transaction(async session => {
      await session.query({
        text: 'SELECT "id" FROM "organizations" WHERE "id" = $1::uuid FOR KEY SHARE',
        values: [organizationId]
      });
      await session.query({
        text: 'SELECT "id" FROM "workspaces" WHERE "id" = $1::uuid AND "organization_id" = $2::uuid FOR UPDATE',
        values: [workspaceId, organizationId]
      });
      const changed = await session.query<{ user_id: string }>({
        text: 'UPDATE "workspace_memberships" SET "role" = \'editor\' WHERE "workspace_id" = $1::uuid AND "organization_id" = $2::uuid AND "user_id" = $3::uuid AND "role" = \'admin\' RETURNING "user_id"',
        values: [workspaceId, organizationId, raceUserId]
      });
      roleChangeReachedMutation();
      await commitAllowed;
      return changed.length === 1;
    });
    // If SQL fails before the mutation barrier, unblock the test so it can
    // surface the transaction error instead of hanging indefinitely.
    const observedRoleChange = roleChange.then(result => {
      if (!result.ok || !result.value) roleChangeReachedMutation();
      return result;
    });

    let pendingTransition: ReturnType<typeof commands.transition> | undefined;
    let waitingOnWorkspace = false;
    let downgraded: Awaited<typeof roleChange> | undefined;
    try {
      await roleChangePaused;
      const transitionActor: ActorContext = {
        actorId: raceUserId,
        correlationId: raceCorrelation + "-archive"
      };
      pendingTransition = commands.transition(transitionActor, {
        projectId: created.value.id,
        expectedUpdatedAt: created.value.updatedAt,
        status: "archived"
      });

      for (let attempt = 0; attempt < 100; attempt += 1) {
        const activity = await query<{ waiting: boolean }>(
          `SELECT EXISTS (
            SELECT 1 FROM pg_stat_activity
            WHERE wait_event_type = 'Lock'
              AND cardinality(pg_blocking_pids(pid)) > 0
              AND query LIKE '%FROM "workspaces" WHERE "id" = $1::uuid AND "organization_id" = $2::uuid FOR SHARE%'
          ) AS waiting`
        );
        if (activity[0]?.waiting) {
          waitingOnWorkspace = true;
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 10));
      }
    } finally {
      // Always release the held parent locks, even if lock observation or the
      // transition assertion fails; otherwise a failed test can hang teardown.
      allowRoleChangeCommit();
      downgraded = await observedRoleChange;
    }

    const transitionActor: ActorContext = {
      actorId: raceUserId,
      correlationId: raceCorrelation + "-archive"
    };
    const transition = pendingTransition ? await pendingTransition : undefined;
    expect(waitingOnWorkspace).toBe(true);
    expect(downgraded).toEqual({ ok: true, value: true });
    expect(transition).toMatchObject({
      ok: false,
      error: { code: "PROJECT_WORKSPACE_FORBIDDEN" }
    });
    expect(await query(
      'SELECT "role" FROM "workspace_memberships" WHERE "workspace_id" = $1 AND "user_id" = $2',
      [workspaceId, raceUserId]
    )).toEqual([{ role: "editor" }]);
    expect(await query(
      'SELECT "status" FROM "workflows" WHERE "id" = $1',
      [created.value.id]
    )).toEqual([{ status: "draft" }]);
    expect(await query(
      'SELECT "event_id" FROM "event_log" WHERE "correlation_id" = $1',
      [transitionActor.correlationId]
    )).toEqual([]);

    await query('DELETE FROM "workflows" WHERE "id" = $1', [created.value.id]);
    await query('DELETE FROM "auth"."users" WHERE "id" = $1', [raceUserId]);
  });

  it("rolls back the project write and the already-enqueued audit event when enqueue is rejected", async () => {
    const commands = createPostgresProjectCommandAdapter(persistence!, session => {
      const transactionOutbox = createPostgresEventOutboxTransactionAdapter(session);
      return {
        async enqueue(event) {
          const enqueued = await transactionOutbox.enqueue(event);
          if (!enqueued.ok) return enqueued;
          return failure({
            code: "PROJECT_AUDIT_REJECTED",
            message: "Force an audit failure after the event has been staged.",
            retryable: false
          });
        }
      };
    });
    const rollbackActor = { ...actor, correlationId: prefix + "-rollback" };
    await expect(commands.create(rollbackActor, {
      workspaceId,
      name: prefix + "-must-rollback"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "PROJECT_PERSISTENCE_UNAVAILABLE", retryable: false }
    });
    expect(await query(
      'SELECT "id" FROM "workflows" WHERE "workspace_id" = $1 AND "name" = $2',
      [workspaceId, prefix + "-must-rollback"]
    )).toEqual([]);
    expect(await query(
      'SELECT "event_id" FROM "event_log" WHERE "correlation_id" = $1',
      [rollbackActor.correlationId]
    )).toEqual([]);
    expect(await query(
      'SELECT "id" FROM "event_outbox" WHERE "correlation_id" = $1',
      [rollbackActor.correlationId]
    )).toEqual([]);
  });
});
