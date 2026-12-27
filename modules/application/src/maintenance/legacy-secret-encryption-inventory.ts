import { failure, success } from "@repo/core/client";
import type { PersistencePort, Result } from "@repo/core/client";

interface LegacySecretInventoryRow extends Record<string, unknown> {
  vault_record_count: unknown;
  vault_legacy_ciphertext_count: unknown;
  vault_versioned_envelope_count: unknown;
  vault_prefixed_opaque_credential_count: unknown;
  vault_unclassified_record_count: unknown;
  deployment_secret_count: unknown;
  deployment_legacy_ciphertext_count: unknown;
  deployment_versioned_envelope_count: unknown;
  deployment_unclassified_secret_count: unknown;
}

export interface LegacySecretEncryptionStorageInventory {
  /** All non-empty values stored in the legacy user vault table. */
  readonly vaultRecordCount: number;
  /** Values matching the legacy iv:tag:hex-ciphertext format. */
  readonly vaultLegacyCiphertextCount: number;
  /** Persisted v1 AES-256-GCM envelopes readable by the dual-format runtime. */
  readonly vaultVersionedEnvelopeCount: number;
  /** Values using the legacy nrn_live_ prefix; not assumed to be encrypted. */
  readonly vaultPrefixedOpaqueCredentialCount: number;
  /** Vault values whose storage format cannot be classified safely. */
  readonly vaultUnclassifiedRecordCount: number;
  /** Non-empty workflow deployment secret_key values. */
  readonly deploymentSecretCount: number;
  /** Deployment values matching the legacy iv:tag:hex-ciphertext format. */
  readonly deploymentLegacyCiphertextCount: number;
  /** Persisted v1 AES-256-GCM deployment envelopes. */
  readonly deploymentVersionedEnvelopeCount: number;
  /** Deployment values whose storage format cannot be classified safely. */
  readonly deploymentUnclassifiedSecretCount: number;
  /** Record count, not a count of distinct encryption keys. */
  readonly legacyCiphertextReferenceCount: number;
  /** Unknown or opaque values that require manual classification. */
  readonly unclassifiedSecretValueCount: number;
  /** This reader covers known legacy database stores only, never backups or external copies. */
  readonly coverage: "known_legacy_database_stores_only";
  /** An inventory is evidence, not an authorization to destroy key material. */
  readonly globalRetirementApproved: false;
}

const INVENTORY_UNAVAILABLE = {
  code: "LEGACY_SECRET_ENCRYPTION_INVENTORY_UNAVAILABLE",
  message: "Legacy secret-storage inventory could not be completed.",
  retryable: true
} as const;

function safeCount(value: unknown): number | undefined {
  const parsed = typeof value === "number" || typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

/**
 * Inventories the two database-backed consumers of the legacy ENCRYPTION_KEY
 * helper: user vault values and deployed workflow credentials. Legacy values
 * contain no key identifier, so matching ciphertext cannot be attributed to a
 * particular key version. The reader deliberately never approves retirement.
 */
export function createPostgresLegacySecretEncryptionStorageInventory(
  persistence: PersistencePort
): { read(): Promise<Result<LegacySecretEncryptionStorageInventory>> } {
  return {
    async read() {
      try {
        const result = await persistence.query<LegacySecretInventoryRow>({
          text: `WITH "vault" AS (
            SELECT
              COUNT(*) FILTER (WHERE "content" <> '') AS "record_count",
              COUNT(*) FILTER (
                WHERE "content" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "legacy_ciphertext_count",
              COUNT(*) FILTER (
                WHERE left("content", 9) = 'nrn_live_'
              ) AS "prefixed_opaque_credential_count",
              COUNT(*) FILTER (
                WHERE "content" ~ '^\\{"formatVersion":1,"algorithm":"AES-256-GCM","keyId":"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}","nonce":"[A-Za-z0-9_-]{16}","authenticationTag":"[A-Za-z0-9_-]{22}","ciphertext":"[A-Za-z0-9_-]*"\\}
            FROM "secrets"
          ), "deployments" AS (
            SELECT
              COUNT(*) FILTER (WHERE "secret_key" IS NOT NULL AND BTRIM("secret_key") <> '') AS "secret_count",
              COUNT(*) FILTER (
                WHERE "secret_key" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."versioned_envelope_count"::text AS "vault_versioned_envelope_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."versioned_envelope_count"::text AS "deployment_versioned_envelope_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultVersionedEnvelopeCount: safeCount(row.vault_versioned_envelope_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentVersionedEnvelopeCount: safeCount(row.deployment_versioned_envelope_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultVersionedEnvelopeCount: values.vaultVersionedEnvelopeCount!,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentVersionedEnvelopeCount: values.deploymentVersionedEnvelopeCount!,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

              ) AS "versioned_envelope_count",
              COUNT(*) FILTER (
                WHERE "content" <> ''
                  AND "content" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*
            FROM "secrets"
          ), "deployments" AS (
            SELECT
              COUNT(*) FILTER (WHERE "secret_key" IS NOT NULL AND BTRIM("secret_key") <> '') AS "secret_count",
              COUNT(*) FILTER (
                WHERE "secret_key" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "legacy_ciphertext_count",
              COUNT(*) FILTER (
                WHERE "secret_key" IS NOT NULL
                  AND BTRIM("secret_key") <> ''
                  AND "secret_key" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "unclassified_secret_count"
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

                  AND "content" !~ '^\\{"formatVersion":1,"algorithm":"AES-256-GCM","keyId":"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}","nonce":"[A-Za-z0-9_-]{16}","authenticationTag":"[A-Za-z0-9_-]{22}","ciphertext":"[A-Za-z0-9_-]*"\\}
            FROM "secrets"
          ), "deployments" AS (
            SELECT
              COUNT(*) FILTER (WHERE "secret_key" IS NOT NULL AND BTRIM("secret_key") <> '') AS "secret_count",
              COUNT(*) FILTER (
                WHERE "secret_key" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "legacy_ciphertext_count",
              COUNT(*) FILTER (
                WHERE "secret_key" IS NOT NULL
                  AND BTRIM("secret_key") <> ''
                  AND "secret_key" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "unclassified_secret_count"
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

                  AND left("content", 9) <> 'nrn_live_'
              ) AS "unclassified_record_count"
            FROM "secrets"
          ), "deployments" AS (
            SELECT
              COUNT(*) FILTER (WHERE "secret_key" IS NOT NULL AND BTRIM("secret_key") <> '') AS "secret_count",
              COUNT(*) FILTER (
                WHERE "secret_key" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "legacy_ciphertext_count",
              COUNT(*) FILTER (
                WHERE "secret_key" IS NOT NULL
                  AND BTRIM("secret_key") <> ''
                  AND "secret_key" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "unclassified_secret_count"
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

              ) AS "legacy_ciphertext_count",
              COUNT(*) FILTER (
                WHERE "secret_key" ~ '^\\{"formatVersion":1,"algorithm":"AES-256-GCM","keyId":"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}","nonce":"[A-Za-z0-9_-]{16}","authenticationTag":"[A-Za-z0-9_-]{22}","ciphertext":"[A-Za-z0-9_-]*"\\}
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

              ) AS "versioned_envelope_count",
              COUNT(*) FILTER (
                WHERE "content" <> ''
                  AND "content" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*
            FROM "secrets"
          ), "deployments" AS (
            SELECT
              COUNT(*) FILTER (WHERE "secret_key" IS NOT NULL AND BTRIM("secret_key") <> '') AS "secret_count",
              COUNT(*) FILTER (
                WHERE "secret_key" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "legacy_ciphertext_count",
              COUNT(*) FILTER (
                WHERE "secret_key" IS NOT NULL
                  AND BTRIM("secret_key") <> ''
                  AND "secret_key" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "unclassified_secret_count"
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

                  AND "content" !~ '^\\{"formatVersion":1,"algorithm":"AES-256-GCM","keyId":"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}","nonce":"[A-Za-z0-9_-]{16}","authenticationTag":"[A-Za-z0-9_-]{22}","ciphertext":"[A-Za-z0-9_-]*"\\}
            FROM "secrets"
          ), "deployments" AS (
            SELECT
              COUNT(*) FILTER (WHERE "secret_key" IS NOT NULL AND BTRIM("secret_key") <> '') AS "secret_count",
              COUNT(*) FILTER (
                WHERE "secret_key" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "legacy_ciphertext_count",
              COUNT(*) FILTER (
                WHERE "secret_key" IS NOT NULL
                  AND BTRIM("secret_key") <> ''
                  AND "secret_key" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "unclassified_secret_count"
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

                  AND left("content", 9) <> 'nrn_live_'
              ) AS "unclassified_record_count"
            FROM "secrets"
          ), "deployments" AS (
            SELECT
              COUNT(*) FILTER (WHERE "secret_key" IS NOT NULL AND BTRIM("secret_key") <> '') AS "secret_count",
              COUNT(*) FILTER (
                WHERE "secret_key" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "legacy_ciphertext_count",
              COUNT(*) FILTER (
                WHERE "secret_key" IS NOT NULL
                  AND BTRIM("secret_key") <> ''
                  AND "secret_key" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "unclassified_secret_count"
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

              ) AS "versioned_envelope_count",
              COUNT(*) FILTER (
                WHERE "secret_key" IS NOT NULL
                  AND BTRIM("secret_key") <> ''
                  AND "secret_key" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

              ) AS "versioned_envelope_count",
              COUNT(*) FILTER (
                WHERE "content" <> ''
                  AND "content" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*
            FROM "secrets"
          ), "deployments" AS (
            SELECT
              COUNT(*) FILTER (WHERE "secret_key" IS NOT NULL AND BTRIM("secret_key") <> '') AS "secret_count",
              COUNT(*) FILTER (
                WHERE "secret_key" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "legacy_ciphertext_count",
              COUNT(*) FILTER (
                WHERE "secret_key" IS NOT NULL
                  AND BTRIM("secret_key") <> ''
                  AND "secret_key" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "unclassified_secret_count"
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

                  AND "content" !~ '^\\{"formatVersion":1,"algorithm":"AES-256-GCM","keyId":"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}","nonce":"[A-Za-z0-9_-]{16}","authenticationTag":"[A-Za-z0-9_-]{22}","ciphertext":"[A-Za-z0-9_-]*"\\}
            FROM "secrets"
          ), "deployments" AS (
            SELECT
              COUNT(*) FILTER (WHERE "secret_key" IS NOT NULL AND BTRIM("secret_key") <> '') AS "secret_count",
              COUNT(*) FILTER (
                WHERE "secret_key" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "legacy_ciphertext_count",
              COUNT(*) FILTER (
                WHERE "secret_key" IS NOT NULL
                  AND BTRIM("secret_key") <> ''
                  AND "secret_key" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "unclassified_secret_count"
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

                  AND left("content", 9) <> 'nrn_live_'
              ) AS "unclassified_record_count"
            FROM "secrets"
          ), "deployments" AS (
            SELECT
              COUNT(*) FILTER (WHERE "secret_key" IS NOT NULL AND BTRIM("secret_key") <> '') AS "secret_count",
              COUNT(*) FILTER (
                WHERE "secret_key" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "legacy_ciphertext_count",
              COUNT(*) FILTER (
                WHERE "secret_key" IS NOT NULL
                  AND BTRIM("secret_key") <> ''
                  AND "secret_key" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "unclassified_secret_count"
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

                  AND "secret_key" !~ '^\\{"formatVersion":1,"algorithm":"AES-256-GCM","keyId":"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}","nonce":"[A-Za-z0-9_-]{16}","authenticationTag":"[A-Za-z0-9_-]{22}","ciphertext":"[A-Za-z0-9_-]*"\\}
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

              ) AS "versioned_envelope_count",
              COUNT(*) FILTER (
                WHERE "content" <> ''
                  AND "content" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*
            FROM "secrets"
          ), "deployments" AS (
            SELECT
              COUNT(*) FILTER (WHERE "secret_key" IS NOT NULL AND BTRIM("secret_key") <> '') AS "secret_count",
              COUNT(*) FILTER (
                WHERE "secret_key" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "legacy_ciphertext_count",
              COUNT(*) FILTER (
                WHERE "secret_key" IS NOT NULL
                  AND BTRIM("secret_key") <> ''
                  AND "secret_key" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "unclassified_secret_count"
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

                  AND "content" !~ '^\\{"formatVersion":1,"algorithm":"AES-256-GCM","keyId":"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}","nonce":"[A-Za-z0-9_-]{16}","authenticationTag":"[A-Za-z0-9_-]{22}","ciphertext":"[A-Za-z0-9_-]*"\\}
            FROM "secrets"
          ), "deployments" AS (
            SELECT
              COUNT(*) FILTER (WHERE "secret_key" IS NOT NULL AND BTRIM("secret_key") <> '') AS "secret_count",
              COUNT(*) FILTER (
                WHERE "secret_key" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "legacy_ciphertext_count",
              COUNT(*) FILTER (
                WHERE "secret_key" IS NOT NULL
                  AND BTRIM("secret_key") <> ''
                  AND "secret_key" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "unclassified_secret_count"
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

                  AND left("content", 9) <> 'nrn_live_'
              ) AS "unclassified_record_count"
            FROM "secrets"
          ), "deployments" AS (
            SELECT
              COUNT(*) FILTER (WHERE "secret_key" IS NOT NULL AND BTRIM("secret_key") <> '') AS "secret_count",
              COUNT(*) FILTER (
                WHERE "secret_key" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "legacy_ciphertext_count",
              COUNT(*) FILTER (
                WHERE "secret_key" IS NOT NULL
                  AND BTRIM("secret_key") <> ''
                  AND "secret_key" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "unclassified_secret_count"
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

              ) AS "unclassified_secret_count"
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

              ) AS "versioned_envelope_count",
              COUNT(*) FILTER (
                WHERE "content" <> ''
                  AND "content" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*
            FROM "secrets"
          ), "deployments" AS (
            SELECT
              COUNT(*) FILTER (WHERE "secret_key" IS NOT NULL AND BTRIM("secret_key") <> '') AS "secret_count",
              COUNT(*) FILTER (
                WHERE "secret_key" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "legacy_ciphertext_count",
              COUNT(*) FILTER (
                WHERE "secret_key" IS NOT NULL
                  AND BTRIM("secret_key") <> ''
                  AND "secret_key" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "unclassified_secret_count"
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

                  AND "content" !~ '^\\{"formatVersion":1,"algorithm":"AES-256-GCM","keyId":"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}","nonce":"[A-Za-z0-9_-]{16}","authenticationTag":"[A-Za-z0-9_-]{22}","ciphertext":"[A-Za-z0-9_-]*"\\}
            FROM "secrets"
          ), "deployments" AS (
            SELECT
              COUNT(*) FILTER (WHERE "secret_key" IS NOT NULL AND BTRIM("secret_key") <> '') AS "secret_count",
              COUNT(*) FILTER (
                WHERE "secret_key" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "legacy_ciphertext_count",
              COUNT(*) FILTER (
                WHERE "secret_key" IS NOT NULL
                  AND BTRIM("secret_key") <> ''
                  AND "secret_key" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "unclassified_secret_count"
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}

                  AND left("content", 9) <> 'nrn_live_'
              ) AS "unclassified_record_count"
            FROM "secrets"
          ), "deployments" AS (
            SELECT
              COUNT(*) FILTER (WHERE "secret_key" IS NOT NULL AND BTRIM("secret_key") <> '') AS "secret_count",
              COUNT(*) FILTER (
                WHERE "secret_key" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "legacy_ciphertext_count",
              COUNT(*) FILTER (
                WHERE "secret_key" IS NOT NULL
                  AND BTRIM("secret_key") <> ''
                  AND "secret_key" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ) AS "unclassified_secret_count"
            FROM "deployed_workflows"
          )
          SELECT
            "vault"."record_count"::text AS "vault_record_count",
            "vault"."legacy_ciphertext_count"::text AS "vault_legacy_ciphertext_count",
            "vault"."prefixed_opaque_credential_count"::text AS "vault_prefixed_opaque_credential_count",
            "vault"."unclassified_record_count"::text AS "vault_unclassified_record_count",
            "deployments"."secret_count"::text AS "deployment_secret_count",
            "deployments"."legacy_ciphertext_count"::text AS "deployment_legacy_ciphertext_count",
            "deployments"."unclassified_secret_count"::text AS "deployment_unclassified_secret_count"
          FROM "vault" CROSS JOIN "deployments"`,
          values: []
        });
        if (!result.ok || !result.value[0]) return failure(INVENTORY_UNAVAILABLE);
        const row = result.value[0];
        const values = {
          vaultRecordCount: safeCount(row.vault_record_count),
          vaultLegacyCiphertextCount: safeCount(row.vault_legacy_ciphertext_count),
          vaultPrefixedOpaqueCredentialCount: safeCount(row.vault_prefixed_opaque_credential_count),
          vaultUnclassifiedRecordCount: safeCount(row.vault_unclassified_record_count),
          deploymentSecretCount: safeCount(row.deployment_secret_count),
          deploymentLegacyCiphertextCount: safeCount(row.deployment_legacy_ciphertext_count),
          deploymentUnclassifiedSecretCount: safeCount(row.deployment_unclassified_secret_count)
        };
        if (Object.values(values).some(value => value === undefined)) return failure(INVENTORY_UNAVAILABLE);
        const vaultLegacyCiphertextCount = values.vaultLegacyCiphertextCount!;
        const deploymentLegacyCiphertextCount = values.deploymentLegacyCiphertextCount!;
        const vaultUnclassifiedRecordCount = values.vaultUnclassifiedRecordCount!;
        const deploymentUnclassifiedSecretCount = values.deploymentUnclassifiedSecretCount!;
        return success({
          vaultRecordCount: values.vaultRecordCount!,
          vaultLegacyCiphertextCount,
          vaultPrefixedOpaqueCredentialCount: values.vaultPrefixedOpaqueCredentialCount!,
          vaultUnclassifiedRecordCount,
          deploymentSecretCount: values.deploymentSecretCount!,
          deploymentLegacyCiphertextCount,
          deploymentUnclassifiedSecretCount,
          legacyCiphertextReferenceCount: vaultLegacyCiphertextCount + deploymentLegacyCiphertextCount,
          unclassifiedSecretValueCount: vaultUnclassifiedRecordCount + deploymentUnclassifiedSecretCount,
          coverage: "known_legacy_database_stores_only",
          globalRetirementApproved: false
        } as const);
      } catch {
        return failure(INVENTORY_UNAVAILABLE);
      }
    }
  };
}
