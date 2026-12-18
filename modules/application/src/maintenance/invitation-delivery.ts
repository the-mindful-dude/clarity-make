import type { PersistencePort, SecretEncryptionPort, InvitationDeliveryTransportPort } from "@repo/core/client";
import { createPostgresInvitationDeliveryIntentRepository, createPostgresInvitationDeliveryHealthReader, createInvitationDeliveryDispatcher } from "@repo/core/server";
import type { InvitationDeliveryDispatcher, InvitationDeliveryDispatcherOptions, InvitationDeliveryHealthReader } from "@repo/core/server";

/** Creates an explicitly invoked worker; scheduling and transport credentials remain deployment-owned. */
export function createPostgresInvitationDeliveryWorker(input: {
  readonly persistence: PersistencePort;
  readonly encryption: SecretEncryptionPort;
  readonly transport: InvitationDeliveryTransportPort;
  readonly options?: Omit<InvitationDeliveryDispatcherOptions, "repository" | "encryption" | "transport">;
}): InvitationDeliveryDispatcher {
  return createInvitationDeliveryDispatcher({
    repository: createPostgresInvitationDeliveryIntentRepository(input.persistence),
    encryption: input.encryption,
    transport: input.transport,
    ...input.options
  });
}

export function createPostgresInvitationDeliveryHealthReaderForApplication(input:{readonly persistence:PersistencePort}):InvitationDeliveryHealthReader {
  return createPostgresInvitationDeliveryHealthReader(input.persistence);
}
