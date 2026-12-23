import type { DomainEvent } from "@repo/core/client";
import type { EventTransportPort, PersistencePort } from "@repo/core/client";
import { createEventOutboxDispatcher, createPostgresEventOutboxAdapter } from "@repo/core/server";
import type { DispatchBatchInput, EventOutboxDispatcher, EventOutboxDispatcherOptions } from "@repo/core/server";
import { createWorkerSupervisor } from "./worker-supervisor.js";
import type { WorkerSupervisor, WorkerSupervisorOptions } from "./worker-supervisor.js";

/** Composes the durable PostgreSQL event-outbox worker. */
export function createPostgresEventOutboxWorker(input: {
  readonly persistence: PersistencePort;
  readonly transport: EventTransportPort;
  readonly channelForEvent: (event: DomainEvent) => string;
  readonly options?: Omit<EventOutboxDispatcherOptions, "outbox" | "transport" | "channelForEvent">;
}): EventOutboxDispatcher {
  return createEventOutboxDispatcher({
    outbox: createPostgresEventOutboxAdapter(input.persistence), transport: input.transport,
    channelForEvent: input.channelForEvent, ...input.options
  });
}

/** Runs bounded outbox dispatches serially with retry backoff and graceful shutdown. */
export function createEventOutboxWorkerSupervisor(worker: EventOutboxDispatcher, batch: DispatchBatchInput, options: WorkerSupervisorOptions): WorkerSupervisor {
  return createWorkerSupervisor(() => worker.dispatchBatch(batch), options);
}
