import { failure, success } from "@repo/core/client";
import type { PersistencePort, Result } from "@repo/core/client";
import type { SecretEncryptionPort } from "@repo/core/client";
import type { LegacySecretDecryptor } from "@repo/core/server";
import {
  createLegacyVaultSecretEncryptionContext,
  createLegacyWorkflowDeploymentSecretEncryptionContext
} from "./legacy-secret-encryption-context.js";
import { serializeSecretCiphertextEnvelope } from "@repo/core/client";

interface VaultCandidate extends Record<string, unknown> {
  id: unknown;
  user_id: unknown;
  content: unknown;
}

interface DeploymentCandidate extends Record<string, unknown> {
  id: unknown;
  user_id: unknown;
  secret_key: unknown;
}

export interface LegacySecretEncryptionRewrapBatch {
  readonly vaultScanned: number;
  readonly vaultMigrated: number;
  readonly vaultFailed: number;
  readonly vaultOpaqueSkipped: number;
  readonly deploymentScanned: number;
  readonly deploymentMigrated: number;
  readonly deploymentFailed: number;
  readonly skippedConcurrentUpdates: number;
  readonly remainingLegacyCiphertext: number;
  readonly remainingUnclassifiedValues: number;
  readonly complete: boolean;
}

export interface LegacySecretEncryptionRewrapOptions {
  readonly persistence: PersistencePort;
  readonly encryption: SecretEncryptionPort;
  readonly legacy: LegacySecretDecryptor;
  readonly batchSize?: number;
  /** Explicit opt-in: encrypt nrn_live_ vault credentials as opaque plaintext. */
  readonly encryptPrefixedOpaqueVaultCredentials?: boolean;
}

const REWRAP_UNAVAILABLE = {
  code: "LEGACY_SECRET_ENCRYPTION_REWRAP_UNAVAILABLE",
  message: "Legacy secret encryption rewrap could not be completed.",
  retryable: true
} as const;

const OPAQUE_PREFIX = "nrn_live_";

function validId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}

function validBatchSize(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 1 && value <= 500;
}

/**
 * Rewraps a bounded set of legacy credentials in one PostgreSQL transaction.
 * FOR UPDATE SKIP LOCKED allows multiple maintenance workers to run safely.
 * Any row that cannot be decrypted/encrypted aborts the transaction so the
 * batch is atomic; the caller can investigate and retry after correcting key
 * custody or the source record. No key material or plaintext is returned.
 */
export function createPostgresLegacySecretEncryptionRewrapper(
  options: LegacySecretEncryptionRewrapOptions
): {
  runBatch(): Promise<Result<LegacySecretEncryptionRewrapBatch>>;
} {
  const batchSize = options.batchSize ?? 50;
  const includeOpaque = options.encryptPrefixedOpaqueVaultCredentials ?? false;

  return {
    async runBatch(): Promise<Result<LegacySecretEncryptionRewrapBatch>> {
      if (!validBatchSize(batchSize)) return failure(REWRAP_UNAVAILABLE);

      try {
        const transaction = await options.persistence.transaction(async session => {
          const vaultRows = await session.query<VaultCandidate>({
            text: `SELECT "id"::text AS "id", "user_id"::text AS "user_id", "content"
              FROM "secrets"
              WHERE "content" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
                OR ($2::boolean AND left("content", 9) = 'nrn_live_')
              ORDER BY "created_at" ASC, "id" ASC
              LIMIT $1
              FOR UPDATE SKIP LOCKED`,
            values: [batchSize, includeOpaque]
          });

          let vaultMigrated = 0;
          let vaultOpaqueSkipped = 0;
          let skippedConcurrentUpdates = 0;

          for (const row of vaultRows) {
            if (!validId(row.id) || !validId(row.user_id) || typeof row.content !== "string") {
              throw new Error("Vault credential row identity is malformed.");
            }
            const opaque = row.content.startsWith(OPAQUE_PREFIX);
            if (opaque && !includeOpaque) {
              vaultOpaqueSkipped += 1;
              continue;
            }
            let plaintext: string;
            if (opaque) {
              plaintext = row.content;
            } else {
              const decrypted = await options.legacy.decrypt(row.content);
              if (!decrypted.ok) throw new Error("A legacy vault credential could not be authenticated.");
              plaintext = decrypted.value;
            }
            const encrypted = await options.encryption.encrypt({
              plaintext,
              context: createLegacyVaultSecretEncryptionContext(row.user_id, row.id)
            });
            if (!encrypted.ok) throw new Error("A vault credential could not be encrypted.");
            const persisted = serializeSecretCiphertextEnvelope(encrypted.value);
            const updated = await session.query({
              text: `UPDATE "secrets"
                SET "content" = $3, "updated_at" = NOW()
                WHERE "id" = $1::uuid AND "user_id" = $2::uuid AND "content" = $4
                RETURNING "id"`,
              values: [row.id, row.user_id, persisted, row.content]
            });
            if (updated.length !== 1) skippedConcurrentUpdates += 1;
            else vaultMigrated += 1;
          }

          const deploymentRows = await session.query<DeploymentCandidate>({
            text: `SELECT "id"::text AS "id", "user_id"::text AS "user_id", "secret_key"
              FROM "deployed_workflows"
              WHERE "secret_key" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*$'
              ORDER BY "created_at" ASC, "id" ASC
              LIMIT $1
              FOR UPDATE SKIP LOCKED`,
            values: [batchSize]
          });

          let deploymentMigrated = 0;
          for (const row of deploymentRows) {
            if (!validId(row.id) || !validId(row.user_id) || typeof row.secret_key !== "string") {
              throw new Error("Deployment credential row identity is malformed.");
            }
            const decrypted = await options.legacy.decrypt(row.secret_key);
            if (!decrypted.ok) throw new Error("A legacy deployment credential could not be authenticated.");
            const encrypted = await options.encryption.encrypt({
              plaintext: decrypted.value,
              context: createLegacyWorkflowDeploymentSecretEncryptionContext(row.user_id, row.id)
            });
            if (!encrypted.ok) throw new Error("A deployment credential could not be encrypted.");
            const persisted = serializeSecretCiphertextEnvelope(encrypted.value);
            const updated = await session.query({
              text: `UPDATE "deployed_workflows"
                SET "secret_key" = $3, "updated_at" = NOW()
                WHERE "id" = $1::uuid AND "user_id" = $2::uuid AND "secret_key" = $4
                RETURNING "id"`,
              values: [row.id, row.user_id, persisted, row.secret_key]
            });
            if (updated.length !== 1) skippedConcurrentUpdates += 1;
            else deploymentMigrated += 1;
          }

          const remaining = await session.query<Record<string, unknown>>({
            text: `SELECT
              (
                (SELECT COUNT(*) FROM "secrets"
                  WHERE "content" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*

          return {
            vaultScanned: vaultRows.length,
            vaultMigrated,
            vaultFailed: 0,
            vaultOpaqueSkipped,
            deploymentScanned: deploymentRows.length,
            deploymentMigrated,
            deploymentFailed: 0,
            skippedConcurrentUpdates,
            remainingLegacyCiphertext: remainingCount,
            remainingUnclassifiedValues: unclassifiedCount,
            complete: remainingCount === 0 && unclassifiedCount === 0
          };
        });

        if (!transaction.ok) return failure(REWRAP_UNAVAILABLE);
        return success(transaction.value);
      } catch {
        return failure(REWRAP_UNAVAILABLE);
      }
    }
  };
}
)
                +
                (SELECT COUNT(*) FROM "deployed_workflows"
                  WHERE "secret_key" ~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*

          return {
            vaultScanned: vaultRows.length,
            vaultMigrated,
            vaultFailed: 0,
            vaultOpaqueSkipped,
            deploymentScanned: deploymentRows.length,
            deploymentMigrated,
            deploymentFailed: 0,
            skippedConcurrentUpdates,
            remainingLegacyCiphertext: remainingCount,
            complete: remainingCount === 0
          };
        });

        if (!transaction.ok) return failure(REWRAP_UNAVAILABLE);
        return success(transaction.value);
      } catch {
        return failure(REWRAP_UNAVAILABLE);
      }
    }
  };
}
)
              )::text AS "remaining",
              (
                (SELECT COUNT(*) FROM "secrets"
                  WHERE "content" <> ''
                    AND "content" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*

          return {
            vaultScanned: vaultRows.length,
            vaultMigrated,
            vaultFailed: 0,
            vaultOpaqueSkipped,
            deploymentScanned: deploymentRows.length,
            deploymentMigrated,
            deploymentFailed: 0,
            skippedConcurrentUpdates,
            remainingLegacyCiphertext: remainingCount,
            complete: remainingCount === 0
          };
        });

        if (!transaction.ok) return failure(REWRAP_UNAVAILABLE);
        return success(transaction.value);
      } catch {
        return failure(REWRAP_UNAVAILABLE);
      }
    }
  };
}

                    AND "content" !~ '^[{]"formatVersion":1,"algorithm":"AES-256-GCM","keyId":"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}","nonce":"[A-Za-z0-9_-]{16}","authenticationTag":"[A-Za-z0-9_-]{22}","ciphertext":"[A-Za-z0-9_-]*"[}]

          return {
            vaultScanned: vaultRows.length,
            vaultMigrated,
            vaultFailed: 0,
            vaultOpaqueSkipped,
            deploymentScanned: deploymentRows.length,
            deploymentMigrated,
            deploymentFailed: 0,
            skippedConcurrentUpdates,
            remainingLegacyCiphertext: remainingCount,
            complete: remainingCount === 0
          };
        });

        if (!transaction.ok) return failure(REWRAP_UNAVAILABLE);
        return success(transaction.value);
      } catch {
        return failure(REWRAP_UNAVAILABLE);
      }
    }
  };
}

                    AND left("content", 9) <> 'nrn_live_')
                +
                (SELECT COUNT(*) FROM "deployed_workflows"
                  WHERE "secret_key" IS NOT NULL AND BTRIM("secret_key") <> ''
                    AND "secret_key" !~ '^[0-9A-Fa-f]{24}:[0-9A-Fa-f]{32}:(?:[0-9A-Fa-f]{2})*

          return {
            vaultScanned: vaultRows.length,
            vaultMigrated,
            vaultFailed: 0,
            vaultOpaqueSkipped,
            deploymentScanned: deploymentRows.length,
            deploymentMigrated,
            deploymentFailed: 0,
            skippedConcurrentUpdates,
            remainingLegacyCiphertext: remainingCount,
            complete: remainingCount === 0
          };
        });

        if (!transaction.ok) return failure(REWRAP_UNAVAILABLE);
        return success(transaction.value);
      } catch {
        return failure(REWRAP_UNAVAILABLE);
      }
    }
  };
}

                    AND "secret_key" !~ '^[{]"formatVersion":1,"algorithm":"AES-256-GCM","keyId":"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}","nonce":"[A-Za-z0-9_-]{16}","authenticationTag":"[A-Za-z0-9_-]{22}","ciphertext":"[A-Za-z0-9_-]*"[}]

          return {
            vaultScanned: vaultRows.length,
            vaultMigrated,
            vaultFailed: 0,
            vaultOpaqueSkipped,
            deploymentScanned: deploymentRows.length,
            deploymentMigrated,
            deploymentFailed: 0,
            skippedConcurrentUpdates,
            remainingLegacyCiphertext: remainingCount,
            complete: remainingCount === 0
          };
        });

        if (!transaction.ok) return failure(REWRAP_UNAVAILABLE);
        return success(transaction.value);
      } catch {
        return failure(REWRAP_UNAVAILABLE);
      }
    }
  };
}
)
              )::text AS "unclassified"`,
            values: []
          });
          const remainingCount = Number(remaining[0]?.remaining);
          const unclassifiedCount = Number(remaining[0]?.unclassified);
          if (!Number.isSafeInteger(remainingCount) || remainingCount < 0 ||
            !Number.isSafeInteger(unclassifiedCount) || unclassifiedCount < 0) {
            throw new Error("Legacy credential backlog aggregate is malformed.");
          }

          return {
            vaultScanned: vaultRows.length,
            vaultMigrated,
            vaultFailed: 0,
            vaultOpaqueSkipped,
            deploymentScanned: deploymentRows.length,
            deploymentMigrated,
            deploymentFailed: 0,
            skippedConcurrentUpdates,
            remainingLegacyCiphertext: remainingCount,
            complete: remainingCount === 0
          };
        });

        if (!transaction.ok) return failure(REWRAP_UNAVAILABLE);
        return success(transaction.value);
      } catch {
        return failure(REWRAP_UNAVAILABLE);
      }
    }
  };
}
