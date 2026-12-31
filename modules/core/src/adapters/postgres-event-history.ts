import { failure, success } from "../contracts/result.js";
import type { ApplicationError, Result } from "../contracts/result.js";
import type {
  EventHistoryPage, EventHistoryPort, EventHistoryPruneResult, EventHistoryRecord,
  PruneEventHistory, ReplayEventHistory
} from "../ports/event-history.js";
import type { PersistencePort } from "../ports/persistence.js";

interface EventHistoryCursor { readonly version: 2; readonly sequence: string; readonly eventId: string; }
interface EventHistoryRow extends Record<string, unknown> {
  event_id: string | null;
  event_type: string | null;
  event_version: number | null;
  occurred_at: Date | string | null;
  correlation_id: string | null;
  payload: unknown;
  recorded_at_cursor: string | null;
  recorded_sequence_cursor: string | null;
  retained_from: Date | string;
  cursor_expired: boolean;
}
interface EventHistoryPruneRow extends Record<string, unknown> {
  pruned_count: number | string;
  retained_from: Date | string;
  complete: boolean;
  cutoff_valid: boolean;
}
function validDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}
function encodeCursor(cursor: EventHistoryCursor): string {
  return encodeURIComponent(JSON.stringify(cursor));
}
function decodeCursor(value: string): Result<EventHistoryCursor> {
  try {
    if (value.length > 4_096) throw new Error("Cursor is too large");
    const parsed: unknown = JSON.parse(decodeURIComponent(value));
    if (
      typeof parsed !== "object" || parsed === null ||
      !("version" in parsed) || parsed.version !== 2 ||
      !("sequence" in parsed) || typeof parsed.sequence !== "string" ||
      !/^[1-9]\d*$/.test(parsed.sequence) ||
      !("eventId" in parsed) || typeof parsed.eventId !== "string" ||
      parsed.eventId.length === 0
    ) throw new Error("Invalid cursor");
    return success({ version: 2, sequence: parsed.sequence, eventId: parsed.eventId });
  } catch {
    return failure({
      code: "INVALID_EVENT_HISTORY_CURSOR",
      message: "The event-history replay cursor is invalid.",
      retryable: false
    });
  }
}
function decodePayload(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    const decoded: unknown = JSON.parse(value);
    return typeof decoded === "object" && decoded !== null ? decoded : value;
  } catch {
    return value;
  }
}

function mapHistoryRecord(row: EventHistoryRow): Result<EventHistoryRecord> {
  const occurredAt = row.occurred_at instanceof Date
    ? row.occurred_at
    : new Date(row.occurred_at ?? Number.NaN);
  if (
    typeof row.event_id !== "string" || row.event_id.length === 0 ||
    typeof row.event_type !== "string" || row.event_type.length === 0 ||
    !Number.isSafeInteger(Number(row.event_version)) || Number(row.event_version) < 1 ||
    typeof row.correlation_id !== "string" || row.correlation_id.length === 0 ||
    !validDate(occurredAt) || row.payload === undefined ||
    typeof row.recorded_at_cursor !== "string" ||
    !Number.isFinite(Date.parse(row.recorded_at_cursor)) ||
    typeof row.recorded_sequence_cursor !== "string" ||
    !/^[1-9]\d*$/.test(row.recorded_sequence_cursor)
  ) return failure({
    code: "EVENT_HISTORY_ROW_INVALID",
    message: "A persisted event-history record could not be decoded.",
    retryable: false
  });
  return success({
    event: {
      id: row.event_id, type: row.event_type, version: Number(row.event_version),
      occurredAt: occurredAt.toISOString(), correlationId: row.correlation_id, payload: decodePayload(row.payload)
    },
    sequence: row.recorded_sequence_cursor,
    recordedAt: row.recorded_at_cursor
  });
}
const CURSOR_EXPIRED: ApplicationError = {
  code: "EVENT_HISTORY_CURSOR_EXPIRED",
  message: "The replay cursor is older than the retained event-history boundary; rebuild this projection from a fresh snapshot.",
  retryable: false
};
const INVALID_LIMIT: ApplicationError = {
  code: "INVALID_EVENT_HISTORY_LIMIT",
  message: "The event-history page size must be an integer between 1 and 500.",
  retryable: false
};

export function createPostgresEventHistoryAdapter(persistence: PersistencePort): EventHistoryPort {
  return {
    async replay(input: ReplayEventHistory): Promise<Result<EventHistoryPage>> {
      if (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 500) return failure(INVALID_LIMIT);
      const decoded = input.after !== undefined && input.after !== null ? decodeCursor(input.after) : null;
      if (decoded && !decoded.ok) return decoded;
      const cursor = decoded?.ok ? decoded.value : null;
      const result = await persistence.query<EventHistoryRow>({
        text: `SELECT
            "retention"."retained_from" AS "retained_from",
            ($1::bigint IS NOT NULL AND $1::bigint < ("retention"."retained_from_sequence" - 1)) AS "cursor_expired",
            "page"."event_id", "page"."event_type", "page"."event_version",
            "page"."occurred_at", "page"."correlation_id", "page"."payload",
            to_char("page"."recorded_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "recorded_at_cursor",
            "page"."recorded_sequence"::text AS "recorded_sequence_cursor"
          FROM "event_log_retention_state" AS "retention"
          LEFT JOIN LATERAL (
            SELECT
              "event_id", "event_type", "event_version", "occurred_at",
              "correlation_id", "payload", "recorded_at", "recorded_sequence"
            FROM "event_log"
            WHERE
              (
                $1::bigint IS NULL
                AND "recorded_sequence" >= "retention"."retained_from_sequence"
              )
              OR (
                $1::bigint IS NOT NULL
                AND "recorded_sequence" > $1::bigint
              )
            ORDER BY "recorded_sequence" ASC
            LIMIT $2
          ) AS "page" ON TRUE
          WHERE "retention"."id" = 1
          ORDER BY "page"."recorded_sequence" ASC NULLS LAST`,
        values: [cursor?.sequence ?? null, input.limit + 1]
      });
      if (!result.ok) return failure(result.error);
      const first = result.value[0];
      if (!first) return failure({
        code: "EVENT_HISTORY_RETENTION_STATE_MISSING",
        message: "The event-history retention state has not been initialized.",
        retryable: false
      });
      if (first.cursor_expired) return failure(CURSOR_EXPIRED);
      const retainedFrom = first.retained_from instanceof Date
        ? first.retained_from
        : new Date(first.retained_from);
      if (!validDate(retainedFrom)) return failure({
        code: "EVENT_HISTORY_RETENTION_STATE_INVALID",
        message: "The event-history retention boundary could not be decoded.",
        retryable: false
      });
      const rows = result.value.filter(row => row.event_id !== null);
      const hasMore = rows.length > input.limit;
      const records: EventHistoryRecord[] = [];
      let lastCursor: EventHistoryCursor | null = null;
      for (const row of rows.slice(0, input.limit)) {
        const mapped = mapHistoryRecord(row);
        if (!mapped.ok) return mapped;
        records.push(mapped.value);
        lastCursor = { version: 2, sequence: mapped.value.sequence, eventId: mapped.value.event.id };
      }
      const encoded = lastCursor ? encodeCursor(lastCursor) : null;
      return success({
        records, hasMore, nextCursor: hasMore ? encoded : null,
        checkpointCursor: encoded, retainedFrom: retainedFrom.toISOString()
      });
    },

    async pruneBefore(input: PruneEventHistory): Promise<Result<EventHistoryPruneResult>> {
      if (
        typeof input.before !== "string" || !Number.isFinite(Date.parse(input.before)) ||
        !Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 10_000
      ) return failure({
        code: "INVALID_EVENT_HISTORY_RETENTION",
        message: "A valid retention cutoff and batch size between 1 and 10000 are required.",
        retryable: false
      });
      // Appends lock the same state row. A second statement sees transactions
      // that completed while this retention transaction waited for the lock.
      const transaction = await persistence.transaction(async session => {
        const locked = await session.query<{ id: number }>({
          text: 'SELECT "id" FROM "event_log_retention_state" WHERE "id" = 1 FOR UPDATE',
          values: []
        });
        if (locked.length !== 1) throw new Error("Event-history retention state is missing");
        return session.query<EventHistoryPruneRow>({
          text: `WITH "boundary" AS (
              -- Retention may only remove a contiguous sequence prefix. If the
              -- database clock moved backwards for a later append, stop before
              -- the first record at/after the cutoff rather than creating a gap.
              SELECT min("recorded_sequence") AS "first_not_eligible"
              FROM "event_log"
              WHERE "recorded_at" >= $1::timestamptz
            ),
            "candidates" AS (
              SELECT "history"."event_id"
              FROM "event_log" AS "history" CROSS JOIN "boundary"
              WHERE "history"."recorded_at" < $1::timestamptz
                AND ("boundary"."first_not_eligible" IS NULL OR
                  "history"."recorded_sequence" < "boundary"."first_not_eligible")
                AND $1::timestamptz <= clock_timestamp()
              ORDER BY "history"."recorded_sequence" ASC
              LIMIT $2
              FOR UPDATE OF "history"
            ),
            "deleted" AS (
              DELETE FROM "event_log" AS "history"
              USING "candidates"
              WHERE "history"."event_id" = "candidates"."event_id"
              RETURNING "history"."event_id"
            ),
            "remaining" AS (
              SELECT
                EXISTS (
                  SELECT 1 FROM "event_log" AS "history" CROSS JOIN "boundary"
                  WHERE "history"."recorded_at" < $1::timestamptz
                    AND ("boundary"."first_not_eligible" IS NULL OR
                      "history"."recorded_sequence" < "boundary"."first_not_eligible")
                ) AS "has_eligible",
                COALESCE(
                  (SELECT min("history"."recorded_sequence") FROM "event_log" AS "history"),
                  (SELECT "state"."last_recorded_sequence" + 1
                    FROM "event_log_retention_state" AS "state" WHERE "state"."id" = 1)
                ) AS "first_retained_sequence",
                COALESCE(
                  (SELECT min("history"."recorded_at") FROM "event_log" AS "history"),
                  $1::timestamptz
                ) AS "first_retained_at"
            ),
            "advanced" AS (
              UPDATE "event_log_retention_state" AS "state"
              SET
                "retained_from" = GREATEST("state"."retained_from", "remaining"."first_retained_at"),
                "retained_from_sequence" = GREATEST(
                  "state"."retained_from_sequence", "remaining"."first_retained_sequence"
                ),
                "updated_at" = clock_timestamp()
              FROM "remaining"
              WHERE "state"."id" = 1
              RETURNING "state"."retained_from"
            )
            SELECT
              (SELECT count(*) FROM "deleted")::integer AS "pruned_count",
              "advanced"."retained_from",
              (NOT "remaining"."has_eligible" AND $1::timestamptz <= clock_timestamp()) AS "complete",
              ($1::timestamptz <= clock_timestamp()) AS "cutoff_valid"
            FROM "advanced" CROSS JOIN "remaining"`,
          values: [input.before, input.limit]
        });
      });
      if (!transaction.ok) return failure(transaction.error);
      const row = transaction.value[0];
      if (!row) return failure({
        code: "EVENT_HISTORY_RETENTION_STATE_MISSING",
        message: "The event-history retention state has not been initialized.",
        retryable: false
      });
      if (!row.cutoff_valid) return failure({
        code: "INVALID_EVENT_HISTORY_RETENTION_CUTOFF",
        message: "The retention cutoff must not be later than the database clock.",
        retryable: false
      });
      const retainedFrom = row.retained_from instanceof Date ? row.retained_from : new Date(row.retained_from);
      const prunedCount = Number(row.pruned_count);
      if (!validDate(retainedFrom) || !Number.isSafeInteger(prunedCount) || prunedCount < 0) {
        return failure({
          code: "EVENT_HISTORY_RETENTION_RESULT_INVALID",
          message: "The event-history retention result could not be decoded.",
          retryable: false
        });
      }
      return success({ prunedCount, retainedFrom: retainedFrom.toISOString(), complete: row.complete === true });
    }
  };
}
