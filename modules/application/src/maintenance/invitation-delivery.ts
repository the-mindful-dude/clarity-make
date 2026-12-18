import type { PersistencePort, SecretEncryptionPort, InvitationDeliveryTransportPort } from "@repo/core/client";
import { createPostgresInvitationDeliveryIntentRepository, createInvitationDeliveryDispatcher } from "@repo/core/server";
import type { InvitationDeliveryDispatcher, InvitationDeliveryDispatcherOptions } from "@repo/core/server";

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
