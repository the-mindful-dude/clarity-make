import { afterAll, describe, expect, it } from "vitest";
import { createDatabaseClient } from "@neuron/db/server";
import { createPostgresPersistenceAdapter } from "@repo/core/server";
import { createPostgresLegacySecretEncryptionStorageInventory } from "../src/maintenance/legacy-secret-encryption-inventory.js";

const databaseUrl = process.env.DATABASE_URL;
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("PostgreSQL legacy secret-encryption storage inventory", () => {
  const client = databaseUrl ? createDatabaseClient(databaseUrl) : undefined;
  const persistence = client ? createPostgresPersistenceAdapter(client) : undefined;

  afterAll(async () => {
    if (client) await client.end({ timeout: 5 });
  });

  it("queries both deployed legacy secret stores and never authorizes global key retirement", async () => {
    const result = await createPostgresLegacySecretEncryptionStorageInventory(persistence!).read();
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Legacy secret-storage inventory query failed");
    expect(result.value).toMatchObject({
      coverage: "known_legacy_database_stores_only",
      globalRetirementApproved: false
    });
    for (const value of Object.values(result.value)) {
      if (typeof value === "number") expect(Number.isSafeInteger(value) && value >= 0).toBe(true);
    }
    expect(result.value.legacyCiphertextReferenceCount).toBe(
      result.value.vaultLegacyCiphertextCount + result.value.deploymentLegacyCiphertextCount
    );
    expect(result.value.unclassifiedSecretValueCount).toBe(
      result.value.vaultUnclassifiedRecordCount + result.value.deploymentUnclassifiedSecretCount
    );
  });
});
