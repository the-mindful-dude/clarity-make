import { describe, expect, it, vi } from "vitest";
import { failure, success } from "@repo/core/client";
import type { PersistencePort } from "@repo/core/client";
import { createPostgresLegacySecretEncryptionStorageInventory } from "../src/maintenance/legacy-secret-encryption-inventory.js";

describe("legacy secret-encryption storage inventory", () => {
  const row = {
    vault_record_count: "8",
    vault_legacy_ciphertext_count: "3",
    vault_versioned_envelope_count: "1",
    vault_prefixed_opaque_credential_count: "2",
    vault_unclassified_record_count: "3",
    deployment_secret_count: "5",
    deployment_legacy_ciphertext_count: "4",
    deployment_versioned_envelope_count: "2",
    deployment_unclassified_secret_count: "1"
  };

  it("reports both legacy database stores without pretending key IDs exist", async () => {
    const query = vi.fn(async (statement: { text: string; values: readonly unknown[] }) => {
      expect(statement.text).toContain('FROM "secrets"');
      expect(statement.text).toContain('FROM "deployed_workflows"');
      expect(statement.text).toContain("nrn_live_");
      expect(statement.text).toContain("legacy_ciphertext_count");
      expect(statement.text).toContain("versioned_envelope_count");
      expect(statement.values).toEqual([]);
      return success([row]);
    });
    const result = await createPostgresLegacySecretEncryptionStorageInventory({
      query
    } as unknown as PersistencePort).read();

    expect(result).toEqual(success({
      vaultRecordCount: 8,
      vaultLegacyCiphertextCount: 3,
      vaultVersionedEnvelopeCount: 1,
      vaultPrefixedOpaqueCredentialCount: 2,
      vaultUnclassifiedRecordCount: 3,
      deploymentSecretCount: 5,
      deploymentLegacyCiphertextCount: 4,
      deploymentVersionedEnvelopeCount: 2,
      deploymentUnclassifiedSecretCount: 1,
      legacyCiphertextReferenceCount: 7,
      unclassifiedSecretValueCount: 4,
      coverage: "known_legacy_database_stores_only",
      globalRetirementApproved: false
    }));
    expect(JSON.stringify(result)).not.toContain("ENCRYPTION_KEY");
  });

  it("fails closed when either storage aggregate is malformed", async () => {
    const malformed = {
      query: vi.fn(async () => success([{
        ...row,
        deployment_legacy_ciphertext_count: "1.5"
      }]))
    } as unknown as PersistencePort;
    await expect(createPostgresLegacySecretEncryptionStorageInventory(malformed).read())
      .resolves.toEqual(failure({
        code: "LEGACY_SECRET_ENCRYPTION_INVENTORY_UNAVAILABLE",
        message: "Legacy secret-storage inventory could not be completed.",
        retryable: true
      }));
  });

  it("normalizes database failures without leaking persistence details", async () => {
    const persistence = {
      query: vi.fn(async () => failure({
        code: "PRIVATE_DB_ERROR",
        message: "postgres://private-credential",
        retryable: true
      }))
    } as unknown as PersistencePort;
    const result = await createPostgresLegacySecretEncryptionStorageInventory(persistence).read();
    expect(result).toMatchObject({
      ok: false,
      error: { code: "LEGACY_SECRET_ENCRYPTION_INVENTORY_UNAVAILABLE" }
    });
    expect(JSON.stringify(result)).not.toContain("private-credential");
  });
});
