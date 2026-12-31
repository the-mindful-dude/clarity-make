import { failure, success } from "@repo/core/client";
import type { EventHistoryPort, PersistencePort } from "@repo/core/client";
import { createPostgresEventHistoryAdapter } from "@repo/core/server";
import { createWorkerSupervisor } from "./worker-supervisor.js";
import type { WorkerSupervisor, WorkerSupervisorOptions } from "./worker-supervisor.js";

const DEFAULT_BATCH_SIZE = 1_000;
const MAX_BATCH_SIZE = 10_000;
const DEFAULT_MAX_BATCHES = 10;
const MAX_BATCHES = 100;

export interface EventHistoryRetentionResult {
  readonly prunedCount: number;
  readonly batches: number;
  readonly retainedFrom: string;
  /** False means more eligible rows remain or a concurrent prune held rows. */
  readonly complete: boolean;
}

export interface EventHistoryRetentionMaintenance {
  run(input: {
    readonly before: string;
    readonly batchSize?: number;
    readonly maxBatches?: number;
  }): Promise<import("@repo/core/client").Result<EventHistoryRetentionResult>>;
}

export function createEventHistoryRetentionMaintenance(
  history: Pick<EventHistoryPort, "pruneBefore">
): EventHistoryRetentionMaintenance {
  return {
    async run(input) {
      const batchSize = input.batchSize ?? DEFAULT_BATCH_SIZE;
      const maxBatches = input.maxBatches ?? DEFAULT_MAX_BATCHES;
      if (typeof input.before !== "string" || !Number.isFinite(Date.parse(input.before)) ||
        !Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > MAX_BATCH_SIZE ||
        !Number.isSafeInteger(maxBatches) || maxBatches < 1 || maxBatches > MAX_BATCHES) {
        return failure({
          code: "INVALID_EVENT_HISTORY_RETENTION_MAINTENANCE_INPUT",
          message: "A valid retention cutoff, batch size (1–10000), and batch count (1–100) are required.",
          retryable: false
        });
      }

      let prunedCount = 0;
      let batches = 0;
      let retainedFrom: string | null = null;
      let complete = false;
      try {
        while (batches < maxBatches) {
          const result = await history.pruneBefore({ before: input.before, limit: batchSize });
          if (!result.ok) return failure(result.error);
          if (!Number.isSafeInteger(result.value.prunedCount) || result.value.prunedCount < 0 ||
            typeof result.value.complete !== "boolean" ||
            typeof result.value.retainedFrom !== "string" ||
            !Number.isFinite(Date.parse(result.value.retainedFrom))) {
            return failure({
              code: "EVENT_HISTORY_RETENTION_RESULT_INVALID",
              message: "The event-history retention adapter returned an invalid batch result.",
              retryable: false
            });
          }
          batches += 1;
          prunedCount += result.value.prunedCount;
          retainedFrom = result.value.retainedFrom;
          complete = result.value.complete;
          if (complete || result.value.prunedCount === 0) break;
        }
        if (retainedFrom === null) {
          return failure({
            code: "EVENT_HISTORY_RETENTION_NO_PROGRESS",
            message: "Event-history retention did not execute a pruning batch.",
            retryable: true
          });
        }
        return success({ prunedCount, batches, retainedFrom, complete });
      } catch {
        return failure({
          code: "EVENT_HISTORY_RETENTION_MAINTENANCE_FAILED",
          message: "Event-history retention maintenance could not be completed.",
          retryable: true
        });
      }
    }
  };
}

/** Explicit worker composition; scheduling and cutoff policy remain deployment-owned. */
export function createPostgresEventHistoryRetentionMaintenance(
  persistence: PersistencePort
): EventHistoryRetentionMaintenance {
  return createEventHistoryRetentionMaintenance(createPostgresEventHistoryAdapter(persistence));
}


/** Supervises bounded retention passes for one explicit, stable cutoff. */
export function createEventHistoryRetentionWorkerSupervisor(worker: EventHistoryRetentionMaintenance, input: { readonly before: string; readonly batchSize?: number; readonly maxBatches?: number }, options: WorkerSupervisorOptions): WorkerSupervisor {
  return createWorkerSupervisor(() => worker.run(input), options);
}
