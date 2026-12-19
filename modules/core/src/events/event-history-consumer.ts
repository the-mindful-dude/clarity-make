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

export interface EventHistoryConsumerBatchInput {
  readonly limit: number;
}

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
  message: "The replay page did not provide a checkpoint for its processed events.",
  retryable: false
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
      const page = await options.history.replay({ after: loaded.value.cursor, limit: input.limit });
      if (!page.ok) return failure(page.error);
      if (page.value.records.length === 0) {
        return success({
          processed: 0,
          hasMore: false,
          checkpointCursor: loaded.value.cursor,
          checkpointRevision: loaded.value.revision
        });
      }
      if (!page.value.checkpointCursor) return failure(INVALID_PAGE);

      const transaction = await options.persistence.transaction(async session => {
        for (const record of page.value.records) {
          const applied = await options.apply(session, record.event);
          if (!applied.ok) throw new Error(applied.error.code);
        }
        const checkpoints = createPostgresEventConsumerCheckpointTransactionAdapter(session);
        const advanced = await checkpoints.advance({
          consumerId: options.consumerId,
          expectedRevision: loaded.value.revision,
          cursor: page.value.checkpointCursor
        });
        if (!advanced.ok) throw new Error(advanced.error.code);
        return advanced.value;
      });
      if (!transaction.ok) return failure(transaction.error);
      return success({
        processed: page.value.records.length,
        hasMore: page.value.hasMore,
        checkpointCursor: transaction.value.cursor,
        checkpointRevision: transaction.value.revision
      });
    }
  };
}
