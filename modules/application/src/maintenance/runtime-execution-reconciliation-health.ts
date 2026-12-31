import { failure, success } from "@repo/core/client";
import type { PersistencePort, Result } from "@repo/core/client";
interface Row extends Record<string, unknown> {
  active_count: unknown; due_count: unknown; leased_count: unknown; expired_lease_count: unknown;
  retrying_count: unknown; max_failure_count: unknown; oldest_due_age_ms: unknown;
  cleanup_required_count: unknown; cleanup_retrying_count: unknown; cleanup_max_failure_count: unknown; oldest_cleanup_age_ms: unknown;
}
export interface RuntimeExecutionReconciliationHealthSnapshot {
  readonly activeCount: number; readonly dueCount: number; readonly leasedCount: number;
  readonly expiredLeaseCount: number; readonly retryingCount: number;
  readonly maxFailureCount: number; readonly oldestDueAgeMs: number;
  readonly cleanupRequiredCount: number; readonly cleanupRetryingCount: number; readonly cleanupMaxFailureCount: number; readonly oldestCleanupAgeMs: number;
}
export interface RuntimeExecutionReconciliationHealthReader {
  read(): Promise<Result<RuntimeExecutionReconciliationHealthSnapshot>>;
}
const UNAVAILABLE = { code: "RUNTIME_RECONCILIATION_HEALTH_UNAVAILABLE",
  message: "Runtime execution reconciliation health could not be read.", retryable: true } as const;
function count(value: unknown): number | undefined {
  const parsed = typeof value === "number" || typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}
/** Aggregate-only view; execution, workflow, tenant, provider-instance IDs and lease tokens are excluded. */
export function createPostgresRuntimeExecutionReconciliationHealthReader(
  persistence: PersistencePort
): RuntimeExecutionReconciliationHealthReader {
  return { async read() {
    try {
      const result = await persistence.query<Row>({ text: `WITH "active" AS (
        SELECT "runtime_reconciliation_lease_token", "runtime_reconciliation_lease_until",
          "runtime_reconciliation_failure_count", COALESCE("started_at", "created_at") AS "activity_started_at"
        FROM "executions"
        WHERE "status" IN ('pending', 'running') AND "runtime_provider_id" IS NOT NULL
          AND "runtime_instance_id" IS NOT NULL AND "runtime_execution_id" IS NOT NULL
      ), "cleanup" AS (
        SELECT "runtime_reconciliation_failure_count", COALESCE("finished_at", "started_at", "created_at") AS "cleanup_started_at"
        FROM "executions" WHERE "status" = 'cancelled' AND "runtime_cleanup_required" = true
          AND "runtime_provider_id" IS NOT NULL AND "runtime_instance_id" IS NOT NULL AND "runtime_execution_id" IS NOT NULL
      )
      SELECT CAST(COUNT(*) AS text) AS "active_count",
        CAST(COUNT(*) FILTER (WHERE "runtime_reconciliation_lease_until" IS NULL OR "runtime_reconciliation_lease_until" <= clock_timestamp()) AS text) AS "due_count",
        CAST(COUNT(*) FILTER (WHERE "runtime_reconciliation_lease_token" IS NOT NULL AND "runtime_reconciliation_lease_until" > clock_timestamp()) AS text) AS "leased_count",
        CAST(COUNT(*) FILTER (WHERE "runtime_reconciliation_lease_token" IS NOT NULL AND "runtime_reconciliation_lease_until" <= clock_timestamp()) AS text) AS "expired_lease_count",
        CAST(COUNT(*) FILTER (WHERE "runtime_reconciliation_failure_count" > 0) AS text) AS "retrying_count",
        CAST(COALESCE(MAX("runtime_reconciliation_failure_count"), 0) AS text) AS "max_failure_count",
        CAST(COALESCE(FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - MIN("activity_started_at")
          FILTER (WHERE "runtime_reconciliation_lease_until" IS NULL OR "runtime_reconciliation_lease_until" <= clock_timestamp()))) * 1000), 0) AS text) AS "oldest_due_age_ms",
        CAST((SELECT COUNT(*) FROM "cleanup") AS text) AS "cleanup_required_count",
        CAST((SELECT COUNT(*) FILTER (WHERE "runtime_reconciliation_failure_count" > 0) FROM "cleanup") AS text) AS "cleanup_retrying_count",
        CAST((SELECT COALESCE(MAX("runtime_reconciliation_failure_count"), 0) FROM "cleanup") AS text) AS "cleanup_max_failure_count",
        CAST(COALESCE(FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - (SELECT MIN("cleanup_started_at") FROM "cleanup"))) * 1000), 0) AS text) AS "oldest_cleanup_age_ms"
      FROM "active"`, values: [] });
      if (!result.ok || !result.value[0]) return failure(UNAVAILABLE);
      const row = result.value[0];
      const values = [count(row.active_count), count(row.due_count), count(row.leased_count),
        count(row.expired_lease_count), count(row.retrying_count), count(row.max_failure_count), count(row.oldest_due_age_ms),
        count(row.cleanup_required_count), count(row.cleanup_retrying_count), count(row.cleanup_max_failure_count), count(row.oldest_cleanup_age_ms)];
      if (values.some(value => value === undefined)) return failure(UNAVAILABLE);
      return success({ activeCount: values[0]!, dueCount: values[1]!, leasedCount: values[2]!,
        expiredLeaseCount: values[3]!, retryingCount: values[4]!, maxFailureCount: values[5]!, oldestDueAgeMs: values[6]!,
        cleanupRequiredCount: values[7]!, cleanupRetryingCount: values[8]!, cleanupMaxFailureCount: values[9]!, oldestCleanupAgeMs: values[10]! });
    } catch { return failure(UNAVAILABLE); }
  }};
}
