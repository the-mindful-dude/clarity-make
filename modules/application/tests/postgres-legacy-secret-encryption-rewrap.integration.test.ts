import { createCipheriv, randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabaseClient } from "@neuron/db/server";
import { success, type PersistencePort } from "@repo/core/client";
import type { SecretEncryptionKeyProvider } from "@repo/core/server";
import {
  createNodeLegacySecretDecryptor,
  createNodeSecretEncryptionAdapter,
  createPostgresPersistenceAdapter
} from "@repo/core/server";
import { createPostgresLegacySecretEncryptionRewrapper } from "../src/maintenance/legacy-secret-encryption-rewrap.js";
import { createPostgresLegacySecretEncryptionStorageInventory } from "../src/maintenance/legacy-secret-encryption-inventory.js";
import { createLegacyVaultSecretEncryptionContext, createLegacyWorkflowDeploymentSecretEncryptionContext } from "../src/maintenance/legacy-secret-encryption-context.js";

const databaseUrl = process.env.DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("PostgreSQL legacy credential rewrap", () => {
  const client = databaseUrl ? createDatabaseClient(databaseUrl) : undefined;
  const persistence: PersistencePort | undefined = client
    ? createPostgresPersistenceAdapter(client)
    : undefined;
  const userId = randomUUID();
  const secretId = randomUUID();
  const organizationId = randomUUID();
  const workspaceId = randomUUID();
  const workflowId = randomUUID();
  const deploymentId = randomUUID();
  const legacyKey = randomBytes(32);
  const versionedKey = randomBytes(32);

  function legacyEncrypt(plaintext: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", legacyKey, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    return [iv.toString("hex"), cipher.getAuthTag().toString("hex"), ciphertext.toString("hex")].join(":");
  }

  async function query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values: readonly unknown[] = []
  ): Promise<readonly T[]> {
    const result = await persistence!.query<T>({text, values});
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  }

  beforeAll(async () => {
    await query('INSERT INTO "auth"."users" ("id") VALUES ($1)', [userId]);
    const organizationSetup = await persistence!.transaction(async session => {
      await session.query({
        text: 'INSERT INTO "organizations" ("id", "name", "created_by") VALUES ($1, $2, $3)',
        values: [organizationId, "rewrap-integration-org", userId]
      });
      await session.query({
        text: 'INSERT INTO "organization_memberships" ("organization_id", "user_id", "role") VALUES ($1, $2, $3)',
        values: [organizationId, userId, "owner"]
      });
    });
    if (!organizationSetup.ok) throw new Error("Credential rewrap Organization fixture setup failed.");
    await query(
      'INSERT INTO "workspaces" ("id", "organization_id", "name", "user_id", "is_personal") VALUES ($1, $2, $3, $4, false)',
      [workspaceId, organizationId, "rewrap-integration-workspace", userId]
    );
    await query(
      'INSERT INTO "workflows" ("id", "user_id", "workspace_id", "name") VALUES ($1, $2, $3, $4)',
      [workflowId, userId, workspaceId, "rewrap-integration-workflow"]
    );
    await query(
      'INSERT INTO "deployed_workflows" ("id", "workflow_id", "user_id", "name", "nodes", "edges", "secret_key", "private", "created_at") VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, true, $8)',
      [deploymentId, workflowId, userId, "rewrap-integration-deployment", "[]", "[]", legacyEncrypt("integration-deployment-secret"), "1900-01-01T00:00:00.000Z"]
    );
    await query(
      'INSERT INTO "secrets" ("id", "name", "content", "user_id", "iv", "tag", "created_at") VALUES ($1, $2, $3, $4, \'\', \'\', $5)',
      [secretId, "rewrap-integration", legacyEncrypt("integration-vault-secret"), userId, "1900-01-01T00:00:00.000Z"]
    );
  });

  afterAll(async () => {
    try {
      if (persistence) {
        const cleanup = await persistence.transaction(async session => {
          await session.query({ text: 'DELETE FROM "deployed_workflows" WHERE "id" = $1', values: [deploymentId] });
          await session.query({ text: 'DELETE FROM "secrets" WHERE "id" = $1', values: [secretId] });
          await session.query({ text: 'DELETE FROM "workflows" WHERE "id" = $1', values: [workflowId] });
          await session.query({ text: 'DELETE FROM "workspaces" WHERE "id" = $1', values: [workspaceId] });
          // Delete the Organization in the same transaction so its deferred
          // owner-membership invariant observes the cascade, not an ownerless row.
          await session.query({ text: 'DELETE FROM "organizations" WHERE "id" = $1', values: [organizationId] });
          await session.query({ text: 'DELETE FROM "auth"."users" WHERE "id" = $1', values: [userId] });
        });
        if (!cleanup.ok) throw new Error("Credential rewrap fixture cleanup failed.");
      }
    } finally {
      legacyKey.fill(0);
      versionedKey.fill(0);
      if (client) await client.end({timeout:5});
    }
  });

  it("rewraps a real vault row, verifies the v1 envelope, and updates inventory classification", async () => {
    const keyProvider: SecretEncryptionKeyProvider = {
      async getActiveKey() {
        return {keyId:"integration-v1",material:new Uint8Array(versionedKey)};
      },
      async getKey(keyId) {
        return keyId === "integration-v1" ? new Uint8Array(versionedKey) : null;
      }
    };
    const encryption = createNodeSecretEncryptionAdapter(keyProvider);
    const legacy = createNodeLegacySecretDecryptor({
      async getLegacyKey() { return new Uint8Array(legacyKey); }
    });
    const inventoryBefore = await createPostgresLegacySecretEncryptionStorageInventory(persistence!).read();
    expect(inventoryBefore.ok).toBe(true);
    if (!inventoryBefore.ok) throw new Error("Pre-migration inventory failed");

    const rewrapper = createPostgresLegacySecretEncryptionRewrapper({
      persistence:persistence!,
      encryption,
      legacy,
      batchSize:4
    });

    const migrated = await rewrapper.runBatch();
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) throw new Error("Credential rewrap failed");
    expect(migrated.value).toMatchObject({
      vaultScanned:1,
      vaultMigrated:1,
      deploymentScanned:1,
      deploymentMigrated:1,
      skippedConcurrentUpdates:0
    });
    expect(migrated.value.remainingLegacyCiphertext).toBe(
      inventoryBefore.value.legacyCiphertextReferenceCount - 2
    );

    const rows = await query<{content:string}>(
      'SELECT "content" FROM "secrets" WHERE "id" = $1',
      [secretId]
    );
    expect(rows).toHaveLength(1);
    const envelope = JSON.parse(rows[0]!.content);
    expect(envelope).toMatchObject({formatVersion:1,algorithm:"AES-256-GCM",keyId:"integration-v1"});
    const decrypted = await encryption.decrypt({
      envelope,
      context:createLegacyVaultSecretEncryptionContext(userId,secretId)
    });
    expect(decrypted).toEqual(success("integration-vault-secret"));

    const deploymentRows = await query<{secret_key:string}>(
      'SELECT "secret_key" FROM "deployed_workflows" WHERE "id" = $1',
      [deploymentId]
    );
    expect(deploymentRows).toHaveLength(1);
    const deploymentEnvelope = JSON.parse(deploymentRows[0]!.secret_key);
    expect(deploymentEnvelope).toMatchObject({formatVersion:1,algorithm:"AES-256-GCM",keyId:"integration-v1"});
    const deploymentDecrypted = await encryption.decrypt({
      envelope: deploymentEnvelope,
      context: createLegacyWorkflowDeploymentSecretEncryptionContext(userId,deploymentId)
    });
    expect(deploymentDecrypted).toEqual(success("integration-deployment-secret"));

    const inventory = await createPostgresLegacySecretEncryptionStorageInventory(persistence!).read();
    expect(inventory.ok).toBe(true);
    if (!inventory.ok) throw new Error("Post-migration inventory failed");
    expect(inventory.value.vaultVersionedEnvelopeCount).toBe(
      inventoryBefore.value.vaultVersionedEnvelopeCount + 1
    );
    expect(inventory.value.vaultLegacyCiphertextCount).toBe(
      inventoryBefore.value.vaultLegacyCiphertextCount - 1
    );
    expect(inventory.value.vaultUnclassifiedRecordCount).toBe(
      inventoryBefore.value.vaultUnclassifiedRecordCount
    );
    expect(inventory.value.deploymentVersionedEnvelopeCount).toBe(
      inventoryBefore.value.deploymentVersionedEnvelopeCount + 1
    );
    expect(inventory.value.deploymentLegacyCiphertextCount).toBe(
      inventoryBefore.value.deploymentLegacyCiphertextCount - 1
    );
    expect(inventory.value.deploymentUnclassifiedSecretCount).toBe(
      inventoryBefore.value.deploymentUnclassifiedSecretCount
    );
  });
});
