import type { DomainEvent } from "@repo/core/client";
import type { EventTransportPort, PersistencePort } from "@repo/core/client";
import {
  createEventOutboxDispatcher,
  createPostgresEventOutboxAdapter
} from "@repo/core/server";
import type {
  EventOutboxDispatcher,
  EventOutboxDispatcherOptions
} from "@repo/core/server";

/**
 * Composes the durable PostgreSQL event-outbox worker.
 * Scheduling, process lifecycle, transport credentials and channel authorization
 * remain explicit deployment responsibilities.
 */
export function createPostgresEventOutboxWorker(input: {
  readonly persistence: PersistencePort;
  readonly transport: EventTransportPort;
  readonly channelForEvent: (event: DomainEvent) => string;
  readonly options?: Omit<EventOutboxDispatcherOptions, "outbox" | "transport" | "channelForEvent">;
}): EventOutboxDispatcher {
  return createEventOutboxDispatcher({
    outbox: createPostgresEventOutboxAdapter(input.persistence),
    transport: input.transport,
    channelForEvent: input.channelForEvent,
    ...input.options
  });
}
