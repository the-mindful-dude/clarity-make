import { failure, success } from "../contracts/result.js";
import type { ApplicationError, Result } from "../contracts/result.js";
import type {
  AdvanceEventConsumerCheckpoint,
  EventConsumerCheckpoint,
  EventConsumerCheckpointPort
} from "../ports/event-consumer-checkpoint.js";
import type { PersistencePort, PersistenceSession, SqlStatement } from "../ports/persistence.js";

interface CheckpointRow extends Record<string, unknown> {
  consumer_id: string;
  cursor: string | null;
  revision: number;
  updated_at: Date | string;
}

const CHECKPOINT_CONFLICT: ApplicationError = {
  code: "EVENT_CONSUMER_CHECKPOINT_CONFLICT",
  message: "The consumer checkpoint was advanced by another worker.",
  retryable: true
};

function mapCheckpoint(row: CheckpointRow): Result<EventConsumerCheckpoint> {
  const updatedAt = row.updated_at instanceof Date ? row.updated_at : new Date(row.updated_at);
  if (
    typeof row.consumer_id !== "string" || row.consumer_id.length === 0 ||
    (row.cursor !== null && (typeof row.cursor !== "string" || row.cursor.length === 0)) ||
    !Number.isSafeInteger(Number(row.revision)) || Number(row.revision) < 0 ||
    (Number(row.revision) === 0 && row.cursor !== null) ||
    (Number(row.revision) > 0 && row.cursor === null) ||
    !Number.isFinite(updatedAt.getTime())
  ) {
    return failure({
      code: "EVENT_CONSUMER_CHECKPOINT_ROW_INVALID",
      message: "A persisted consumer checkpoint could not be decoded.",
      retryable: false
    });
  }
  return success({
    consumerId: row.consumer_id,
    cursor: row.cursor,
    revision: Number(row.revision),
    updatedAt: updatedAt.toISOString()
  });
}

function validateConsumerId(consumerId: string): boolean {
  return typeof consumerId === "string" && consumerId.trim().length > 0 && consumerId.length <= 200;
}

function validateAdvance(input: AdvanceEventConsumerCheckpoint): boolean {
  return validateConsumerId(input.consumerId) &&
    Number.isSafeInteger(input.expectedRevision) &&
    input.expectedRevision >= 0 &&
    typeof input.cursor === "string" &&
    input.cursor.length > 0 &&
    input.cursor.length <= 2_048;
}

/** PostgreSQL compare-and-set storage for durable event consumer progress. */
export function createPostgresEventConsumerCheckpointAdapter(
  persistence: PersistencePort
): EventConsumerCheckpointPort {
  return {
    async load(consumerId) {
      if (!validateConsumerId(consumerId)) {
        return failure({
          code: "INVALID_EVENT_CONSUMER_ID",
          message: "A non-empty consumer ID of at most 200 characters is required.",
          retryable: false
        });
      }
      const result = await persistence.query<CheckpointRow>({
        text: `SELECT "consumer_id", "cursor", "revision", "updated_at"
          FROM "event_consumer_checkpoints"
          WHERE "consumer_id" = $1`,
        values: [consumerId]
      });
      if (!result.ok) return failure(result.error);
      const row = result.value[0];
      if (!row) {
        return success({
          consumerId,
          cursor: null,
          revision: 0,
          updatedAt: null
        });
      }
      return mapCheckpoint(row);
    },

    async advance(input) {
      if (!validateAdvance(input)) {
        return failure({
          code: "INVALID_EVENT_CONSUMER_CHECKPOINT",
          message: "The consumer ID, expected revision, and replay cursor are invalid.",
          retryable: false
        });
      }
      const result = await persistence.query<CheckpointRow>({
        text: `INSERT INTO "event_consumer_checkpoints"
            ("consumer_id", "cursor", "revision", "updated_at")
          SELECT $1, $3, 1, clock_timestamp()
          WHERE $2 = 0 OR EXISTS (
            SELECT 1
            FROM "event_consumer_checkpoints" AS "existing"
            WHERE "existing"."consumer_id" = $1
          )
          ON CONFLICT ("consumer_id") DO UPDATE
          SET
            "cursor" = EXCLUDED."cursor",
            "revision" = "event_consumer_checkpoints"."revision" + 1,
            "updated_at" = clock_timestamp()
          WHERE "event_consumer_checkpoints"."revision" = $2
          RETURNING "consumer_id", "cursor", "revision", "updated_at"`,
        values: [input.consumerId, input.expectedRevision, input.cursor]
      });
      if (!result.ok) return failure(result.error);
      const row = result.value[0];
      return row ? mapCheckpoint(row) : failure(CHECKPOINT_CONFLICT);
    }
  };
}

/**
 * Reuses the caller's transaction for checkpoint advancement.
 * Projection writes and this adapter's advance() therefore commit or roll back together.
 */
export function createPostgresEventConsumerCheckpointTransactionAdapter(
  session: PersistenceSession
): EventConsumerCheckpointPort {
  const transactionPersistence: PersistencePort = {
    async query<T extends Record<string, unknown>>(statement: SqlStatement) {
      try {
        return success(await session.query<T>(statement));
      } catch {
        return failure({
          code: "EVENT_CONSUMER_CHECKPOINT_TRANSACTION_FAILED",
          message: "The transactional consumer checkpoint operation could not be completed.",
          retryable: true
        });
      }
    },
    async transaction<T>() {
      return failure({
        code: "EVENT_CONSUMER_CHECKPOINT_NESTED_TRANSACTION_UNSUPPORTED",
        message: "The transaction-bound checkpoint adapter cannot start a nested transaction.",
        retryable: false
      });
    }
  };
  return createPostgresEventConsumerCheckpointAdapter(transactionPersistence);
}
