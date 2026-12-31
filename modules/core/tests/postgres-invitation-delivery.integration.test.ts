import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createDatabaseClient } from "@neuron/db/server";
import { createPostgresPersistenceAdapter } from "../src/adapters/postgres-persistence.js";
import { createPostgresInvitationDeliveryIntentRepository } from "../src/adapters/postgres-invitation-delivery.js";
import { createPostgresInvitationDeliveryHealthReader } from "../src/adapters/postgres-invitation-delivery-health.js";
import type { SecretCiphertextEnvelope } from "../src/ports/secret-encryption.js";

const databaseUrl = process.env.DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("PostgreSQL invitation delivery intents", () => {
  const client = databaseUrl ? createDatabaseClient(databaseUrl) : undefined;
  const persistence = client ? createPostgresPersistenceAdapter(client) : undefined;
  const repository = persistence ? createPostgresInvitationDeliveryIntentRepository(persistence) : undefined;
  const healthReader = persistence ? createPostgresInvitationDeliveryHealthReader(persistence) : undefined;
  const tenantId = randomUUID();
  const fairnessTenantIds = Array.from({ length: 3 }, () => randomUUID());
  const concurrentFairnessTenantIds = Array.from({ length: 3 }, () => randomUUID());
  const retainedSchedulerTenantIds = Array.from({ length: 2 }, () => randomUUID());
  const invitationId = randomUUID();
  const envelope: SecretCiphertextEnvelope = {
    formatVersion: 1,
    algorithm: "AES-256-GCM",
    keyId: "integration-key",
    nonce: "AAAAAAAAAAAAAAAA",
    authenticationTag: "AAAAAAAAAAAAAAAAAAAAAA",
    ciphertext: "ciphertext-only-not-a-real-secret"
  };

  afterAll(async () => {
    if (persistence) {
      await persistence.query({
        text: 'DELETE FROM "invitation_delivery_intents" WHERE "tenant_id" = ANY($1::uuid[])',
        values: [[tenantId, ...fairnessTenantIds, ...concurrentFairnessTenantIds, ...retainedSchedulerTenantIds]]
      });
      await persistence.query({
        text: 'DELETE FROM "invitation_delivery_tenant_fairness" WHERE "tenant_id" = ANY($1::uuid[])',
        values: [[tenantId, ...fairnessTenantIds, ...concurrentFairnessTenantIds]]
      });
    }
    if (client) await client.end({ timeout: 5 });
  });

  it("uses the PostgreSQL clock for expiry and keeps intent creation inside the caller transaction", async () => {
    const expiredResourceId = randomUUID();
    const expiredIntent = await persistence!.transaction(session => repository!.create(session, {
      tenantId,
      resourceType: "organization",
      resourceId: expiredResourceId,
      expiresAt: "2000-01-01T00:00:00.000Z",
      envelope
    }));
    expect(expiredIntent).toMatchObject({
      ok: true,
      value: { ok: false, error: { code: "INVALID_INVITATION_DELIVERY_INTENT" } }
    });
    const expiredRows = await persistence!.query<{ id: string }>({
      text: 'SELECT "id" FROM "invitation_delivery_intents" WHERE "resource_id" = $1',
      values: [expiredResourceId]
    });
    expect(expiredRows).toMatchObject({ ok: true, value: [] });

    const rollbackResourceId = randomUUID();
    const rollback = await persistence!.transaction(async session => {
      const created = await repository!.create(session, {
        tenantId,
        resourceType: "workspace",
        resourceId: rollbackResourceId,
        expiresAt: "2099-01-01T00:00:00.000Z",
        envelope
      });
      if (!created.ok) throw new Error("Persistence session failed");
      if (!created.value.ok) throw new Error("Valid delivery intent was rejected");
      throw new Error("Simulated invitation transaction failure");
    });
    expect(rollback.ok).toBe(false);
    const rolledBackRows = await persistence!.query<{ id: string }>({
      text: 'SELECT "id" FROM "invitation_delivery_intents" WHERE "resource_id" = $1',
      values: [rollbackResourceId]
    });
    expect(rolledBackRows).toMatchObject({ ok: true, value: [] });
  });

  it("cancels a batch of delivery intents and erases their ciphertext in one transaction", async () => {
    const organizationResourceIds = [randomUUID(), randomUUID()];
    const workspaceResourceId = randomUUID();
    for (const resourceId of organizationResourceIds) {
      const created = await persistence!.transaction(session => repository!.create(session, {
        tenantId, resourceType: "organization", resourceId,
        expiresAt: new Date(Date.now() + 24 * 60 * 60_000).toISOString(), envelope
      }));
      expect(created).toMatchObject({ ok: true, value: { ok: true } });
    }
    const workspaceCreated = await persistence!.transaction(session => repository!.create(session, {
      tenantId, resourceType: "workspace", resourceId: workspaceResourceId,
      expiresAt: new Date(Date.now() + 24 * 60 * 60_000).toISOString(), envelope
    }));
    expect(workspaceCreated).toMatchObject({ ok: true, value: { ok: true } });

    const cancelled = await persistence!.transaction(session => repository!.cancelMany!(session, {
      resourceType: "organization", resourceIds: organizationResourceIds
    }));
    expect(cancelled).toMatchObject({ ok: true, value: { ok: true, value: 2 } });
    const rows = await persistence!.query<{ resource_type: string; resource_id: string; status: string; encrypted_payload: unknown }>({
      text: 'SELECT "resource_type", "resource_id", "status", "encrypted_payload" FROM "invitation_delivery_intents" WHERE "resource_id" = ANY($1::uuid[])',
      values: [[...organizationResourceIds, workspaceResourceId]]
    });
    expect(rows.ok).toBe(true);
    if (!rows.ok) throw new Error("Delivery intent lookup failed");
    expect(rows.value.filter(row => row.resource_type === "organization")).toHaveLength(2);
    expect(rows.value.filter(row => row.resource_type === "organization").every(row =>
      row.status === "cancelled" && JSON.stringify(row.encrypted_payload) === "{}"
    )).toBe(true);
    expect(rows.value.find(row => row.resource_id === workspaceResourceId)?.status).toBe("pending");

    // Claims are global across tenants. Remove this deliberately untouched
    // Workspace intent so it cannot be claimed by the following integration
    // tests and make their lease/fairness assertions order-dependent.
    await expect(repository!.cancelForResource({
      resourceType: "workspace",
      resourceId: workspaceResourceId
    })).resolves.toEqual({ ok: true, value: 1 });
  });

  it("deduplicates bounded cancellation IDs and rejects oversized or malformed batches", async () => {
    const resourceId = randomUUID();
    const created = await persistence!.transaction(session => repository!.create(session, {
      tenantId,
      resourceType: "organization",
      resourceId,
      expiresAt: "2099-01-01T00:00:00.000Z",
      envelope
    }));
    expect(created).toMatchObject({ ok: true, value: { ok: true } });

    const duplicateCancellation = await persistence!.transaction(session => repository!.cancelMany!(session, {
      resourceType: "organization",
      resourceIds: [resourceId, resourceId]
    }));
    expect(duplicateCancellation).toMatchObject({ ok: true, value: { ok: true, value: 1 } });

    const oversizedCancellation = await persistence!.transaction(session => repository!.cancelMany!(session, {
      resourceType: "organization",
      resourceIds: Array.from({ length: 501 }, () => randomUUID())
    }));
    expect(oversizedCancellation).toMatchObject({
      ok: true,
      value: { ok: false, error: { code: "INVALID_INVITATION_DELIVERY_INTENT" } }
    });

    const malformedCancellation = await persistence!.transaction(session => repository!.cancelMany!(session, {
      resourceType: "organization",
      resourceIds: [resourceId, "not-a-uuid"]
    }));
    expect(malformedCancellation).toMatchObject({
      ok: true,
      value: { ok: false, error: { code: "INVALID_INVITATION_DELIVERY_INTENT" } }
    });

    const persisted = await persistence!.query<{ status: string; encrypted_payload: unknown }>({
      text: 'SELECT "status", "encrypted_payload" FROM "invitation_delivery_intents" WHERE "resource_id" = $1',
      values: [resourceId]
    });
    expect(persisted).toMatchObject({
      ok: true,
      value: [{ status: "cancelled", encrypted_payload: {} }]
    });
  });

  it("rolls back bulk cancellation and ciphertext erasure with the caller transaction", async () => {
    const resourceIds = [randomUUID(), randomUUID()];
    const intentIds: string[] = [];
    for (const resourceId of resourceIds) {
      const created = await persistence!.transaction(session => repository!.create(session, {
        tenantId,
        resourceType: "workspace",
        resourceId,
        expiresAt: "2099-01-01T00:00:00.000Z",
        envelope
      }));
      expect(created).toMatchObject({ ok: true, value: { ok: true } });
      if (!created.ok || !created.value.ok) throw new Error("Bulk rollback fixture creation failed");
      intentIds.push(created.value.value.id);
    }

    const rollback = await persistence!.transaction(async session => {
      const cancelled = await repository!.cancelMany!(session, {
        resourceType: "workspace",
        resourceIds
      });
      if (!cancelled.ok) throw new Error(cancelled.error.code);
      expect(cancelled.value).toBe(2);
      throw new Error("Simulated parent invitation transaction failure");
    });
    expect(rollback.ok).toBe(false);

    const persisted = await persistence!.query<{ id: string; status: string; encrypted_payload: unknown; lease_token: string | null }>({
      text: 'SELECT "id", "status", "encrypted_payload", "lease_token" FROM "invitation_delivery_intents" WHERE "id" = ANY($1::uuid[])',
      values: [intentIds]
    });
    expect(persisted.ok).toBe(true);
    if (!persisted.ok) throw new Error("Bulk rollback state lookup failed");
    expect(persisted.value).toHaveLength(2);
    for (const row of persisted.value) {
      expect(row.status).toBe("pending");
      const payload = typeof row.encrypted_payload === "string" ? JSON.parse(row.encrypted_payload) : row.encrypted_payload;
      expect(payload).toEqual(envelope);
      expect(row.lease_token).toBeNull();
    }
  });

  it("cancels every matching tenant intent without touching other resource types or tenants", async () => {
    const otherTenantId = randomUUID();
    const organizationIds = [randomUUID(), randomUUID()];
    const workspaceId = randomUUID();
    const otherTenantOrganizationId = randomUUID();
    const createIntent = async (tenant: string, type: "organization" | "workspace", resourceId: string) => {
      const result = await persistence!.transaction(session => repository!.create(session, {
        tenantId: tenant, resourceType: type, resourceId,
        expiresAt: "2099-01-01T00:00:00.000Z", envelope
      }));
      expect(result).toMatchObject({ ok: true, value: { ok: true } });
    };
    for (const id of organizationIds) await createIntent(tenantId, "organization", id);
    await createIntent(tenantId, "workspace", workspaceId);
    await createIntent(otherTenantId, "organization", otherTenantOrganizationId);

    await expect(persistence!.transaction(session => repository!.cancelForTenant!(session, {
      resourceType: "organization", tenantId
    }))).resolves.toMatchObject({ ok: true, value: { ok: true, value: 2 } });

    const rows = await persistence!.query<{ resource_id: string; resource_type: string; status: string; encrypted_payload: unknown }>({
      text: 'SELECT "resource_id", "resource_type", "status", "encrypted_payload" FROM "invitation_delivery_intents" WHERE "resource_id" = ANY($1::uuid[])',
      values: [[...organizationIds, workspaceId, otherTenantOrganizationId]]
    });
    expect(rows.ok).toBe(true);
    if (!rows.ok) throw new Error("Tenant cancellation lookup failed");
    for (const id of organizationIds) {
      expect(rows.value.find(row => row.resource_id === id)).toMatchObject({
        resource_type: "organization", status: "cancelled", encrypted_payload: {}
      });
    }
    expect(rows.value.find(row => row.resource_id === workspaceId)?.status).toBe("pending");
    expect(rows.value.find(row => row.resource_id === otherTenantOrganizationId)?.status).toBe("pending");

    await expect(repository!.cancelForResource({ resourceType: "workspace", resourceId: workspaceId }))
      .resolves.toEqual({ ok: true, value: 1 });
    await expect(repository!.cancelForResource({ resourceType: "organization", resourceId: otherTenantOrganizationId }))
      .resolves.toEqual({ ok: true, value: 1 });
  });

  it("persists ciphertext only, claims atomically, fences stale leases and supports cancellation", async () => {
    const created = await persistence!.transaction(async session =>
      repository!.create(session, {
        tenantId,
        resourceType: "organization",
        resourceId: invitationId,
        expiresAt: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
        envelope
      })
    );
    expect(created.ok).toBe(true);
    if (!created.ok || !created.value.ok) throw new Error("Delivery intent creation failed");
    const intentId = created.value.value.id;

    const stored = await persistence!.query<{ encrypted_payload: unknown; status: string }>({
      text: 'SELECT "encrypted_payload", "status" FROM "invitation_delivery_intents" WHERE "id" = $1',
      values: [intentId]
    });
    expect(stored.ok).toBe(true);
    if (!stored.ok) throw new Error("Delivery intent lookup failed");
    const persistedEnvelope = typeof stored.value[0]?.encrypted_payload === "string"
      ? JSON.parse(stored.value[0].encrypted_payload as string)
      : stored.value[0]?.encrypted_payload;
    expect(persistedEnvelope).toEqual(envelope);
    expect(JSON.stringify(stored.value[0]?.encrypted_payload)).not.toContain("person@example.com");
    expect(stored.value[0]?.status).toBe("pending");
    const queuedHealth = await healthReader!.read();
    expect(queuedHealth.ok).toBe(true);
    if (!queuedHealth.ok) throw new Error("Delivery health query failed");
    expect(queuedHealth.value.pendingCount).toBeGreaterThan(0);
    expect(queuedHealth.value.readyPendingCount).toBeGreaterThan(0);

    const first = await repository!.claim({ limit: 100, leaseDurationMs: 60_000, maxAttempts: 8 });
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error("Initial delivery claim failed");
    const firstLease = first.value.find(item => item.id === intentId);
    expect(firstLease).toBeDefined();
    if (!firstLease) throw new Error("The new invitation intent was not claimed"); 
    await expect(repository!.isLeaseActive(intentId, firstLease.leaseToken)).resolves.toEqual({ ok: true, value: true });

    await persistence!.query({
      text: 'UPDATE "invitation_delivery_intents" SET "lease_expires_at" = clock_timestamp() - interval \'1 second\' WHERE "id" = $1',
      values: [intentId]
    });
    const expiredLeaseHealth = await healthReader!.read();
    expect(expiredLeaseHealth.ok).toBe(true);
    if (!expiredLeaseHealth.ok) throw new Error("Expired lease health query failed");
    expect(expiredLeaseHealth.value.expiredLeaseCount).toBeGreaterThan(0);

    const second = await repository!.claim({ limit: 100, leaseDurationMs: 60_000, maxAttempts: 8 });
    expect(second.ok).toBe(true);
    if (!second.ok) throw new Error("Lease recovery claim failed");
    const secondLease = second.value.find(item => item.id === intentId);
    expect(secondLease).toBeDefined();
    if (!secondLease) throw new Error("The expired invitation intent was not reclaimed");
    expect(secondLease.attempts).toBe(2);
    expect(secondLease.leaseToken).not.toBe(firstLease.leaseToken);
    await expect(repository!.isLeaseActive(intentId, firstLease.leaseToken)).resolves.toEqual({ ok: true, value: false });
    await expect(repository!.isLeaseActive(intentId, secondLease.leaseToken)).resolves.toEqual({ ok: true, value: true });
    await expect(repository!.renewLease(intentId, firstLease.leaseToken, 120_000)).resolves.toMatchObject({ ok: false, error: { code: "INVITATION_DELIVERY_LEASE_LOST" } });
    await expect(repository!.renewLease(intentId, secondLease.leaseToken, 120_000)).resolves.toEqual({ ok: true, value: undefined });
    const renewedLease = await persistence!.query<{ lease_expires_at: Date | string }>({ text: 'SELECT "lease_expires_at" FROM "invitation_delivery_intents" WHERE "id" = $1', values: [intentId] });
    expect(renewedLease.ok).toBe(true);
    if (!renewedLease.ok) throw new Error("Renewed lease lookup failed");
    const leaseExpiry = renewedLease.value[0]!.lease_expires_at;
    expect((leaseExpiry instanceof Date ? leaseExpiry : new Date(leaseExpiry)).getTime()).toBeGreaterThan(Date.now() + 100_000);

    await expect(repository!.markDelivered(intentId, firstLease.leaseToken))
      .resolves.toMatchObject({ ok: false, error: { code: "INVITATION_DELIVERY_LEASE_LOST" } });
    const exhaustedResourceId = randomUUID();
    const exhaustedCreated = await persistence!.transaction(session => repository!.create(session, {
      tenantId,
      resourceType: "organization",
      resourceId: exhaustedResourceId,
      expiresAt: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
      envelope
    }));
    expect(exhaustedCreated.ok).toBe(true);
    if (!exhaustedCreated.ok || !exhaustedCreated.value.ok) throw new Error("Exhausted intent creation failed");
    const exhaustedIntentId = exhaustedCreated.value.value.id;
    await persistence!.query({
      text: 'UPDATE "invitation_delivery_intents" SET "attempts" = 8, "available_at" = clock_timestamp() WHERE "id" = $1',
      values: [exhaustedIntentId]
    });
    await expect(repository!.claim({ limit: 1, leaseDurationMs: 60_000, maxAttempts: 8 })).resolves.toEqual({ ok: true, value: [] });
    const exhausted = await persistence!.query<{ status: string; last_error_code: string | null; encrypted_payload: unknown }>({ text: 'SELECT "status", "last_error_code", "encrypted_payload" FROM "invitation_delivery_intents" WHERE "id" = $1', values: [exhaustedIntentId] });
    expect(exhausted.ok).toBe(true);
    if (!exhausted.ok) throw new Error("Exhausted intent lookup failed");
    expect(exhausted.value[0]).toEqual({ status: "failed", last_error_code: "INVITATION_DELIVERY_ATTEMPTS_EXHAUSTED", encrypted_payload: {} });
    const exhaustedHealth = await healthReader!.read();
    expect(exhaustedHealth.ok).toBe(true);
    if (!exhaustedHealth.ok) throw new Error("Retry exhaustion health query failed");
    expect(exhaustedHealth.value.retryExhaustedCount).toBeGreaterThan(0);
    expect(exhaustedHealth.value.oldestFailedAgeMs).toBeGreaterThanOrEqual(0);

    const cancelForResource = repository!.cancelForResource;
    await expect(cancelForResource({
      resourceType: "organization",
      resourceId: invitationId
    })).resolves.toEqual({ ok: true, value: 1 });
    const cancelledIntent = await persistence!.query<{ status: string; encrypted_payload: unknown }>({
      text: 'SELECT "status", "encrypted_payload" FROM "invitation_delivery_intents" WHERE "id" = $1',
      values: [intentId]
    });
    expect(cancelledIntent.ok).toBe(true);
    if (!cancelledIntent.ok) throw new Error("Cancelled delivery intent lookup failed");
    expect(cancelledIntent.value[0]).toEqual({ status: "cancelled", encrypted_payload: {} });
    await expect(repository!.isLeaseActive(intentId, secondLease.leaseToken)).resolves.toEqual({ ok: true, value: false });
    const cancelledHealth = await healthReader!.read();
    expect(cancelledHealth.ok).toBe(true);
    if (!cancelledHealth.ok) throw new Error("Delivery health query failed");
    expect(cancelledHealth.value.cancelledCount).toBeGreaterThan(0);
    await expect(repository!.markDelivered(intentId, second.value[0]!.leaseToken))
      .resolves.toMatchObject({ ok: false, error: { code: "INVITATION_DELIVERY_LEASE_LOST" } });
  });
  it("releases an unstarted claim without consuming a delivery attempt", async () => {
    const resourceId = randomUUID();
    const created = await persistence!.transaction(session => repository!.create(session, {
      tenantId,
      resourceType: "organization",
      resourceId,
      expiresAt: "2099-01-01T00:00:00.000Z",
      envelope
    }));
    expect(created.ok).toBe(true);
    if (!created.ok || !created.value.ok) throw new Error("Release fixture creation failed");
    const id = created.value.value.id;
    const claimed = await repository!.claim({ limit: 100, leaseDurationMs: 60_000, maxAttempts: 8 });
    expect(claimed.ok).toBe(true);
    if (!claimed.ok) throw new Error("Release fixture claim failed");
    const intent = claimed.value.find(item => item.id === id);
    expect(intent).toBeDefined();
    if (!intent) throw new Error("Release fixture was not claimed");

    await expect(repository!.releaseLease(id, intent.leaseToken)).resolves.toEqual({ ok: true, value: undefined });
    const released = await persistence!.query<{ status: string; attempts: number; lease_token: string | null }>({
      text: 'SELECT "status", "attempts", "lease_token" FROM "invitation_delivery_intents" WHERE "id" = $1',
      values: [id]
    });
    expect(released.ok).toBe(true);
    if (!released.ok) throw new Error("Released intent lookup failed");
    expect(released.value[0]).toEqual({ status: "pending", attempts: 0, lease_token: null });

    const reclaimed = await repository!.claim({ limit: 100, leaseDurationMs: 60_000, maxAttempts: 8 });
    expect(reclaimed.ok).toBe(true);
    if (!reclaimed.ok) throw new Error("Released intent reclaim failed");
    expect(reclaimed.value.find(item => item.id === id)?.attempts).toBe(1);
  });

  it("persists round-robin tenant service order across successive single-item batches", async () => {
    const createdIds: string[] = [];
    for (const fairTenantId of fairnessTenantIds) {
      for (let index = 0; index < 3; index += 1) {
        const created = await persistence!.transaction(session => repository!.create(session, {
          tenantId: fairTenantId, resourceType: "organization", resourceId: randomUUID(),
          expiresAt: "2099-01-01T00:00:00.000Z", envelope
        }));
        expect(created.ok).toBe(true);
        if (!created.ok || !created.value.ok) throw new Error("Fairness intent creation failed");
        createdIds.push(created.value.value.id);
      }
    }
    await persistence!.query({
      text: 'UPDATE "invitation_delivery_intents" SET "available_at" = TIMESTAMPTZ \'2000-01-01T00:00:00Z\' WHERE "id" = ANY($1::uuid[])',
      values: [createdIds]
    });
    const firstRound: string[] = [];
    for (let turn = 0; turn < fairnessTenantIds.length; turn += 1) {
      const claimed = await repository!.claim({ limit: 1, leaseDurationMs: 60_000, maxAttempts: 8 });
      expect(claimed.ok).toBe(true);
      if (!claimed.ok) throw new Error("Fairness claim failed");
      expect(claimed.value).toHaveLength(1);
      firstRound.push(claimed.value[0]!.tenantId);
    }
    expect(new Set(firstRound)).toEqual(new Set(fairnessTenantIds));
    const next = await repository!.claim({ limit: 1, leaseDurationMs: 60_000, maxAttempts: 8 });
    expect(next.ok).toBe(true);
    if (!next.ok) throw new Error("Second fairness round failed");
    expect(next.value).toHaveLength(1);
    expect(next.value[0]!.tenantId).toBe(firstRound[0]);
    const schedulerRows = await persistence!.query<{ tenant_id: string; last_claimed_at: Date | string | null; last_claimed_order: string | number | null }>({
      text: 'SELECT "tenant_id", "last_claimed_at", "last_claimed_order" FROM "invitation_delivery_tenant_fairness" WHERE "tenant_id" = ANY($1::uuid[])',
      values: [fairnessTenantIds]
    });
    expect(schedulerRows.ok).toBe(true);
    if (!schedulerRows.ok) throw new Error("Fairness scheduler lookup failed");
    expect(schedulerRows.value).toHaveLength(fairnessTenantIds.length);
    expect(schedulerRows.value.every(row => row.last_claimed_at !== null && row.last_claimed_order !== null)).toBe(true);
    expect(new Set(schedulerRows.value.map(row => String(row.last_claimed_order))).size).toBe(fairnessTenantIds.length);
  });

  it("prunes inactive scheduler rows and safely serves concurrent workers", async () => {
    const orphanTenantId = randomUUID();
    await persistence!.query({
      text: 'UPDATE "invitation_delivery_intents" SET "status" = \'cancelled\', "encrypted_payload" = \'{}\'::jsonb, "lease_token" = NULL, "lease_expires_at" = NULL WHERE "tenant_id" = ANY($1::uuid[])',
      values: [fairnessTenantIds]
    });

    const activeCreated = await persistence!.transaction(session => repository!.create(session, {
      tenantId: retainedSchedulerTenantIds[0]!, resourceType: "organization", resourceId: randomUUID(),
      expiresAt: "2099-01-01T00:00:00.000Z", envelope
    }));
    expect(activeCreated.ok).toBe(true);
    if (!activeCreated.ok || !activeCreated.value.ok) throw new Error("Active-lease fixture creation failed");
    const activeClaim = await repository!.claim({ limit: 1, leaseDurationMs: 60_000, maxAttempts: 8 });
    expect(activeClaim.ok).toBe(true);
    if (!activeClaim.ok) throw new Error("Active-lease fixture claim failed");
    expect(activeClaim.value.some(item => item.tenantId === retainedSchedulerTenantIds[0])).toBe(true);

    const delayedCreated = await persistence!.transaction(session => repository!.create(session, {
      tenantId: retainedSchedulerTenantIds[1]!, resourceType: "organization", resourceId: randomUUID(),
      expiresAt: "2099-01-01T00:00:00.000Z", envelope
    }));
    expect(delayedCreated.ok).toBe(true);
    if (!delayedCreated.ok || !delayedCreated.value.ok) throw new Error("Delayed-retry fixture creation failed");
    await persistence!.query({
      text: 'UPDATE "invitation_delivery_intents" SET "available_at" = clock_timestamp() + interval \'1 hour\' WHERE "id" = $1',
      values: [delayedCreated.value.value.id]
    });
    await persistence!.query({
      text: 'INSERT INTO "invitation_delivery_tenant_fairness" ("tenant_id") VALUES ($1)',
      values: [retainedSchedulerTenantIds[1]]
    });
    await persistence!.query({
      text: 'INSERT INTO "invitation_delivery_tenant_fairness" ("tenant_id") VALUES ($1)',
      values: [orphanTenantId]
    });

    const cleanup = await repository!.claim({ limit: 1, leaseDurationMs: 60_000, maxAttempts: 8 });
    expect(cleanup.ok).toBe(true);
    const orphan = await persistence!.query<{ tenant_id: string }>({
      text: 'SELECT "tenant_id" FROM "invitation_delivery_tenant_fairness" WHERE "tenant_id" = $1',
      values: [orphanTenantId]
    });
    expect(orphan.ok).toBe(true);
    if (!orphan.ok) throw new Error("Orphan scheduler lookup failed");
    expect(orphan.value).toHaveLength(0);
    const retained = await persistence!.query<{ tenant_id: string }>({
      text: 'SELECT "tenant_id" FROM "invitation_delivery_tenant_fairness" WHERE "tenant_id" = ANY($1::uuid[])',
      values: [retainedSchedulerTenantIds]
    });
    expect(retained.ok).toBe(true);
    if (!retained.ok) throw new Error("Retained scheduler lookup failed");
    expect(new Set(retained.value.map(row => row.tenant_id))).toEqual(new Set(retainedSchedulerTenantIds));

    for (const fairTenantId of concurrentFairnessTenantIds) {
      for (let index = 0; index < 2; index += 1) {
        const created = await persistence!.transaction(session => repository!.create(session, {
          tenantId: fairTenantId,
          resourceType: "organization",
          resourceId: randomUUID(),
          expiresAt: "2099-01-01T00:00:00.000Z",
          envelope
        }));
        expect(created.ok).toBe(true);
        if (!created.ok || !created.value.ok) throw new Error("Concurrent fairness intent creation failed");
      }
    }
    await persistence!.query({
      text: 'UPDATE "invitation_delivery_intents" SET "available_at" = TIMESTAMPTZ \'2000-01-01T00:00:00Z\' WHERE "tenant_id" = ANY($1::uuid[])',
      values: [concurrentFairnessTenantIds]
    });

    const claims = await Promise.all(concurrentFairnessTenantIds.map(() =>
      repository!.claim({ limit: 1, leaseDurationMs: 60_000, maxAttempts: 8 })
    ));
    expect(claims.every(claim => claim.ok)).toBe(true);
    const claimedTenants = claims.map(claim => {
      if (!claim.ok) throw new Error("Concurrent delivery claim failed");
      expect(claim.value).toHaveLength(1);
      return claim.value[0]!.tenantId;
    });
    const claimedIds = claims.flatMap(claim => {
      if (!claim.ok) throw new Error("Concurrent delivery claim failed");
      return claim.value.map(item => item.id);
    });
    expect(new Set(claimedIds).size).toBe(claimedIds.length);
    expect(claimedTenants.length).toBe(concurrentFairnessTenantIds.length);

    const remaining = await persistence!.query<{ tenant_id: string; pending_count: number }>({
      text: 'SELECT "tenant_id", COUNT(*)::int AS "pending_count" FROM "invitation_delivery_intents" WHERE "tenant_id" = ANY($1::uuid[]) AND "status" = \'pending\' GROUP BY "tenant_id"',
      values: [concurrentFairnessTenantIds]
    });
    expect(remaining.ok).toBe(true);
    if (!remaining.ok) throw new Error("Concurrent queue lookup failed");
    expect(remaining.value.reduce((total, row) => total + row.pending_count, 0)).toBe(concurrentFairnessTenantIds.length);
    expect(remaining.value.every(row => row.pending_count > 0)).toBe(true);
  });

});
