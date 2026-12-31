import { describe, expect, it, vi } from "vitest";
import { failure, success } from "../src/contracts/result.js";
import type { PersistencePort, SqlStatement } from "../src/ports/persistence.js";
import { createPostgresEventOutboxHealthReader } from "../src/adapters/postgres-event-outbox-health.js";

const row = {
  pending_count: "4", processing_count: "3", published_count: "20", failed_count: "2",
  ready_pending_count: "2", expired_lease_count: "1", retry_exhausted_count: "2",
  oldest_pending_age_ms: "12000", oldest_processing_age_ms: "30000", oldest_failed_age_ms: "45000"
};

function setup() {
  const query = vi.fn(async (_statement: SqlStatement) => success([row]));
  const persistence = { query, transaction: vi.fn() } as unknown as PersistencePort;
  return { reader: createPostgresEventOutboxHealthReader(persistence), query };
}

describe("PostgreSQL event outbox health reader", () => {
  it("returns aggregate queue metrics and never selects event contents or identifiers", async () => {
    const { reader, query } = setup();
    await expect(reader.read()).resolves.toEqual(success({
      pendingCount: 4, processingCount: 3, publishedCount: 20, failedCount: 2,
      readyPendingCount: 2, expiredLeaseCount: 1, retryExhaustedCount: 2,
      oldestPendingAgeMs: 12000, oldestProcessingAgeMs: 30000, oldestFailedAgeMs: 45000
    }));
    const statement = query.mock.calls[0]?.[0];
    expect(statement?.values).toEqual([]);
    expect(statement?.text).toContain('FROM "event_outbox"');
    expect(statement?.text).toContain('"available_at" <= clock_timestamp()');
    expect(statement?.text).toContain('"lease_expires_at" <= clock_timestamp()');
    expect(statement?.text).toContain("'EVENT_OUTBOX_ATTEMPTS_EXHAUSTED'");
    for (const sensitive of ['"id"', '"payload"', '"correlation_id"', '"tenant_id"']) {
      expect(statement?.text).not.toContain(sensitive);
    }
  });

  it("returns zero metrics for an empty outbox", async () => {
    const { reader, query } = setup();
    query.mockResolvedValueOnce(success([Object.fromEntries(
      Object.keys(row).map(key => [key, "0"])
    )]) as never);
    await expect(reader.read()).resolves.toMatchObject({
      ok: true,
      value: { pendingCount: 0, processingCount: 0, publishedCount: 0, failedCount: 0 }
    });
  });

  it("rejects malformed, negative, fractional and unsafe database metrics", async () => {
    for (const invalid of ["-1", "1.5", "9007199254740992", "not-a-number", null]) {
      const { reader, query } = setup();
      query.mockResolvedValueOnce(success([{ ...row, pending_count: invalid }]) as never);
      await expect(reader.read()).resolves.toMatchObject({
        ok: false, error: { code: "EVENT_OUTBOX_HEALTH_UNAVAILABLE", retryable: true }
      });
    }
  });

  it("sanitizes returned and thrown persistence failures", async () => {
    const returned = setup();
    returned.query.mockResolvedValueOnce(failure({
      code: "DATABASE_SECRET_DETAILS", message: "private database detail", retryable: true
    }) as never);
    await expect(returned.reader.read()).resolves.toMatchObject({
      ok: false, error: { code: "EVENT_OUTBOX_HEALTH_UNAVAILABLE" }
    });

    const thrown = setup();
    thrown.query.mockRejectedValueOnce(new Error("private connection string"));
    await expect(thrown.reader.read()).resolves.toMatchObject({
      ok: false, error: { code: "EVENT_OUTBOX_HEALTH_UNAVAILABLE", retryable: true }
    });
  });
});
