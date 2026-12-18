import { describe, expect, it, vi } from "vitest";
import { failure, success } from "../src/contracts/result.js";
import type { PersistencePort, SqlStatement } from "../src/ports/persistence.js";
import { createPostgresInvitationDeliveryHealthReader } from "../src/adapters/postgres-invitation-delivery-health.js";

const row = {
  pending_count: "3", leased_count: "2", delivered_count: "10", failed_count: "1",
  cancelled_count: "4", expired_count: "5", oldest_pending_age_ms: "12000",
  oldest_leased_age_ms: "30000", ready_pending_count: "2", expired_lease_count: "1", retry_exhausted_count: "3", oldest_failed_age_ms: "45000"
};
function setup() {
  const query = vi.fn(async (_statement: SqlStatement) => success([row]));
  const persistence = { query, transaction: vi.fn() } as unknown as PersistencePort;
  return { reader: createPostgresInvitationDeliveryHealthReader(persistence), query };
}
describe("PostgreSQL invitation delivery health reader", () => {
  it("returns aggregate counts and oldest intent ages without selecting sensitive columns", async () => {
    const { reader, query } = setup();
    await expect(reader.read()).resolves.toEqual(success({
      pendingCount: 3, leasedCount: 2, deliveredCount: 10, failedCount: 1,
      cancelledCount: 4, expiredCount: 5, oldestPendingAgeMs: 12000,
      oldestLeasedIntentAgeMs: 30000, readyPendingCount: 2, expiredLeaseCount: 1, retryExhaustedCount: 3, oldestFailedAgeMs: 45000
    }));
    const statement = query.mock.calls[0]?.[0];
    expect(statement?.values).toEqual([]);
    expect(statement?.text).toContain('FROM "invitation_delivery_intents"');
    expect(statement?.text).not.toContain("encrypted_payload");
    expect(statement?.text).not.toContain("tenant_id");
    expect(statement?.text).not.toContain("resource_id");
  });
  it("returns zero metrics for an empty queue", async () => {
    const { reader, query } = setup();
    query.mockResolvedValueOnce(success([{
      pending_count: "0", leased_count: "0", delivered_count: "0", failed_count: "0",
      cancelled_count: "0", expired_count: "0", oldest_pending_age_ms: "0",
      oldest_leased_age_ms: "0", ready_pending_count: "0", expired_lease_count: "0", retry_exhausted_count: "0", oldest_failed_age_ms: "0"
    }]));
    await expect(reader.read()).resolves.toMatchObject({
      ok: true,
      value: { pendingCount: 0, leasedCount: 0, oldestPendingAgeMs: 0, oldestLeasedIntentAgeMs: 0 }
    });
  });
  it("rejects malformed, negative, fractional and unsafe database metrics", async () => {
    for (const invalid of ["-1", "1.5", "9007199254740992", "not-a-number", null]) {
      const { reader, query } = setup();
      query.mockResolvedValueOnce(success([{ ...row, pending_count: invalid }]) as never);
      await expect(reader.read()).resolves.toMatchObject({
        ok: false, error: { code: "INVITATION_DELIVERY_HEALTH_UNAVAILABLE", retryable: true }
      });
    }
  });
  it("propagates storage failures without leaking database details", async () => {
    const { reader, query } = setup();
    query.mockResolvedValueOnce(failure({
      code: "DATABASE_SECRET_DETAILS", message: "private database detail", retryable: true
    }) as never);
    await expect(reader.read()).resolves.toMatchObject({
      ok: false, error: { code: "INVITATION_DELIVERY_HEALTH_UNAVAILABLE" }
    });
  });
  it("handles thrown persistence failures with a sanitized retryable error", async () => {
    const { reader, query } = setup();
    query.mockRejectedValueOnce(new Error("private connection string"));
    await expect(reader.read()).resolves.toMatchObject({
      ok: false, error: { code: "INVITATION_DELIVERY_HEALTH_UNAVAILABLE", retryable: true }
    });
  });
});
