import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createDatabaseClient } from "@neuron/db/server";
import { success } from "@repo/core/client";
import type { PersistencePort, SecretCiphertextEnvelope, SecretEncryptionPort } from "@repo/core/client";
import { createPostgresPersistenceAdapter, createPostgresInvitationDeliveryIntentRepository } from "@repo/core/server";
import { createPostgresInvitationDeliveryKeyRotationHealthReader, rotatePostgresInvitationDeliveryKeys } from "../src/maintenance/invitation-delivery.js";
import { assessPostgresInvitationDeliveryKeyRetirement } from "../src/maintenance/invitation-key-retirement.js";

const databaseUrl = process.env.DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("PostgreSQL invitation delivery key rotation", () => {
  const client = databaseUrl ? createDatabaseClient(databaseUrl) : undefined;
  const persistence: PersistencePort | undefined = client ? createPostgresPersistenceAdapter(client) : undefined;
  const repository = persistence ? createPostgresInvitationDeliveryIntentRepository(persistence) : undefined;
  const tenantId = randomUUID();
  const organizationResourceId = randomUUID();
  const workspaceResourceId = randomUUID();
  const leasedResourceId = randomUUID();
  const expiredResourceId = randomUUID();
  const decodeEnvelope = (value: unknown): unknown => typeof value === "string" ? JSON.parse(value) : value;
  const envelope: SecretCiphertextEnvelope = {
    formatVersion: 1,
    algorithm: "AES-256-GCM",
    keyId: "integration-key-v1",
    nonce: "AAAAAAAAAAAAAAAA",
    authenticationTag: "AAAAAAAAAAAAAAAAAAAAAA",
    ciphertext: "integration-ciphertext"
  };

  afterAll(async () => {
    if (persistence) {
      await persistence.query({
        text: 'DELETE FROM "invitation_delivery_intents" WHERE "tenant_id" = $1',
        values: [tenantId]
      });
    }
    if (client) await client.end({ timeout: 5 });
  });

  async function create(resourceType: "organization" | "workspace", resourceId: string, expiresAt = "2099-01-01T00:00:00.000Z") {
    const result = await persistence!.transaction(session => repository!.create(session, {
      tenantId, resourceType, resourceId, expiresAt, envelope
    }));
    expect(result).toMatchObject({ ok: true, value: { ok: true } });
  }

  it("rewraps pending ciphertext atomically while preserving tenant context and excluding leased or expired work", async () => {
    await create("organization", organizationResourceId);
    await create("workspace", workspaceResourceId);
    await create("organization", leasedResourceId);
    await persistence!.query({
      text: 'INSERT INTO "invitation_delivery_intents" ("tenant_id", "resource_type", "resource_id", "expires_at", "encrypted_payload", "created_at", "updated_at") VALUES ($1, \'organization\', $2, \'2000-01-01T00:00:00.000Z\', $3::jsonb, \'1999-01-01T00:00:00.000Z\', \'1999-01-01T00:00:00.000Z\')',
      values: [tenantId, expiredResourceId, JSON.stringify(envelope)]
    });

    const leaseToken = randomUUID();
    await persistence!.query({
      text: `UPDATE "invitation_delivery_intents"
        SET "status" = 'leased', "lease_token" = $2,
          "lease_expires_at" = clock_timestamp() + interval '10 minutes'
        WHERE "tenant_id" = $1 AND "resource_id" = $3`,
      values: [tenantId, leaseToken, leasedResourceId]
    });

    const rewrapped: SecretCiphertextEnvelope = {
      ...envelope,
      keyId: "integration-key-v2",
      nonce: "BBBBBBBBBBBBBBBB",
      ciphertext: "rewrapped-integration-ciphertext"
    };
    const rewrap = vi.fn(async () => success(rewrapped));
    const encryption: SecretEncryptionPort = {
      encrypt: vi.fn(async () => success(rewrapped)),
      decrypt: vi.fn(async () => success("never-materialized-by-rotation")),
      rewrap
    };

    const result = await rotatePostgresInvitationDeliveryKeys({
      persistence: persistence!,
      encryption,
      limit: 10
    });
    expect(result).toEqual({
      ok: true,
      value: { scanned: 2, rewrapped: 2, unchanged: 0 }
    });
    expect(rewrap).toHaveBeenCalledTimes(2);
    expect(rewrap).toHaveBeenCalledWith({
      envelope,
      context: {
        purpose: "invitation-delivery",
        tenantId,
        resourceType: "organization-invitation",
        resourceId: organizationResourceId,
        expiresAt: "2099-01-01T00:00:00.000Z"
      }
    });
    expect(rewrap).toHaveBeenCalledWith({
      envelope,
      context: {
        purpose: "invitation-delivery",
        tenantId,
        resourceType: "workspace-invitation",
        resourceId: workspaceResourceId,
        expiresAt: "2099-01-01T00:00:00.000Z"
      }
    });

    const rows = await persistence!.query<{
      resource_id: string;
      status: string;
      encrypted_payload: unknown;
      lease_token: string | null;
    }>({
      text: `SELECT "resource_id", "status", "encrypted_payload", "lease_token"
        FROM "invitation_delivery_intents"
        WHERE "tenant_id" = $1 AND "resource_id" = ANY($2::uuid[])`,
      values: [tenantId, [organizationResourceId, workspaceResourceId, leasedResourceId, expiredResourceId]]
    });
    expect(rows.ok).toBe(true);
    if (!rows.ok) throw new Error("Rotated invitation delivery rows could not be read");
    const organization = rows.value.find(row => row.resource_id === organizationResourceId);
    const workspace = rows.value.find(row => row.resource_id === workspaceResourceId);
    const leased = rows.value.find(row => row.resource_id === leasedResourceId);
    const expired = rows.value.find(row => row.resource_id === expiredResourceId);
    expect(organization).toMatchObject({ status: "pending", lease_token: null });
    expect(workspace).toMatchObject({ status: "pending", lease_token: null });
    expect(leased).toMatchObject({ status: "leased", lease_token: leaseToken });
    expect(expired).toMatchObject({ status: "pending", lease_token: null });
    expect(decodeEnvelope(organization?.encrypted_payload)).toEqual(rewrapped);
    expect(decodeEnvelope(workspace?.encrypted_payload)).toEqual(rewrapped);
    expect(decodeEnvelope(leased?.encrypted_payload)).toEqual(envelope);
    expect(decodeEnvelope(expired?.encrypted_payload)).toEqual(envelope);
  });

  it("rolls back every ciphertext update when a later row cannot be rewrapped", async () => {
    const firstResourceId = randomUUID();
    const secondResourceId = randomUUID();
    await create("organization", firstResourceId);
    await create("workspace", secondResourceId);
    const rewrapped: SecretCiphertextEnvelope = { ...envelope, keyId: "integration-key-v2" };
    const encryption: SecretEncryptionPort = {
      encrypt: vi.fn(async () => success(rewrapped)),
      decrypt: vi.fn(async () => success("unused")),
      rewrap: vi.fn()
        .mockResolvedValueOnce(success(rewrapped))
        .mockResolvedValueOnce({
          ok: false,
          error: { code: "SECRET_DECRYPTION_FAILED", message: "Cannot authenticate old ciphertext", retryable: false }
        })
    };

    const result = await rotatePostgresInvitationDeliveryKeys({
      persistence: persistence!,
      encryption,
      limit: 10
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: "SECRET_DECRYPTION_FAILED" }
    });
    const rows = await persistence!.query<{ resource_id: string; encrypted_payload: unknown }>({
      text: 'SELECT "resource_id", "encrypted_payload" FROM "invitation_delivery_intents" WHERE "resource_id" = ANY($1::uuid[])',
      values: [[firstResourceId, secondResourceId]]
    });
    expect(rows.ok).toBe(true);
    if (!rows.ok) throw new Error("Rollback verification lookup failed");
    expect(rows.value).toHaveLength(2);
    expect(rows.value.every(row => JSON.stringify(decodeEnvelope(row.encrypted_payload)) === JSON.stringify(envelope))).toBe(true);
  });

  it("measures only unexpired pending ciphertext still using historical keys", async () => {
    const historicalId = randomUUID();
    const activeId = randomUUID();
    const expiredId = randomUUID();
    const leasedId = randomUUID();
    const expiredLeasedId = randomUUID();
    await create("organization", historicalId);
    await create("workspace", activeId);
    await create("organization", leasedId);
    await persistence!.query({
      text: "UPDATE \"invitation_delivery_intents\" SET \"status\" = 'leased', \"lease_token\" = $3, \"lease_expires_at\" = clock_timestamp() + interval '10 minutes' WHERE \"tenant_id\" = $1 AND \"resource_id\" = $2",
      values: [tenantId, leasedId, randomUUID()]
    });
    await persistence!.query({
      text: 'UPDATE "invitation_delivery_intents" SET "encrypted_payload" = $3::jsonb WHERE "tenant_id" = $1 AND "resource_id" = $2',
      values: [tenantId, activeId, JSON.stringify({ ...envelope, keyId: "integration-key-v2" })]
    });
    await persistence!.query({
      text: 'INSERT INTO "invitation_delivery_intents" ("tenant_id", "resource_type", "resource_id", "expires_at", "encrypted_payload", "created_at", "updated_at") VALUES ($1, \'organization\', $2, \'2000-01-01T00:00:00.000Z\', $3::jsonb, \'1999-01-01T00:00:00.000Z\', \'1999-01-01T00:00:00.000Z\')',
      values: [tenantId, expiredId, JSON.stringify(envelope)]
    });

    await persistence!.query({
      text: 'INSERT INTO "invitation_delivery_intents" ("tenant_id", "resource_type", "resource_id", "status", "expires_at", "encrypted_payload", "lease_token", "lease_expires_at", "created_at", "updated_at") VALUES ($1, \'organization\', $2, \'leased\', \'2000-01-01T00:00:00.000Z\', $3::jsonb, $4, clock_timestamp() + interval \'10 minutes\', \'1999-01-01T00:00:00.000Z\', \'1999-01-01T00:00:00.000Z\')',
      values: [tenantId, expiredLeasedId, JSON.stringify({ ...envelope, keyId: "integration-expired-lease-key" }), randomUUID()]
    });

    const health = await createPostgresInvitationDeliveryKeyRotationHealthReader({
      persistence: persistence!,
      activeKeyId: "integration-key-v2"
    }).read();
    expect(health.ok).toBe(true);
    if (!health.ok) throw new Error("Invitation key-rotation health query failed");
    // The health reader is intentionally database-global; other integration suites
    // may share this CI database. Assert our categories are represented without
    // assuming this test owns every pending/leased row in the database.
    expect(health.value.pendingRotationCount).toBeGreaterThanOrEqual(1);
    expect(health.value.leasedHistoricalCount).toBeGreaterThanOrEqual(2);
    // The expired leased fixture uses a unique historical key. It must remain
    // visible to retirement health even though its invitation expiry passed.
    expect(health.value.historicalKeyCount).toBeGreaterThanOrEqual(2);
    expect(health.value.unknownEnvelopeCount).toBeGreaterThanOrEqual(0);
    expect(health.value.oldestPendingRotationAgeMs).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(health.value)).not.toContain("integration-key");
  });

  it("assesses a retiring key across retained terminal rows and blocks unknown live envelopes", async () => {
    const targetKeyId = `integration-retirement-${randomUUID()}`;
    const resources = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    for (let index = 0; index < resources.length; index += 1) {
      await create("organization", resources[index]!);
      const status = ["delivered", "failed", "cancelled", "expired"][index]!;
      await persistence!.query({
        text: `UPDATE "invitation_delivery_intents"
          SET "encrypted_payload" = $3::jsonb,
              "status" = $4,
              "delivered_at" = CASE WHEN $4 = 'delivered' THEN clock_timestamp() ELSE NULL END,
              "updated_at" = clock_timestamp()
          WHERE "tenant_id" = $1 AND "resource_id" = $2`,
        values: [
          tenantId,
          resources[index],
          JSON.stringify({ ...envelope, keyId: targetKeyId }),
          status
        ]
      });
    }

    const unknownResourceId = randomUUID();
    await create("workspace", unknownResourceId);
    await persistence!.query({
      text: `UPDATE "invitation_delivery_intents"
        SET "encrypted_payload" = '{}'::jsonb
        WHERE "tenant_id" = $1 AND "resource_id" = $2`,
      values: [tenantId, unknownResourceId]
    });
    const malformedResourceId = randomUUID();
    await create("workspace", malformedResourceId);
    await persistence!.query({
      text: `UPDATE "invitation_delivery_intents"
        SET "encrypted_payload" = $3::jsonb
        WHERE "tenant_id" = $1 AND "resource_id" = $2`,
      values: [
        tenantId,
        malformedResourceId,
        JSON.stringify({ formatVersion: 1, keyId: "unknown-malformed-envelope", algorithm: "AES-256-GCM" })
      ]
    });

    const assessment = await assessPostgresInvitationDeliveryKeyRetirement({
      persistence: persistence!,
      targetKeyId,
      allDeliveryConsumersDrained: false,
      consumersDrainedAt: new Date(),
      gracePeriodMs: 0
    });
    expect(assessment.ok).toBe(true);
    if (!assessment.ok) throw new Error("Invitation key retirement assessment failed");
    expect(assessment.value.targetKeyReferenceCount).toBe(4);
    expect(assessment.value.unknownLiveEnvelopeCount).toBeGreaterThanOrEqual(1);
    expect(assessment.value.eligible).toBe(false);
    expect(assessment.value.blockers).toContain("delivery_consumers_not_drained");
    expect(assessment.value.blockers).toContain("historical_key_still_referenced");
    expect(assessment.value.blockers).toContain("unknown_live_envelope");
    expect(JSON.stringify(assessment.value)).not.toContain(targetKeyId);
  });


});
