import { failure, success } from "../contracts/result.js";
import type { ApplicationError, Result } from "../contracts/result.js";
import type { DomainEvent } from "../contracts/events.js";
import type { EventHistoryPage } from "../ports/event-history.js";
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
  readonly rebuildLeaseToken?: string;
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
function isValidReplayPage(page: EventHistoryPage, limit: number, currentCursor: string | null): boolean {
  if (!page || !Array.isArray(page.records) || page.records.length > limit ||
    typeof page.hasMore !== "boolean" ||
    typeof page.retainedFrom !== "string" || !Number.isFinite(Date.parse(page.retainedFrom)) ||
    (page.nextCursor !== null && (typeof page.nextCursor !== "string" || page.nextCursor.length === 0 || page.nextCursor.length > 4_096)) ||
    (page.checkpointCursor !== null && (typeof page.checkpointCursor !== "string" || page.checkpointCursor.length === 0 || page.checkpointCursor.length > 4_096))) {
    return false;
  }
  if (page.records.length === 0) {
    return !page.hasMore && page.nextCursor === null && page.checkpointCursor === null;
  }
  if (page.checkpointCursor === null || page.checkpointCursor === currentCursor) return false;
  if (page.hasMore ? page.nextCursor !== page.checkpointCursor : page.nextCursor !== null) return false;

  let previousSequence: string | null = null;
  const eventIds = new Set<string>();
  for (const record of page.records) {
    const event = record?.event;
    if (!record || typeof record.sequence !== "string" || !/^[1-9]\d*$/.test(record.sequence) ||
      typeof record.recordedAt !== "string" || !Number.isFinite(Date.parse(record.recordedAt)) ||
      !event || typeof event.id !== "string" || event.id.length === 0 ||
      typeof event.type !== "string" || event.type.length === 0 ||
      !Number.isSafeInteger(event.version) || event.version < 1 ||
      typeof event.occurredAt !== "string" || !Number.isFinite(Date.parse(event.occurredAt)) ||
      typeof event.correlationId !== "string" || event.correlationId.length === 0 ||
      eventIds.has(event.id)) return false;
    if (previousSequence !== null &&
      (record.sequence.length < previousSequence.length ||
        (record.sequence.length === previousSequence.length && record.sequence <= previousSequence))) return false;
    previousSequence = record.sequence;
    eventIds.add(event.id);
  }
  return true;
}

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
      if (!isValidReplayPage(page.value, input.limit, loaded.value.cursor)) return failure(INVALID_PAGE);
      const records = page.value.records;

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
        // Serialize projection application with snapshot capture/recovery for this consumer.
        await session.query({
          text: 'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
          values: [`event-consumer:${options.consumerId}`]
        });
        if (options.rebuildLeaseToken !== undefined) {
          const lease = await session.query<{ consumer_id: string }>({
            text: 'SELECT "consumer_id" FROM "event_consumer_rebuilds" WHERE "consumer_id" = $1 AND "status" = \'running\' AND "lease_token" = $2 AND "lease_expires_at" > clock_timestamp() FOR SHARE',
            values: [options.consumerId, options.rebuildLeaseToken]
          });
          if (lease.length !== 1) {
            operationError = { code: "EVENT_CONSUMER_REBUILD_LEASE_LOST", message: "The rebuild lease was lost before the replay page could be applied.", retryable: true };
            throw new Error(operationError.code);
          }
        }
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
