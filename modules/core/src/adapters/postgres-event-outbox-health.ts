import { failure } from "../contracts/result.js";
import type { Result } from "../contracts/result.js";
import type { PersistencePort } from "../ports/persistence.js";
import type { EventOutboxHealthReader, EventOutboxHealthSnapshot } from "../ports/event-outbox.js";

interface HealthRow extends Record<string, unknown> {
  pending_count: unknown;
  processing_count: unknown;
  published_count: unknown;
  failed_count: unknown;
  ready_pending_count: unknown;
  expired_lease_count: unknown;
  retry_exhausted_count: unknown;
  oldest_pending_age_ms: unknown;
  oldest_processing_age_ms: unknown;
  oldest_failed_age_ms: unknown;
}

const STORAGE_FAILED = {
  code: "EVENT_OUTBOX_HEALTH_UNAVAILABLE",
  message: "Event outbox health could not be read.",
  retryable: true
} as const;

function nonNegativeInteger(value: unknown): number | undefined {
  const parsed = typeof value === "number" || typeof value === "string"
    ? Number(value)
    : Number.NaN;
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

/** Reads operational metrics without retrieving event or tenant-level data. */
export function createPostgresEventOutboxHealthReader(
  persistence: PersistencePort
): EventOutboxHealthReader {
  return {
    async read(): Promise<Result<EventOutboxHealthSnapshot>> {
      try {
        const result = await persistence.query<HealthRow>({
          text: `SELECT
            CAST(COUNT(*) FILTER (WHERE "status" = 'pending') AS text) AS "pending_count",
            CAST(COUNT(*) FILTER (WHERE "status" = 'processing') AS text) AS "processing_count",
            CAST(COUNT(*) FILTER (WHERE "status" = 'published') AS text) AS "published_count",
            CAST(COUNT(*) FILTER (WHERE "status" = 'failed') AS text) AS "failed_count",
            CAST(COUNT(*) FILTER (
              WHERE "status" = 'pending' AND "available_at" <= clock_timestamp()
            ) AS text) AS "ready_pending_count",
            CAST(COUNT(*) FILTER (
              WHERE "status" = 'processing' AND "lease_expires_at" <= clock_timestamp()
            ) AS text) AS "expired_lease_count",
            CAST(COUNT(*) FILTER (
              WHERE "status" = 'failed' AND "failure_code" = 'EVENT_OUTBOX_ATTEMPTS_EXHAUSTED'
            ) AS text) AS "retry_exhausted_count",
            CAST(COALESCE(FLOOR(EXTRACT(EPOCH FROM (
              clock_timestamp() - MIN("created_at") FILTER (WHERE "status" = 'pending')
            )) * 1000), 0) AS text) AS "oldest_pending_age_ms",
            CAST(COALESCE(FLOOR(EXTRACT(EPOCH FROM (
              clock_timestamp() - MIN("created_at") FILTER (WHERE "status" = 'processing')
            )) * 1000), 0) AS text) AS "oldest_processing_age_ms",
            CAST(COALESCE(FLOOR(EXTRACT(EPOCH FROM (
              clock_timestamp() - MIN("created_at") FILTER (WHERE "status" = 'failed')
            )) * 1000), 0) AS text) AS "oldest_failed_age_ms"
          FROM "event_outbox"`,
          values: []
        });
        if (!result.ok) return failure(STORAGE_FAILED);
        const row = result.value[0];
        if (!row) return failure(STORAGE_FAILED);
        const values = [
          row.pending_count, row.processing_count, row.published_count, row.failed_count,
          row.ready_pending_count, row.expired_lease_count, row.retry_exhausted_count,
          row.oldest_pending_age_ms, row.oldest_processing_age_ms, row.oldest_failed_age_ms
        ].map(nonNegativeInteger);
        if (values.some(value => value === undefined)) return failure(STORAGE_FAILED);
        return {
          ok: true,
          value: {
            pendingCount: values[0]!,
            processingCount: values[1]!,
            publishedCount: values[2]!,
            failedCount: values[3]!,
            readyPendingCount: values[4]!,
            expiredLeaseCount: values[5]!,
            retryExhaustedCount: values[6]!,
            oldestPendingAgeMs: values[7]!,
            oldestProcessingAgeMs: values[8]!,
            oldestFailedAgeMs: values[9]!
          }
        };
      } catch {
        return failure(STORAGE_FAILED);
      }
    }
  };
}
