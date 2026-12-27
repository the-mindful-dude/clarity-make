import { createCipheriv, randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabaseClient } from "@neuron/db/server";
import { success } from "@repo/core/client";
import type { PersistencePort } from "@repo/core/client";
import type { SecretEncryptionKeyProvider } from "@repo/core/server";
import {
  createNodeLegacySecretDecryptor,
  createNodeSecretEncryptionAdapter,
  createPostgresPersistenceAdapter
} from "@repo/core/server";
import { createPostgresLegacySecretEncryptionRewrapper } from "../src/maintenance/legacy-secret-encryption-rewrap.js";
import { createPostgresLegacySecretEncryptionStorageInventory } from "../src/maintenance/legacy-secret-encryption-inventory.js";
import { createLegacyVaultSecretEncryptionContext } from "../src/maintenance/legacy-secret-encryption-context.js";

const databaseUrl = process.env.DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("PostgreSQL legacy credential rewrap", () => {
  const client = databaseUrl ? createDatabaseClient(databaseUrl) : undefined;
  const persistence: PersistencePort | undefined = client
    ? createPostgresPersistenceAdapter(client)
    : undefined;
  const userId = randomUUID();
  const secretId = randomUUID();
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
    await query(
      'INSERT INTO "secrets" ("id", "name", "content", "user_id", "iv", "tag") VALUES ($1, $2, $3, $4, \'\', \'\')',
      [secretId, "rewrap-integration", legacyEncrypt("integration-vault-secret"), userId]
    );
  });

  afterAll(async () => {
    try {
      if (persistence) {
        await query('DELETE FROM "secrets" WHERE "id" = $1', [secretId]);
        await query('DELETE FROM "auth"."users" WHERE "id" = $1', [userId]);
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
      vaultFailed:0,
      deploymentScanned:0,
      deploymentMigrated:0,
      deploymentFailed:0,
      skippedConcurrentUpdates:0
    });
    expect(migrated.value.remainingLegacyCiphertext).toBe(
      inventoryBefore.value.legacyCiphertextReferenceCount - 1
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
  });
});
