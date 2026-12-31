import { failure, success } from "../contracts/result.js";
import type { ApplicationError, Result } from "../contracts/result.js";
import type { EventConsumerSnapshot, EventConsumerSnapshotPort, SaveEventConsumerSnapshot } from "../ports/event-consumer-snapshot.js";
import type { PersistencePort, PersistenceSession, SqlStatement } from "../ports/persistence.js";

interface SnapshotRow extends Record<string, unknown> {
  consumer_id: string; schema_version: number; cursor: string; state: unknown; revision: number; updated_at: Date | string;
}
const CONFLICT: ApplicationError = {
  code: "EVENT_CONSUMER_SNAPSHOT_CONFLICT",
  message: "The consumer snapshot was replaced by another worker.",
  retryable: true
};
function validConsumerId(value: string): boolean {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 200;
}
function encodeState(value: unknown): string | null {
  try {
    const encoded = JSON.stringify(value);
    if (encoded === undefined || new TextEncoder().encode(encoded).byteLength > 1_048_576) return null;
    JSON.parse(encoded);
    return encoded;
  } catch { return null; }
}
function mapRow(row: SnapshotRow): Result<EventConsumerSnapshot> {
  const updatedAt = row.updated_at instanceof Date ? row.updated_at : new Date(row.updated_at);
  if (!validConsumerId(row.consumer_id) ||
      !Number.isSafeInteger(Number(row.schema_version)) || Number(row.schema_version) < 1 || Number(row.schema_version) > 32767 ||
      typeof row.cursor !== "string" || row.cursor.length < 1 || row.cursor.length > 4096 ||
      !Number.isSafeInteger(Number(row.revision)) || Number(row.revision) < 1 ||
      encodeState(row.state) === null || !Number.isFinite(updatedAt.getTime())) {
    return failure({ code: "EVENT_CONSUMER_SNAPSHOT_ROW_INVALID", message: "A persisted event-consumer snapshot could not be decoded.", retryable: false });
  }
  return success({
    consumerId: row.consumer_id, schemaVersion: Number(row.schema_version), cursor: row.cursor,
    state: row.state, revision: Number(row.revision), updatedAt: updatedAt.toISOString()
  });
}
function validateSave(input: SaveEventConsumerSnapshot): string | null {
  if (!validConsumerId(input.consumerId) || !Number.isSafeInteger(input.schemaVersion) ||
      input.schemaVersion < 1 || input.schemaVersion > 32767 ||
      typeof input.cursor !== "string" || input.cursor.length < 1 || input.cursor.length > 4096 ||
      !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 ||
      input.expectedRevision >= 2_147_483_647) return null;
  return encodeState(input.state);
}
export function createPostgresEventConsumerSnapshotAdapter(persistence: PersistencePort): EventConsumerSnapshotPort {
  return {
    async load(consumerId) {
      if (!validConsumerId(consumerId)) return failure({
        code: "INVALID_EVENT_CONSUMER_ID", message: "A non-empty consumer ID of at most 200 characters is required.", retryable: false
      });
      const result = await persistence.query<SnapshotRow>({
        text: 'SELECT "consumer_id", "schema_version", "cursor", "state", "revision", "updated_at" FROM "event_consumer_snapshots" WHERE "consumer_id" = $1',
        values: [consumerId]
      });
      if (!result.ok) return failure(result.error);
      return result.value[0] ? mapRow(result.value[0]) : success(null);
    },
    async save(input) {
      const state = validateSave(input);
      if (state === null) return failure({
        code: "INVALID_EVENT_CONSUMER_SNAPSHOT", message: "Snapshot identity, version, cursor, revision or JSON state is invalid (maximum state size is 1 MiB).", retryable: false
      });
      const result = await persistence.query<SnapshotRow>({
        text: `INSERT INTO "event_consumer_snapshots"
            ("consumer_id", "schema_version", "cursor", "state", "revision", "updated_at")
          VALUES ($1, $2, $3, $4::jsonb, 1, clock_timestamp())
          ON CONFLICT ("consumer_id") DO UPDATE SET
            "schema_version" = EXCLUDED."schema_version",
            "cursor" = EXCLUDED."cursor",
            "state" = EXCLUDED."state",
            "revision" = "event_consumer_snapshots"."revision" + 1,
            "updated_at" = clock_timestamp()
          WHERE "event_consumer_snapshots"."revision" = $5
          RETURNING "consumer_id", "schema_version", "cursor", "state", "revision", "updated_at"`,
        values: [input.consumerId, input.schemaVersion, input.cursor, state, input.expectedRevision]
      });
      if (!result.ok) return failure(result.error);
      return result.value[0] ? mapRow(result.value[0]) : failure(CONFLICT);
    }
  };
}

/** Transaction-bound adapter; snapshot writes participate in projection/checkpoint transactions. */
export function createPostgresEventConsumerSnapshotTransactionAdapter(session: PersistenceSession): EventConsumerSnapshotPort {
  const persistence: PersistencePort = {
    async query<T extends Record<string, unknown>>(statement: SqlStatement) {
      try { return success(await session.query<T>(statement)); }
      catch {
        return failure({ code: "EVENT_CONSUMER_SNAPSHOT_TRANSACTION_FAILED", message: "The transactional snapshot operation could not be completed.", retryable: true });
      }
    },
    async transaction<T>() {
      return failure({ code: "EVENT_CONSUMER_SNAPSHOT_NESTED_TRANSACTION_UNSUPPORTED", message: "A transaction-bound snapshot adapter cannot start a nested transaction.", retryable: false });
    }
  };
  return createPostgresEventConsumerSnapshotAdapter(persistence);
}
