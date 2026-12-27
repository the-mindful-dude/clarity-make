import {
  createDatabaseClient,
} from "@neuron/db/server";
import {
  createEnvironmentSecretEncryptionKeyProvider,
  createNodeLegacySecretDecryptor,
  createNodeSecretEncryptionAdapter,
  createPostgresPersistenceAdapter
} from "@repo/core/server";
import { createPostgresLegacySecretEncryptionRewrapper } from "@repo/application/server";

function requiredEnvironment(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() !== value) {
    throw new Error(`${name} must be configured as a non-empty environment value.`);
  }
  return value;
}

function readBatchSize(): number {
  const raw = process.env.LEGACY_SECRET_REWRAP_BATCH_SIZE ?? "50";
  if (!/^[1-9][0-9]{0,2}$/.test(raw)) throw new TypeError("LEGACY_SECRET_REWRAP_BATCH_SIZE is invalid.");
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value > 500) throw new TypeError("LEGACY_SECRET_REWRAP_BATCH_SIZE is invalid.");
  return value;
}

async function main(): Promise<void> {
  let stopRequested = false;
  const requestStop = () => { stopRequested = true; };
  process.once("SIGINT", requestStop);
  process.once("SIGTERM", requestStop);
  const client = createDatabaseClient();
  const persistence = createPostgresPersistenceAdapter(client);
  let keyring: ReturnType<typeof createEnvironmentSecretEncryptionKeyProvider> | undefined;
  try {
    keyring = createEnvironmentSecretEncryptionKeyProvider(requiredEnvironment("SECRET_ENCRYPTION_KEYRING_JSON"));
    const legacyKeyHex = requiredEnvironment("ENCRYPTION_KEY");
    if (!/^[0-9a-fA-F]{64}$/.test(legacyKeyHex)) {
      throw new TypeError("ENCRYPTION_KEY must be a 256-bit hexadecimal value.");
    }
    const encryption = createNodeSecretEncryptionAdapter(keyring);
    const legacy = createNodeLegacySecretDecryptor({
      async getLegacyKey(): Promise<Uint8Array> {
        return new Uint8Array(Buffer.from(legacyKeyHex, "hex"));
      }
    });
    const rewrapper = createPostgresLegacySecretEncryptionRewrapper({
      persistence,
      encryption,
      legacy,
      batchSize: readBatchSize(),
      encryptPrefixedOpaqueVaultCredentials: process.env.LEGACY_SECRET_REWRAP_OPAQUE_VAULT === "true"
    });

    let totalVault = 0;
    let totalDeployments = 0;
    let batches = 0;
    for (;;) {
      if (stopRequested) {
        process.stdout.write("Credential rewrap stopped between committed batches; it is safe to resume.\\n");
        break;
      }
      const result = await rewrapper.runBatch();
      if (!result.ok) throw new Error("Credential rewrap batch failed; the transaction was rolled back.");
      batches += 1;
      totalVault += result.value.vaultMigrated;
      totalDeployments += result.value.deploymentMigrated;
      process.stdout.write(JSON.stringify({
        batch: batches,
        vaultScanned: result.value.vaultScanned,
        vaultMigrated: result.value.vaultMigrated,
        vaultOpaqueSkipped: result.value.vaultOpaqueSkipped,
        deploymentScanned: result.value.deploymentScanned,
        deploymentMigrated: result.value.deploymentMigrated,
        skippedConcurrentUpdates: result.value.skippedConcurrentUpdates,
        remainingLegacyCiphertext: result.value.remainingLegacyCiphertext,
        remainingUnclassifiedValues: result.value.remainingUnclassifiedValues
      }) + "\n");
      if (result.value.complete) break;
      if (result.value.vaultMigrated + result.value.deploymentMigrated === 0) {
        throw new Error("Credential rewrap made no progress; inspect locked or unclassified records and retry.");
      }
    }
    if (!stopRequested) process.stdout.write(JSON.stringify({
      status: "complete",
      batches,
      vaultMigrated: totalVault,
      deploymentMigrated: totalDeployments
    }) + "\n");
  } finally {
    keyring?.close();
    await client.end({ timeout: 5 });
  }
}

main().catch(error => {
  process.stderr.write(`Credential rewrap failed: ${error instanceof Error ? error.name : "unknown error"}\n`);
  process.exitCode = 1;
});
