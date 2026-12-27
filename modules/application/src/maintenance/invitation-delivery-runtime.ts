import type {
  PersistencePort,
  SecretEncryptionPort,
  InvitationDeliveryTransportPort
} from "@repo/core/client";
import type { InvitationDeliveryDispatcherOptions } from "@repo/core/server";
import {
  createPostgresInvitationDeliveryWorker,
  createInvitationDeliveryWorkerSupervisor,
  createInvitationDeliveryKeyRotationWorkerSupervisor
} from "./invitation-delivery.js";
import { createMaintenanceProcessRuntime } from "./process-runtime.js";
import { createPostgresInvitationExpiryMaintenance, createInvitationExpiryWorkerSupervisor } from "./invitation-expiry.js";
import type { MaintenanceProcessRuntime } from "./process-runtime.js";
import type { WorkerSupervisorOptions } from "./worker-supervisor.js";

export interface PostgresInvitationDeliveryMaintenanceRuntimeOptions {
  readonly persistence: PersistencePort;
  readonly encryption: SecretEncryptionPort;
  readonly transport: InvitationDeliveryTransportPort;
  readonly delivery?: {
    readonly batch?: { readonly limit?: number };
    readonly dispatcher?: Omit<InvitationDeliveryDispatcherOptions, "repository" | "encryption" | "transport">;
    readonly supervisor: WorkerSupervisorOptions;
  };
  readonly keyRotation?: {
    readonly limit?: number;
    readonly supervisor: WorkerSupervisorOptions;
  };
  readonly invitationExpiry?: {
    readonly limit?: number;
    readonly supervisor: WorkerSupervisorOptions;
  };
  /** Closes process-owned resources after both workers have settled. */
  readonly close: () => Promise<void>;
}

/**
 * Composes the PostgreSQL invitation-delivery and ciphertext-rotation workers
 * into one process lifecycle. Delivery and rotation run concurrently, each
 * with its own serial bounded batches and retry policy. Shutdown joins both
 * supervisors before releasing shared persistence or key-provider resources.
 */
export function createPostgresInvitationDeliveryMaintenanceRuntime(
  options: PostgresInvitationDeliveryMaintenanceRuntimeOptions
): MaintenanceProcessRuntime {
  if (typeof options.close !== "function") {
    throw new TypeError("Invitation delivery maintenance requires a resource disposer.");
  }

  const dispatcher = createPostgresInvitationDeliveryWorker({
    persistence: options.persistence,
    encryption: options.encryption,
    transport: options.transport,
    ...(options.delivery?.dispatcher ? { options: options.delivery.dispatcher } : {})
  });

  const delivery = createInvitationDeliveryWorkerSupervisor(
    dispatcher,
    options.delivery?.batch,
    options.delivery?.supervisor ?? { pollIntervalMs: 1_000 }
  );

  const invitationExpiry = createInvitationExpiryWorkerSupervisor(
    createPostgresInvitationExpiryMaintenance(options.persistence),
    options.invitationExpiry?.limit !== undefined ? { limit: options.invitationExpiry.limit } : undefined,
    options.invitationExpiry?.supervisor ?? { pollIntervalMs: 60_000 }
  );

  const keyRotation = createInvitationDeliveryKeyRotationWorkerSupervisor(
    {
      persistence: options.persistence,
      encryption: options.encryption,
      ...(options.keyRotation?.limit !== undefined ? { limit: options.keyRotation.limit } : {})
    },
    options.keyRotation?.supervisor ?? { pollIntervalMs: 60_000 }
  );

  return createMaintenanceProcessRuntime({
    workers: {
      invitationDelivery: delivery,
      invitationExpiry,
      invitationDeliveryKeyRotation: keyRotation
    },
    close: options.close
  });
}
