import { failure, success } from "../contracts/result.js";
import type { ApplicationError, Result } from "../contracts/result.js";
import type { DomainEvent } from "../contracts/events.js";
import type { EventConsumerCheckpointPort } from "../ports/event-consumer-checkpoint.js";
import type { EventHistoryPort } from "../ports/event-history.js";
import type { PersistencePort, PersistenceSession } from "../ports/persistence.js";
import { createPostgresEventConsumerCheckpointTransactionAdapter } from "../adapters/postgres-event-consumer-checkpoint.js";

export interface EventHistoryConsumerOptions {
  readonly consumerId: string;
  readonly history: EventHistoryPort;
  readonly checkpoints: EventConsumerCheckpointPort;
  readonly persistence: PersistencePort;
  /** Applies one event's projection changes using the transaction shared with checkpoint advancement. */
  readonly apply: (session: PersistenceSession, event: DomainEvent) => Promise<Result<void>>;
}

export interface EventHistoryConsumerBatchInput { readonly limit: number; }
export interface EventHistoryConsumerBatchSummary {
  readonly processed: number;
  readonly hasMore: boolean;
  readonly checkpointCursor: string | null;
  readonly checkpointRevision: number;
}

const INVALID_INPUT: ApplicationError = {
  code: "INVALID_EVENT_HISTORY_CONSUMER_INPUT",
  message: "The consumer ID and replay page size are invalid.",
  retryable: false
};
const INVALID_PAGE: ApplicationError = {
  code: "EVENT_HISTORY_CONSUMER_PAGE_INVALID",
  message: "The replay page is inconsistent or does not provide a checkpoint for its processed events.",
  retryable: false
};
const INVALID_CHECKPOINT: ApplicationError = {
  code: "EVENT_HISTORY_CONSUMER_CHECKPOINT_INVALID",
  message: "The consumer checkpoint does not match the requested consumer or has an invalid revision.",
  retryable: false
};
const PROJECTION_FAILED: ApplicationError = {
  code: "EVENT_HISTORY_PROJECTION_FAILED",
  message: "The event projection could not be applied; the replay page was rolled back.",
  retryable: true
};

/**
 * Applies one bounded replay page and advances its durable checkpoint in the
 * same database transaction. A failed projection or stale checkpoint aborts
 * the transaction, so the page is safe to retry.
 */
export function createEventHistoryConsumer(options: EventHistoryConsumerOptions) {
  return {
    async processBatch(input: EventHistoryConsumerBatchInput): Promise<Result<EventHistoryConsumerBatchSummary>> {
      if (typeof options.consumerId !== "string" || options.consumerId.trim().length === 0 ||
        options.consumerId.length > 200 || !Number.isSafeInteger(input.limit) ||
        input.limit < 1 || input.limit > 500) return failure(INVALID_INPUT);

      const loaded = await options.checkpoints.load(options.consumerId);
      if (!loaded.ok) return failure(loaded.error);
      if (loaded.value.consumerId !== options.consumerId ||
        !Number.isSafeInteger(loaded.value.revision) || loaded.value.revision < 0 ||
        (loaded.value.revision === 0 && loaded.value.cursor !== null) ||
        (loaded.value.revision > 0 && (typeof loaded.value.cursor !== "string" || loaded.value.cursor.length === 0))) {
        return failure(INVALID_CHECKPOINT);
      }

      const page = await options.history.replay({ after: loaded.value.cursor, limit: input.limit });
      if (!page.ok) return failure(page.error);
      const records = page.value.records;
      if (!Array.isArray(records) || records.length > input.limit ||
        (records.length === 0 && page.value.hasMore) ||
        (records.length > 0 && (typeof page.value.checkpointCursor !== "string" ||
          page.value.checkpointCursor.length === 0)) ||
        (page.value.hasMore && (typeof page.value.nextCursor !== "string" ||
          page.value.nextCursor.length === 0))) return failure(INVALID_PAGE);

      if (records.length === 0) {
        return success({
          processed: 0,
          hasMore: false,
          checkpointCursor: loaded.value.cursor,
          checkpointRevision: loaded.value.revision
        });
      }

      let operationError: ApplicationError | null = null;
      const transaction = await options.persistence.transaction(async session => {
        for (const record of records) {
          let applied: Result<void>;
          try {
            applied = await options.apply(session, record.event);
          } catch {
            operationError = PROJECTION_FAILED;
            throw new Error(PROJECTION_FAILED.code);
          }
          if (!applied.ok) {
            operationError = applied.error;
            throw new Error(applied.error.code);
          }
        }
        const checkpoints = createPostgresEventConsumerCheckpointTransactionAdapter(session);
        const advanced = await checkpoints.advance({
          consumerId: options.consumerId,
          expectedRevision: loaded.value.revision,
          cursor: page.value.checkpointCursor as string
        });
        if (!advanced.ok) {
          operationError = advanced.error;
          throw new Error(advanced.error.code);
        }
        return advanced.value;
      });
      if (!transaction.ok) return failure(operationError ?? transaction.error);
      return success({
        processed: records.length,
        hasMore: page.value.hasMore,
        checkpointCursor: transaction.value.cursor,
        checkpointRevision: transaction.value.revision
      });
    }
  };
}
