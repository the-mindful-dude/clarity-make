import { describe, expect, it, vi } from "vitest";
import { success } from "@repo/core/client";
import type { DomainEvent, EventTransportPort, PersistencePort, SqlStatement } from "@repo/core/client";
import { createPostgresEventOutboxWorker } from "../src/maintenance.js";

const event: DomainEvent<"maintenance.test.v1", { value: number }> = {
  id: "maintenance-event-1",
  type: "maintenance.test.v1",
  version: 1,
  occurredAt: "2026-12-19T10:00:00.000Z",
  correlationId: "maintenance-correlation-1",
  payload: { value: 42 }
};

function setup(options: { readonly loseLease?: boolean } = {}) {
  const claimRow = {
    id: event.id,
    event_type: event.type,
    event_version: event.version,
    occurred_at: new Date(event.occurredAt),
    correlation_id: event.correlationId,
    payload: event.payload,
    lease_token: "lease-token-1",
    attempts: 1,
    exhausted_count: "0"
  };
  const query = vi.fn(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
    if (statement.text.includes('WITH "exhausted"')) return success([claimRow as T]);
    if (statement.text.includes('"lease_expires_at" = clock_timestamp()')) {
      return success((options.loseLease ? [] : [{ id: event.id }]) as T[]);
    }
    if (statement.text.includes('"status" = \'published\'')) return success([{ id: event.id } as T]);
    throw new Error("Unexpected outbox query");
  });
  const persistence = {
    query,
    transaction: vi.fn()
  } as unknown as PersistencePort;
  const transport: EventTransportPort = {
    publish: vi.fn(async () => success(undefined)),
    subscribe: vi.fn(async () => success(() => undefined))
  };
  const worker = createPostgresEventOutboxWorker({
    persistence,
    transport,
    channelForEvent: candidate => `tenant-events:${candidate.correlationId}`,
    options: { maxConcurrency: 3, maxAttempts: 6 }
  });
  return { worker, query, transport };
}

describe("PostgreSQL event outbox worker composition", () => {
  it("claims, renews, publishes and acknowledges through the PostgreSQL adapter", async () => {
    const { worker, query, transport } = setup();
    await expect(worker.dispatchBatch({ limit: 25, leaseDurationMs: 45_000 })).resolves.toEqual(success({
      claimed: 1, published: 1, rescheduled: 0, deadLettered: 0, failed: 0
    }));
    expect(transport.publish).toHaveBeenCalledWith("tenant-events:maintenance-correlation-1", event);
    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls[0]?.[0]?.values).toEqual([25, 45_000, 6]);
    expect(query.mock.calls[1]?.[0]?.values).toEqual([event.id, "lease-token-1", 45_000]);
    expect(query.mock.calls[2]?.[0]?.values).toEqual([event.id, "lease-token-1"]);
  });

  it("never publishes when PostgreSQL refuses the lease renewal", async () => {
    const { worker, query, transport } = setup({ loseLease: true });
    await expect(worker.dispatchBatch({ limit: 10, leaseDurationMs: 30_000 })).resolves.toEqual(success({
      claimed: 1, published: 0, rescheduled: 0, deadLettered: 0, failed: 1
    }));
    expect(transport.publish).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledTimes(2);
  });
});
