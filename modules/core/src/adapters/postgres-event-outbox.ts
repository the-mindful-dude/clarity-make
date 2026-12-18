import { failure, success } from "../contracts/result.js";
import type { ApplicationError, Result } from "../contracts/result.js";
import type { DomainEvent } from "../contracts/events.js";
import type {
  EventOutboxPort,
  LeasedOutboxEvent,
  PublishedOutboxEventPage,
  ReplayPublishedEvents
} from "../ports/event-outbox.js";
import type { PersistencePort, PersistenceSession, SqlStatement } from "../ports/persistence.js";

interface OutboxRow extends Record<string, unknown> {
  id: string;
  event_type: string;
  event_version: number;
  occurred_at: Date | string;
  correlation_id: string;
  payload: unknown;
  lease_token: string;
  attempts: number;
}

interface PublishedOutboxRow extends Record<string, unknown> {
  id: string;
  event_type: string;
  event_version: number;
  occurred_at: Date | string;
  correlation_id: string;
  payload: unknown;
  published_at: Date | string;
  published_at_cursor: string;
}

interface EventReplayPosition {
  readonly version: 1;
  readonly publishedAt: string;
  readonly eventId: string;
}

function encodeReplayCursor(position: EventReplayPosition): string {
  return encodeURIComponent(JSON.stringify(position));
}

function decodeReplayCursor(cursor: string): Result<EventReplayPosition> {
  try {
    if (cursor.length > 2_048) throw new Error("Cursor is too large");
    const parsed: unknown = JSON.parse(decodeURIComponent(cursor));
    if (
      typeof parsed !== "object" || parsed === null ||
      !("version" in parsed) || parsed.version !== 1 ||
      !("publishedAt" in parsed) || typeof parsed.publishedAt !== "string" ||
      !("eventId" in parsed) || typeof parsed.eventId !== "string" || parsed.eventId.length === 0 ||
      !Number.isFinite(Date.parse(parsed.publishedAt))
    ) {
      throw new Error("Invalid cursor");
    }
    return success({ version: 1, publishedAt: parsed.publishedAt, eventId: parsed.eventId });
  } catch {
    return failure({
      code: "INVALID_EVENT_REPLAY_CURSOR",
      message: "The published-event replay cursor is invalid.",
      retryable: false
    });
  }
}

function mapPublishedEvent(row: PublishedOutboxRow): Result<{ event: DomainEvent; publishedAt: Date }> {
  const occurredAt = row.occurred_at instanceof Date ? row.occurred_at : new Date(row.occurred_at);
  const publishedAt = row.published_at instanceof Date ? row.published_at : new Date(row.published_at);
  if (
    typeof row.id !== "string" || row.id.length === 0 ||
    typeof row.event_type !== "string" || row.event_type.length === 0 ||
    !Number.isSafeInteger(Number(row.event_version)) || Number(row.event_version) < 1 ||
    typeof row.correlation_id !== "string" || row.correlation_id.length === 0 ||
    !validDate(occurredAt) || !validDate(publishedAt) ||
    row.payload === undefined
  ) {
    return failure({
      code: "OUTBOX_ROW_INVALID",
      message: "A persisted published event could not be decoded.",
      retryable: false
    });
  }
  return success({
    event: {
      id: row.id,
      type: row.event_type,
      version: Number(row.event_version),
      occurredAt: occurredAt.toISOString(),
      correlationId: row.correlation_id,
      payload: decodePayload(row.payload)
    },
    publishedAt
  });
}

const LEASE_LOST: ApplicationError = {
  code: "OUTBOX_LEASE_LOST",
  message: "The outbox lease is no longer owned by this worker.",
  retryable: false
};

const INVALID_EVENT: ApplicationError = {
  code: "INVALID_OUTBOX_EVENT",
  message: "The event does not satisfy the durable outbox contract.",
  retryable: false
};

const EVENT_ID_CONFLICT: ApplicationError = {
  code: "OUTBOX_EVENT_ID_CONFLICT",
  message: "An event with this ID already exists with different contents.",
  retryable: false
};

function validDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

/**
 * Older releases passed JSON text to a ::jsonb parameter, which PostgreSQL
 * stored as a JSON string scalar. Decode those legacy object/array payloads
 * while leaving legitimate scalar payloads untouched.
 */
function decodePayload(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    const decoded: unknown = JSON.parse(value);
    return typeof decoded === "object" && decoded !== null ? decoded : value;
  } catch {
    return value;
  }
}

function serializeEvent(event: DomainEvent): Result<string> {
  if (
    !event ||
    typeof event.id !== "string" || event.id.length === 0 ||
    typeof event.type !== "string" || event.type.length === 0 ||
    !Number.isSafeInteger(event.version) || event.version < 1 ||
    typeof event.correlationId !== "string" || event.correlationId.length === 0 ||
    typeof event.occurredAt !== "string" ||
    !Number.isFinite(Date.parse(event.occurredAt))
  ) {
    return failure(INVALID_EVENT);
  }

  try {
    const payload = JSON.stringify(event.payload);
    if (payload === undefined) return failure(INVALID_EVENT);
    return success(payload);
  } catch {
    return failure(INVALID_EVENT);
  }
}

function mapLeasedEvent(row: OutboxRow): Result<LeasedOutboxEvent> {
  const occurredAtDate = row.occurred_at instanceof Date
    ? row.occurred_at
    : new Date(row.occurred_at);

  if (
    !validDate(occurredAtDate) ||
    typeof row.id !== "string" || row.id.length === 0 ||
    typeof row.event_type !== "string" || row.event_type.length === 0 ||
    !Number.isSafeInteger(Number(row.event_version)) || Number(row.event_version) < 1 ||
    typeof row.correlation_id !== "string" || row.correlation_id.length === 0 ||
    typeof row.lease_token !== "string" || row.lease_token.length === 0 ||
    !Number.isSafeInteger(Number(row.attempts)) || Number(row.attempts) < 1 ||
    !Number.isFinite(occurredAtDate.getTime())
  ) {
    return failure({
      code: "OUTBOX_ROW_INVALID",
      message: "A persisted outbox record could not be decoded.",
      retryable: false
    });
  }

  return success({
    event: {
      id: row.id,
      type: row.event_type,
      version: Number(row.event_version),
      occurredAt: occurredAtDate.toISOString(),
      correlationId: row.correlation_id,
      payload: decodePayload(row.payload)
    },
    leaseToken: row.lease_token,
    attempts: Number(row.attempts)
  });
}

async function claimOutboxEvents(
  persistence: PersistencePort,
  input: { readonly limit: number; readonly leaseDurationMs: number; readonly maxAttempts: number }
): Promise<Result<import("../ports/event-outbox.js").ClaimedOutboxBatch>> {
  if (!Number.isSafeInteger(input.limit) || input.limit < 1 ||
    !Number.isFinite(input.leaseDurationMs) || input.leaseDurationMs <= 0 ||
    !Number.isSafeInteger(input.maxAttempts) || input.maxAttempts < 1 || input.maxAttempts > 20) {
    return failure({ code: "INVALID_OUTBOX_CLAIM", message: "The outbox claim limit and lease duration must be valid.", retryable: false });
  }
      const result = await persistence.query<OutboxRow & { exhausted_count: number | string }>({
        text: `WITH "exhausted" AS (
          UPDATE "event_outbox"
          SET "status" = 'failed',
              "failure_code" = 'EVENT_OUTBOX_ATTEMPTS_EXHAUSTED',
              "lease_token" = NULL,
              "lease_expires_at" = NULL
          WHERE "attempts" >= $3
            AND (
              "status" = 'pending'
              OR ("status" = 'processing' AND "lease_expires_at" <= clock_timestamp())
            )
          RETURNING "id"
        ),
        "candidates" AS (
          SELECT "id"
          FROM "event_outbox"
          WHERE "attempts" < $3
            AND (
              ("status" = 'pending' AND "available_at" <= clock_timestamp())
              OR ("status" = 'processing' AND "lease_expires_at" <= clock_timestamp())
            )
          ORDER BY
            CASE WHEN "status" = 'pending' THEN "available_at" ELSE "lease_expires_at" END,
            "created_at",
            "id"
          LIMIT $1
          FOR UPDATE SKIP LOCKED
        ),
        "claimed" AS (
          UPDATE "event_outbox" AS "outbox"
          SET
            "status" = 'processing',
            "attempts" = "outbox"."attempts" + 1,
            "lease_token" = gen_random_uuid(),
            "lease_expires_at" = clock_timestamp() + ($2::double precision * interval '1 millisecond'),
            "failure_code" = NULL
          FROM "candidates"
          WHERE "outbox"."id" = "candidates"."id"
          RETURNING
            "outbox"."id",
            "outbox"."event_type",
            "outbox"."event_version",
            "outbox"."occurred_at",
            "outbox"."correlation_id",
            "outbox"."payload",
            "outbox"."lease_token",
            "outbox"."attempts"
        )
        SELECT "claimed".*, CAST((SELECT COUNT(*) FROM "exhausted") AS integer) AS "exhausted_count"
        FROM "claimed"
        RIGHT JOIN (SELECT 1) AS "summary" ON TRUE`,
        values: [input.limit, input.leaseDurationMs, input.maxAttempts]
      });

  if (!result.ok) return failure(result.error);
  const records: LeasedOutboxEvent[] = [];
  let exhaustedCount: number | undefined;
  for (const row of result.value) {
    const parsedCount = Number(row.exhausted_count);
    if (!Number.isSafeInteger(parsedCount) || parsedCount < 0 ||
      (exhaustedCount !== undefined && exhaustedCount !== parsedCount)) {
      return failure({ code: "OUTBOX_ROW_INVALID", message: "The outbox claim summary could not be decoded.", retryable: false });
    }
    exhaustedCount = parsedCount;
    if (row.id == null) continue;
    const mapped = mapLeasedEvent(row);
    if (!mapped.ok) return mapped;
    records.push(mapped.value);
  }
  return success({ events: records, exhaustedCount: exhaustedCount ?? 0 });
}

import { failure, success } from "../contracts/result.js";
import type { ApplicationError, Result } from "../contracts/result.js";
import type { DomainEvent } from "../contracts/events.js";
import type {
  EventOutboxPort,
  LeasedOutboxEvent,
  PublishedOutboxEventPage,
  ReplayPublishedEvents
} from "../ports/event-outbox.js";
import type { PersistencePort, PersistenceSession, SqlStatement } from "../ports/persistence.js";

interface OutboxRow extends Record<string, unknown> {
  id: string;
  event_type: string;
  event_version: number;
  occurred_at: Date | string;
  correlation_id: string;
  payload: unknown;
  lease_token: string;
  attempts: number;
}

interface PublishedOutboxRow extends Record<string, unknown> {
  id: string;
  event_type: string;
  event_version: number;
  occurred_at: Date | string;
  correlation_id: string;
  payload: unknown;
  published_at: Date | string;
  published_at_cursor: string;
}

interface EventReplayPosition {
  readonly version: 1;
  readonly publishedAt: string;
  readonly eventId: string;
}

function encodeReplayCursor(position: EventReplayPosition): string {
  return encodeURIComponent(JSON.stringify(position));
}

function decodeReplayCursor(cursor: string): Result<EventReplayPosition> {
  try {
    if (cursor.length > 2_048) throw new Error("Cursor is too large");
    const parsed: unknown = JSON.parse(decodeURIComponent(cursor));
    if (
      typeof parsed !== "object" || parsed === null ||
      !("version" in parsed) || parsed.version !== 1 ||
      !("publishedAt" in parsed) || typeof parsed.publishedAt !== "string" ||
      !("eventId" in parsed) || typeof parsed.eventId !== "string" || parsed.eventId.length === 0 ||
      !Number.isFinite(Date.parse(parsed.publishedAt))
    ) {
      throw new Error("Invalid cursor");
    }
    return success({ version: 1, publishedAt: parsed.publishedAt, eventId: parsed.eventId });
  } catch {
    return failure({
      code: "INVALID_EVENT_REPLAY_CURSOR",
      message: "The published-event replay cursor is invalid.",
      retryable: false
    });
  }
}

function mapPublishedEvent(row: PublishedOutboxRow): Result<{ event: DomainEvent; publishedAt: Date }> {
  const occurredAt = row.occurred_at instanceof Date ? row.occurred_at : new Date(row.occurred_at);
  const publishedAt = row.published_at instanceof Date ? row.published_at : new Date(row.published_at);
  if (
    typeof row.id !== "string" || row.id.length === 0 ||
    typeof row.event_type !== "string" || row.event_type.length === 0 ||
    !Number.isSafeInteger(Number(row.event_version)) || Number(row.event_version) < 1 ||
    typeof row.correlation_id !== "string" || row.correlation_id.length === 0 ||
    !validDate(occurredAt) || !validDate(publishedAt) ||
    row.payload === undefined
  ) {
    return failure({
      code: "OUTBOX_ROW_INVALID",
      message: "A persisted published event could not be decoded.",
      retryable: false
    });
  }
  return success({
    event: {
      id: row.id,
      type: row.event_type,
      version: Number(row.event_version),
      occurredAt: occurredAt.toISOString(),
      correlationId: row.correlation_id,
      payload: decodePayload(row.payload)
    },
    publishedAt
  });
}

const LEASE_LOST: ApplicationError = {
  code: "OUTBOX_LEASE_LOST",
  message: "The outbox lease is no longer owned by this worker.",
  retryable: false
};

const INVALID_EVENT: ApplicationError = {
  code: "INVALID_OUTBOX_EVENT",
  message: "The event does not satisfy the durable outbox contract.",
  retryable: false
};

const EVENT_ID_CONFLICT: ApplicationError = {
  code: "OUTBOX_EVENT_ID_CONFLICT",
  message: "An event with this ID already exists with different contents.",
  retryable: false
};

function validDate(value: Date): boolean {
  return value instanceof Date && Number.isFinite(value.getTime());
}

/**
 * Older releases passed JSON text to a ::jsonb parameter, which PostgreSQL
 * stored as a JSON string scalar. Decode those legacy object/array payloads
 * while leaving legitimate scalar payloads untouched.
 */
function decodePayload(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    const decoded: unknown = JSON.parse(value);
    return typeof decoded === "object" && decoded !== null ? decoded : value;
  } catch {
    return value;
  }
}

function serializeEvent(event: DomainEvent): Result<string> {
  if (
    !event ||
    typeof event.id !== "string" || event.id.length === 0 ||
    typeof event.type !== "string" || event.type.length === 0 ||
    !Number.isSafeInteger(event.version) || event.version < 1 ||
    typeof event.correlationId !== "string" || event.correlationId.length === 0 ||
    typeof event.occurredAt !== "string" ||
    !Number.isFinite(Date.parse(event.occurredAt))
  ) {
    return failure(INVALID_EVENT);
  }

  try {
    const payload = JSON.stringify(event.payload);
    if (payload === undefined) return failure(INVALID_EVENT);
    return success(payload);
  } catch {
    return failure(INVALID_EVENT);
  }
}

function mapLeasedEvent(row: OutboxRow): Result<LeasedOutboxEvent> {
  const occurredAtDate = row.occurred_at instanceof Date
    ? row.occurred_at
    : new Date(row.occurred_at);

  if (
    !validDate(occurredAtDate) ||
    typeof row.id !== "string" || row.id.length === 0 ||
    typeof row.event_type !== "string" || row.event_type.length === 0 ||
    !Number.isSafeInteger(Number(row.event_version)) || Number(row.event_version) < 1 ||
    typeof row.correlation_id !== "string" || row.correlation_id.length === 0 ||
    typeof row.lease_token !== "string" || row.lease_token.length === 0 ||
    !Number.isSafeInteger(Number(row.attempts)) || Number(row.attempts) < 1 ||
    !Number.isFinite(occurredAtDate.getTime())
  ) {
    return failure({
      code: "OUTBOX_ROW_INVALID",
      message: "A persisted outbox record could not be decoded.",
      retryable: false
    });
  }

  return success({
    event: {
      id: row.id,
      type: row.event_type,
      version: Number(row.event_version),
      occurredAt: occurredAtDate.toISOString(),
      correlationId: row.correlation_id,
      payload: decodePayload(row.payload)
    },
    leaseToken: row.lease_token,
    attempts: Number(row.attempts)
  });
}

/**
 * PostgreSQL implementation of the durable outbox port.
 *
 * Claims use one atomic UPDATE ... RETURNING statement over rows selected with
 * FOR UPDATE SKIP LOCKED. All acknowledgements are fenced by the lease token
 * and an unexpired lease, preventing stale workers from changing newer claims.
 */
export function createPostgresEventOutboxAdapter(
  persistence: PersistencePort
): EventOutboxPort {
  return {
    async enqueue(event) {
      const serialized = serializeEvent(event);
      if (!serialized.ok) return serialized;

      const result = await persistence.query<{ accepted: boolean; history_recorded: boolean }>({
        text: `WITH "event_clock" AS MATERIALIZED (
            UPDATE "event_log_retention_state"
            SET
              "last_recorded_at" = GREATEST(
                clock_timestamp(),
                "last_recorded_at" + interval '1 microsecond',
                "retained_from" + interval '1 microsecond'
              ),
              "last_recorded_sequence" = "last_recorded_sequence" + 1,
              "updated_at" = clock_timestamp()
            WHERE "id" = 1
            RETURNING "last_recorded_at", "last_recorded_sequence"
          ),
          "input" AS MATERIALIZED (
            SELECT
              $1::text AS "id", $2::text AS "event_type", $3::integer AS "event_version",
              $4::timestamptz AS "occurred_at", $5::text AS "correlation_id",
              $6::jsonb AS "payload",
              "event_clock"."last_recorded_at" AS "recorded_at",
              "event_clock"."last_recorded_sequence" AS "recorded_sequence"
            FROM "event_clock"
            WHERE NOT EXISTS (
              SELECT 1 FROM "event_log" AS "history"
              WHERE "history"."event_id" = $1
                AND (
                  "history"."event_type" IS DISTINCT FROM $2
                  OR "history"."event_version" IS DISTINCT FROM $3
                  OR "history"."occurred_at" IS DISTINCT FROM $4::timestamptz
                  OR "history"."correlation_id" IS DISTINCT FROM $5
                  OR "history"."payload" IS DISTINCT FROM $6::jsonb
                )
            )
          ),
          "accepted" AS (
            INSERT INTO "event_outbox"
              ("id", "event_type", "event_version", "occurred_at", "correlation_id", "payload")
            SELECT "id", "event_type", "event_version", "occurred_at", "correlation_id", "payload"
            FROM "input"
            ON CONFLICT ("id") DO UPDATE
            SET "id" = "event_outbox"."id"
            WHERE
              "event_outbox"."event_type" = EXCLUDED."event_type"
              AND "event_outbox"."event_version" = EXCLUDED."event_version"
              AND "event_outbox"."occurred_at" = EXCLUDED."occurred_at"
              AND "event_outbox"."correlation_id" = EXCLUDED."correlation_id"
              AND "event_outbox"."payload" = EXCLUDED."payload"
            RETURNING "id"
          ),
          "archived" AS (
            INSERT INTO "event_log"
              ("event_id", "event_type", "event_version", "occurred_at", "correlation_id", "payload", "recorded_at", "recorded_sequence")
            SELECT
              "input"."id", "input"."event_type", "input"."event_version",
              "input"."occurred_at", "input"."correlation_id", "input"."payload",
              "input"."recorded_at", "input"."recorded_sequence"
            FROM "input"
            INNER JOIN "accepted" ON "accepted"."id" = "input"."id"
            ON CONFLICT ("event_id") DO NOTHING
            RETURNING "event_id"
          ),
          "history_matches" AS (
            SELECT "event_id" FROM "event_log"
            WHERE "event_id" = $1
              AND "event_type" = $2
              AND "event_version" = $3
              AND "occurred_at" = $4::timestamptz
              AND "correlation_id" = $5
              AND "payload" = $6::jsonb
          )
          SELECT
            EXISTS (SELECT 1 FROM "accepted") AS "accepted",
            (
              EXISTS (SELECT 1 FROM "archived")
              OR EXISTS (SELECT 1 FROM "history_matches")
            ) AS "history_recorded"`,
        values: [
          event.id, event.type, event.version,
          new Date(event.occurredAt), event.correlationId, JSON.parse(serialized.value) as unknown
        ]
      });
      if (!result.ok) return failure(result.error);
      const row = result.value[0];
      return row?.accepted === true && row.history_recorded === true
        ? success(undefined)
        : failure(EVENT_ID_CONFLICT);
    },

    async claim(input) {
      const result = await claimOutboxEvents(persistence, input);
      return result.ok ? success(result.value.events) : failure(result.error);
    },

    async claimWithSummary(input) {
      return claimOutboxEvents(persistence, input);
    },

    async replayPublished(input: ReplayPublishedEvents): Promise<Result<PublishedOutboxEventPage>> {
      if (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 500) {
        return failure({
          code: "INVALID_EVENT_REPLAY_LIMIT",
          message: "The replay page size must be an integer between 1 and 500.",
          retryable: false
        });
      }

      const position = input.after !== undefined && input.after !== null
        ? decodeReplayCursor(input.after)
        : null;
      if (position && !position.ok) return position;

      const cursor = position?.ok ? position.value : null;
      const result = await persistence.query<PublishedOutboxRow>({
        text: `SELECT
            "id", "event_type", "event_version", "occurred_at",
            "correlation_id", "payload", "published_at",
            to_char("published_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "published_at_cursor"
          FROM "event_outbox"
          WHERE "status" = 'published'
            AND (
              $1::timestamptz IS NULL
              OR "published_at" > $1::timestamptz
              OR ("published_at" = $1::timestamptz AND "id" > $2::text)
            )
          ORDER BY "published_at" ASC, "id" ASC
          LIMIT $3`,
        values: [cursor?.publishedAt ?? null, cursor?.eventId ?? null, input.limit + 1]
      });
      if (!result.ok) return failure(result.error);

      const hasMore = result.value.length > input.limit;
      const rows = result.value.slice(0, input.limit);
      const events: DomainEvent[] = [];
      let lastPosition: EventReplayPosition | null = null;
      for (const row of rows) {
        const mapped = mapPublishedEvent(row);
        if (!mapped.ok) return mapped;
        events.push(mapped.value.event);
        lastPosition = {
          version: 1,
          publishedAt: row.published_at_cursor,
          eventId: mapped.value.event.id
        };
      }

      return success({
        events,
        hasMore,
        nextCursor: hasMore && lastPosition ? encodeReplayCursor(lastPosition) : null,
        checkpointCursor: lastPosition ? encodeReplayCursor(lastPosition) : null
      });
    },

    async markPublished(eventId, leaseToken) {
      const result = await persistence.query({
        text: `UPDATE "event_outbox"
          SET "status" = 'published',
              "published_at" = clock_timestamp(),
              "lease_token" = NULL,
              "lease_expires_at" = NULL,
              "failure_code" = NULL
          WHERE "id" = $1
            AND "status" = 'processing'
            AND "lease_token" = $2
            AND "lease_expires_at" > clock_timestamp()
          RETURNING "id"`,
        values: [eventId, leaseToken]
      });
      return result.ok
        ? result.value.length === 1 ? success(undefined) : failure(LEASE_LOST)
        : failure(result.error);
    },

    async reschedule(eventId, leaseToken, delayMs, failureCode) {
      if (!Number.isFinite(delayMs) || delayMs < 0 || failureCode.length === 0) {
        return failure({
          code: "INVALID_OUTBOX_RESCHEDULE",
          message: "A non-negative retry delay and failure code are required.",
          retryable: false
        });
      }
      const result = await persistence.query({
        text: `UPDATE "event_outbox"
          SET "status" = 'pending',
              "available_at" = clock_timestamp() + ($3::double precision * interval '1 millisecond'),
              "lease_token" = NULL,
              "lease_expires_at" = NULL,
              "failure_code" = $4
          WHERE "id" = $1
            AND "status" = 'processing'
            AND "lease_token" = $2
            AND "lease_expires_at" > clock_timestamp()
          RETURNING "id"`,
        values: [eventId, leaseToken, delayMs, failureCode]
      });
      return result.ok
        ? result.value.length === 1 ? success(undefined) : failure(LEASE_LOST)
        : failure(result.error);
    },

    async markFailed(eventId, leaseToken, failureCode) {
      if (failureCode.length === 0) {
        return failure({
          code: "INVALID_OUTBOX_FAILURE",
          message: "A terminal failure code is required.",
          retryable: false
        });
      }
      const result = await persistence.query({
        text: `UPDATE "event_outbox"
          SET "status" = 'failed',
              "lease_token" = NULL,
              "lease_expires_at" = NULL,
              "failure_code" = $3
          WHERE "id" = $1
            AND "status" = 'processing'
            AND "lease_token" = $2
            AND "lease_expires_at" > clock_timestamp()
          RETURNING "id"`,
        values: [eventId, leaseToken, failureCode]
      });
      return result.ok
        ? result.value.length === 1 ? success(undefined) : failure(LEASE_LOST)
        : failure(result.error);
    }
  };
}


/**
 * Creates an outbox adapter bound to an existing persistence transaction.
 *
 * Use this inside PersistencePort.transaction when the event must commit or
 * roll back atomically with the domain write. A failed Result must be thrown
 * or otherwise abort the surrounding transaction by the caller.
 */
export function createPostgresEventOutboxTransactionAdapter(
  session: PersistenceSession
): EventOutboxPort {
  const transactionPersistence: PersistencePort = {
    async query<T extends Record<string, unknown>>(statement: SqlStatement) {
      try {
        return success(await session.query<T>(statement));
      } catch {
        return failure({
          code: "OUTBOX_TRANSACTION_QUERY_FAILED",
          message: "The transactional outbox operation could not be completed.",
          retryable: true
        });
      }
    },
    async transaction<T>() {
      return failure({
        code: "OUTBOX_NESTED_TRANSACTION_UNSUPPORTED",
        message: "The transaction-bound outbox adapter cannot start a nested transaction.",
        retryable: false
      });
    }
  };
  return createPostgresEventOutboxAdapter(transactionPersistence);
}
