import { failure, success } from "../contracts/result.js";
import type { ApplicationError, Result } from "../contracts/result.js";
import type { EventConsumerCheckpoint, EventConsumerCheckpointPort } from "../ports/event-consumer-checkpoint.js";
import type { EventConsumerRebuild, EventConsumerRebuildLeasePort } from "../ports/event-consumer-rebuild-lease.js";
import { runWithLeaseHeartbeat } from "./lease-heartbeat.js";

export interface EventConsumerRebuildBatch {
  readonly processed: number;
  readonly hasMore: boolean;
  readonly checkpointCursor: string | null;
  readonly checkpointRevision: number;
}
export interface EventConsumerRebuildWorkerOptions {
  readonly consumerId: string;
  readonly leases: EventConsumerRebuildLeasePort;
  readonly checkpoints: EventConsumerCheckpointPort;
  readonly restoreSnapshot: (leaseToken: string) => Promise<Result<unknown>>;
  readonly createConsumer: (leaseToken: string) => {
    processBatch(input: { readonly limit: number }): Promise<Result<EventConsumerRebuildBatch>>;
  };
  readonly leaseSeconds: number;
  readonly batchSize: number;
  readonly maxBatches: number;
}
export interface EventConsumerRebuildWorkerSummary {
  readonly status: "completed" | "yielded";
  readonly batchesProcessed: number;
  readonly eventsProcessed: number;
  readonly checkpointCursor: string | null;
  readonly checkpointRevision: number;
  readonly lease: EventConsumerRebuild;
}

const invalid: ApplicationError = {
  code: "INVALID_EVENT_CONSUMER_REBUILD_WORKER",
  message: "The rebuild worker configuration is invalid.",
  retryable: false
};
const leaseLost: ApplicationError = {
  code: "EVENT_CONSUMER_REBUILD_LEASE_LOST",
  message: "The projection rebuild lease was lost while work was in flight.",
  retryable: true
};
const inconsistent: ApplicationError = {
  code: "EVENT_CONSUMER_REBUILD_CHECKPOINT_INCONSISTENT",
  message: "The durable rebuild cursor does not agree with the consumer checkpoint.",
  retryable: false
};

function valid(options: EventConsumerRebuildWorkerOptions): boolean {
  return typeof options.consumerId === "string" &&
    options.consumerId.trim().length > 0 &&
    options.consumerId.length <= 200 &&
    Number.isSafeInteger(options.leaseSeconds) &&
    options.leaseSeconds >= 10 &&
    options.leaseSeconds <= 3600 &&
    Number.isSafeInteger(options.batchSize) &&
    options.batchSize >= 1 &&
    options.batchSize <= 500 &&
    Number.isSafeInteger(options.maxBatches) &&
    options.maxBatches >= 1 &&
    options.maxBatches <= 100;
}

function safeCode(error: ApplicationError): string {
  return /^[A-Z0-9_]{1,96}$/.test(error.code) ? error.code : "REBUILD_FAILED";
}

function validCheckpoint(
  checkpoint: EventConsumerCheckpoint,
  consumerId: string
): boolean {
  return checkpoint.consumerId === consumerId &&
    Number.isSafeInteger(checkpoint.revision) &&
    checkpoint.revision >= 0 &&
    (checkpoint.revision === 0
      ? checkpoint.cursor === null
      : typeof checkpoint.cursor === "string" &&
        checkpoint.cursor.length > 0 &&
        checkpoint.cursor.length <= 4096);
}

/** Bounded projection rebuild; the durable checkpoint, never lease counters, is the recovery authority. */
export function createEventConsumerRebuildWorker(options: EventConsumerRebuildWorkerOptions) {
  return {
    async run(): Promise<Result<EventConsumerRebuildWorkerSummary>> {
      if (!valid(options)) return failure(invalid);

      const acquired = await options.leases.acquire({
        consumerId: options.consumerId,
        leaseSeconds: options.leaseSeconds
      });
      if (!acquired.ok) return failure(acquired.error);

      let lease = acquired.value;
      const token = lease.leaseToken;
      if (lease.consumerId !== options.consumerId ||
        lease.status !== "running" ||
        typeof token !== "string" ||
        token.length === 0) {
        return failure({
          code: "EVENT_CONSUMER_REBUILD_LEASE_INVALID",
          message: "The acquired rebuild lease is invalid.",
          retryable: false
        });
      }

      const fail = async (
        error: ApplicationError
      ): Promise<Result<EventConsumerRebuildWorkerSummary>> => {
        await options.leases.fail({
          consumerId: options.consumerId,
          leaseToken: token,
          errorCode: safeCode(error)
        });
        return failure(error);
      };

      const runLeased = async <T>(action: () => Promise<T>) => runWithLeaseHeartbeat({
        leaseDurationMs: options.leaseSeconds * 1000,
        renewLease: async () => {
          const renewed = await options.leases.renew({
            consumerId: options.consumerId,
            leaseToken: token,
            leaseSeconds: options.leaseSeconds
          });
          if (!renewed.ok) return failure(renewed.error);
          lease = renewed.value;
          return success(undefined);
        },
        action
      });

      let checkpoint = await options.checkpoints.load(options.consumerId);
      if (!checkpoint.ok) return fail(checkpoint.error);
      if (!validCheckpoint(checkpoint.value, options.consumerId)) return fail(inconsistent);

      if (checkpoint.value.revision === 0) {
        const restoration = await runLeased(() => options.restoreSnapshot(token));
        if (restoration.leaseLost) return failure(leaseLost);
        const restored = restoration.value;
        if (!restored.ok) return fail(restored.error);

        checkpoint = await options.checkpoints.load(options.consumerId);
        if (!checkpoint.ok) return fail(checkpoint.error);
        if (!validCheckpoint(checkpoint.value, options.consumerId) ||
          checkpoint.value.revision < 1 ||
          typeof checkpoint.value.cursor !== "string") {
          return fail(inconsistent);
        }
      }

      // A replay page can commit before a crash prevents the lease progress write.
      // Reconcile from the durable checkpoint, which is the recovery authority.
      if (lease.lastCursor !== checkpoint.value.cursor) {
        if (!checkpoint.value.cursor) return fail(inconsistent);
        const sync = await options.leases.recordProgress({
          consumerId: options.consumerId,
          leaseToken: token,
          cursor: checkpoint.value.cursor,
          batchesProcessed: 0,
          eventsProcessed: 0
        });
        if (!sync.ok) return fail(sync.error);
        lease = sync.value;
      }

      const consumer = options.createConsumer(token);
      let batches = 0;
      let events = 0;
      let currentCursor = checkpoint.value.cursor;
      let currentRevision = checkpoint.value.revision;

      while (batches < options.maxBatches) {
        const renewed = await options.leases.renew({
          consumerId: options.consumerId,
          leaseToken: token,
          leaseSeconds: options.leaseSeconds
        });
        if (!renewed.ok) return failure(renewed.error);
        lease = renewed.value;

        const processing = await runLeased(() => consumer.processBatch({ limit: options.batchSize }));
        if (processing.leaseLost) return failure(leaseLost);
        const processed = processing.value;
        if (!processed.ok) return fail(processed.error);
        const batch = processed.value;

        if (!Number.isSafeInteger(batch.processed) ||
          batch.processed < 0 ||
          batch.processed > options.batchSize ||
          typeof batch.hasMore !== "boolean" ||
          !Number.isSafeInteger(batch.checkpointRevision) ||
          batch.checkpointRevision < 0 ||
          (batch.checkpointCursor !== null &&
            (typeof batch.checkpointCursor !== "string" ||
              batch.checkpointCursor.length === 0 ||
              batch.checkpointCursor.length > 4096))) {
          return fail(inconsistent);
        }

        if (batch.processed === 0 &&
          (batch.hasMore ||
            batch.checkpointCursor !== currentCursor ||
            batch.checkpointRevision !== currentRevision)) {
          return fail(inconsistent);
        }

        if (batch.processed > 0 &&
          (batch.checkpointCursor === null ||
            batch.checkpointCursor === currentCursor ||
            batch.checkpointRevision <= currentRevision)) {
          return fail(inconsistent);
        }

        if (batch.processed === 0) {
          const done = await options.leases.complete({
            consumerId: options.consumerId,
            leaseToken: token
          });
          if (!done.ok) return failure(done.error);
          return success({
            status: "completed",
            batchesProcessed: batches,
            eventsProcessed: events,
            checkpointCursor: batch.checkpointCursor,
            checkpointRevision: batch.checkpointRevision,
            lease: done.value
          });
        }

        const progress = await options.leases.recordProgress({
          consumerId: options.consumerId,
          leaseToken: token,
          cursor: batch.checkpointCursor as string,
          batchesProcessed: 1,
          eventsProcessed: batch.processed
        });
        if (!progress.ok) return failure(progress.error);
        lease = progress.value;

        batches += 1;
        events += batch.processed;
        currentCursor = batch.checkpointCursor;
        currentRevision = batch.checkpointRevision;

        if (!batch.hasMore) {
          const done = await options.leases.complete({
            consumerId: options.consumerId,
            leaseToken: token
          });
          if (!done.ok) return failure(done.error);
          return success({
            status: "completed",
            batchesProcessed: batches,
            eventsProcessed: events,
            checkpointCursor: batch.checkpointCursor,
            checkpointRevision: batch.checkpointRevision,
            lease: done.value
          });
        }
      }

      const released = await options.leases.release({
        consumerId: options.consumerId,
        leaseToken: token
      });
      if (!released.ok) return failure(released.error);

      return success({
        status: "yielded",
        batchesProcessed: batches,
        eventsProcessed: events,
        checkpointCursor: currentCursor,
        checkpointRevision: currentRevision,
        lease: released.value
      });
    }
  };
}
