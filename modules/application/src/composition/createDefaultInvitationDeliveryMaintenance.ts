import {
  createEnvironmentSecretEncryptionKeyProvider,
  createHttpInvitationDeliveryTransport,
  createNodeSecretEncryptionAdapter,
  createPostgresPersistenceRuntime
} from "@repo/core/server";
import type { MaintenanceProcessRuntime } from "../maintenance/process-runtime.js";
import { createPostgresInvitationDeliveryMaintenanceRuntime } from "../maintenance/invitation-delivery-runtime.js";

export interface DefaultInvitationDeliveryMaintenanceConfiguration {
  /** JSON keyring injected by the deployment secret manager; never log this value. */
  readonly keyringJson: string;
  readonly gatewayEndpoint: string;
  /** Optional non-secret API health setting; when present it must match the keyring. */
  readonly expectedActiveKeyId?: string;
  /** Gateway bearer credential; never log this value. */
  readonly gatewayToken: string;
}

/**
 * Creates the production PostgreSQL invitation-delivery process from
 * deployment-injected secrets. The keyring's activeKeyId is the sole source
 * of truth for encryption; the provider and database pool are disposed only
 * after both supervised workers have stopped.
 */
export async function createDefaultPostgresInvitationDeliveryMaintenanceRuntime(
  configuration: DefaultInvitationDeliveryMaintenanceConfiguration
): Promise<MaintenanceProcessRuntime> {
  const database = createPostgresPersistenceRuntime();
  let keyProvider: ReturnType<typeof createEnvironmentSecretEncryptionKeyProvider> | undefined;

  try {
    keyProvider = createEnvironmentSecretEncryptionKeyProvider(configuration.keyringJson);
    if (
      configuration.expectedActiveKeyId !== undefined &&
      configuration.expectedActiveKeyId !== keyProvider.activeKeyId
    ) {
      throw new TypeError("The operational health active key ID does not match the encryption keyring.");
    }
    const encryption = createNodeSecretEncryptionAdapter(keyProvider);
    const transport = createHttpInvitationDeliveryTransport({
      endpoint: configuration.gatewayEndpoint,
      bearerToken: configuration.gatewayToken
    });

    return createPostgresInvitationDeliveryMaintenanceRuntime({
      persistence: database.persistence,
      encryption,
      transport,
      close: async () => {
        try {
          await database.close();
        } finally {
          keyProvider?.close();
        }
      }
    });
  } catch (compositionError) {
    keyProvider?.close();
    try {
      await database.close();
    } catch (disposalError) {
      throw new AggregateError(
        [compositionError, disposalError],
        "Invitation delivery maintenance composition failed and its PostgreSQL pool could not be closed.",
        { cause: compositionError }
      );
    }
    throw compositionError;
  }
}
