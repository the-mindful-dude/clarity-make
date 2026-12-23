import type { PersistencePort, SecretEncryptionPort, InvitationDeliveryTransportPort } from "@repo/core/client";
import { createPostgresInvitationDeliveryIntentRepository, createPostgresInvitationDeliveryHealthReader, createInvitationDeliveryDispatcher, createPostgresEventOutboxHealthReader } from "@repo/core/server";
import type { InvitationDeliveryDispatcher, InvitationDeliveryDispatcherOptions, InvitationDeliveryHealthReader } from "@repo/core/server";
import { createWorkerSupervisor } from "./worker-supervisor.js";
import type { WorkerSupervisor, WorkerSupervisorOptions } from "./worker-supervisor.js";

/** Creates an explicitly invoked worker; scheduling and transport credentials remain deployment-owned. */
export function createPostgresInvitationDeliveryWorker(input: {
  readonly persistence: PersistencePort;
  readonly encryption: SecretEncryptionPort;
  readonly transport: InvitationDeliveryTransportPort;
  readonly options?: Omit<InvitationDeliveryDispatcherOptions, "repository" | "encryption" | "transport">;
}): InvitationDeliveryDispatcher {
  return createInvitationDeliveryDispatcher({
    repository: createPostgresInvitationDeliveryIntentRepository(input.persistence),
    encryption: input.encryption, transport: input.transport, ...input.options
  });
}

/** Supervises bounded invitation delivery batches without overlapping provider sends. */
export function createInvitationDeliveryWorkerSupervisor(worker: InvitationDeliveryDispatcher, batch: { readonly limit?: number } | undefined, options: WorkerSupervisorOptions): WorkerSupervisor {
  return createWorkerSupervisor(() => worker.run(batch), options);
}

export function createPostgresInvitationDeliveryHealthReaderForApplication(input: { readonly persistence: PersistencePort }): InvitationDeliveryHealthReader {
  return createPostgresInvitationDeliveryHealthReader(input.persistence);
}
/** Creates an aggregate-only event-outbox health reader for trusted server maintenance. */
export function createPostgresEventOutboxHealthReaderForApplication(input: { readonly persistence: PersistencePort }): import("@repo/core/server").EventOutboxHealthReader {
  return createPostgresEventOutboxHealthReader(input.persistence);
}
