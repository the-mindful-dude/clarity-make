import { describe, expect, it, vi } from "vitest";
import { failure, success } from "../src/contracts/result.js";
import type { DomainEvent, EventConsumerCheckpointPort, EventHistoryPort, PersistencePort, PersistenceSession, SqlStatement } from "../src/client.js";
import { createEventHistoryConsumer } from "../src/events/event-history-consumer.js";

const events = [
  { id: "event-1", type: "project.updated.v1", version: 1, occurredAt: "2026-12-18T00:00:00.000Z", correlationId: "request-1", payload: { projectId: "p1" } },
  { id: "event-2", type: "project.updated.v1", version: 1, occurredAt: "2026-12-18T00:01:00.000Z", correlationId: "request-2", payload: { projectId: "p2" } }
] as const;

function setup(applyResult = success(undefined)) {
  const checkpoint = { consumerId: "project-projection-v1", cursor: null, revision: 0, updatedAt: null };
  const load = vi.fn(async () => success(checkpoint));
  const replay = vi.fn(async () => success({
    records: events.map((event, index) => ({ event, sequence: String(index + 1), recordedAt: event.occurredAt })),
    nextCursor: null, checkpointCursor: "opaque-page-cursor", retainedFrom: "2026-01-01T00:00:00.000Z", hasMore: false
  }));
  const history = { replay, pruneBefore: vi.fn() } as unknown as EventHistoryPort;
  const query = vi.fn(async <T extends Record<string, unknown>>(statement: SqlStatement) => {
    if (statement.text.includes('INSERT INTO "event_consumer_checkpoints"')) return [{ consumer_id: "project-projection-v1", cursor: "opaque-page-cursor", revision: 1, updated_at: new Date("2026-12-19T00:00:00.000Z") } as T];
    return [];
  });
  const session: PersistenceSession = { query };
  const transaction = vi.fn(async <T>(work: (session: PersistenceSession) => Promise<T>) => {
    try { return success(await work(session)); }
    catch { return failure({ code: "PERSISTENCE_TRANSACTION_FAILED", message: "Transaction rolled back.", retryable: false }); }
  });
  const persistence = { query: vi.fn(), transaction } as unknown as PersistencePort;
  const checkpoints = { load, advance: vi.fn() } as unknown as EventConsumerCheckpointPort;
  const apply = vi.fn(async (_session: PersistenceSession, _event: DomainEvent) => applyResult);
  const consumer = createEventHistoryConsumer({ consumerId: "project-projection-v1", history, checkpoints, persistence, apply });
  return { consumer, load, replay, transaction, query, apply };
}

describe("durable event-history consumer", () => {
  it("applies a bounded page and advances the checkpoint in the same transaction", async () => {
    const { consumer, replay, transaction, query, apply } = setup();
    await expect(consumer.processBatch({ limit: 50 })).resolves.toEqual(success({
      processed: 2, hasMore: false, checkpointCursor: "opaque-page-cursor", checkpointRevision: 1
    }));
    expect(replay).toHaveBeenCalledWith({ after: null, limit: 50 });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledTimes(2);
    expect(apply.mock.calls.map(call => call[1]?.id)).toEqual(["event-1", "event-2"]);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[0]?.[0]?.text).toContain("pg_advisory_xact_lock");
    expect(query.mock.calls[1]?.[0]?.values).toEqual(["project-projection-v1", 0, "opaque-page-cursor"]);
  });

  it("rolls back the page and does not advance the checkpoint when projection application fails", async () => {
    const { consumer, transaction, query, apply } = setup(failure({ code: "PROJECTION_WRITE_FAILED", message: "Projection write failed.", retryable: true }));
    await expect(consumer.processBatch({ limit: 10 })).resolves.toMatchObject({
      ok: false, error: { code: "PROJECTION_WRITE_FAILED" }
    });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]?.[0]?.text).toContain("pg_advisory_xact_lock");
  });

  it("rejects invalid page sizes before loading state", async () => {
    const { consumer, load, replay } = setup();
    await expect(consumer.processBatch({ limit: 501 })).resolves.toMatchObject({
      ok: false, error: { code: "INVALID_EVENT_HISTORY_CONSUMER_INPUT" }
    });
    expect(load).not.toHaveBeenCalled();
    expect(replay).not.toHaveBeenCalled();
  });
  it("preserves the projection's application error while rolling back", async () => {
    const projectionError = { code: "PROJECT_NOT_FOUND", message: "Projection target is missing.", retryable: false };
    const { consumer, query, apply } = setup(failure(projectionError));
    await expect(consumer.processBatch({ limit: 10 })).resolves.toEqual(failure(projectionError));
    expect(apply).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]?.[0]?.text).toContain("pg_advisory_xact_lock");
  });

  it("rejects an inconsistent replay page before opening a transaction", async () => {
    const { consumer, transaction, replay } = setup();
    replay.mockResolvedValueOnce(success({
      records: events.map((event, index) => ({ event, sequence: String(index + 1), recordedAt: event.occurredAt })),
      nextCursor: null, checkpointCursor: null, retainedFrom: "2026-01-01T00:00:00.000Z", hasMore: false
    }));
    await expect(consumer.processBatch({ limit: 10 })).resolves.toMatchObject({
      ok: false, error: { code: "EVENT_HISTORY_CONSUMER_PAGE_INVALID" }
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejects a checkpoint returned for a different consumer", async () => {
    const { consumer, load, replay } = setup();
    load.mockResolvedValueOnce(success({ consumerId: "another-consumer", cursor: null, revision: 0, updatedAt: null }));
    await expect(consumer.processBatch({ limit: 10 })).resolves.toMatchObject({
      ok: false, error: { code: "EVENT_HISTORY_CONSUMER_CHECKPOINT_INVALID" }
    });
    expect(replay).not.toHaveBeenCalled();
  });


  it("rejects a replay page that does not advance its checkpoint", async () => {
    const { consumer, transaction, replay } = setup();
    replay.mockResolvedValueOnce(success({
      records: events.map((event, index) => ({ event, sequence: String(index + 1), recordedAt: event.occurredAt })),
      nextCursor: null, checkpointCursor: null, retainedFrom: "2026-01-01T00:00:00.000Z", hasMore: false
    }));
    await expect(consumer.processBatch({ limit: 10 })).resolves.toMatchObject({
      ok: false, error: { code: "EVENT_HISTORY_CONSUMER_PAGE_INVALID" }
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejects non-monotonic event positions before projection writes", async () => {
    const { consumer, transaction, replay } = setup();
    replay.mockResolvedValueOnce(success({
      records: [
        { event: events[0], sequence: "2", recordedAt: events[0].occurredAt },
        { event: events[1], sequence: "1", recordedAt: events[1].occurredAt }
      ],
      nextCursor: null, checkpointCursor: "opaque-page-cursor", retainedFrom: "2026-01-01T00:00:00.000Z", hasMore: false
    }));
    await expect(consumer.processBatch({ limit: 10 })).resolves.toMatchObject({
      ok: false, error: { code: "EVENT_HISTORY_CONSUMER_PAGE_INVALID" }
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("preserves checkpoint compare-and-set conflicts after transaction rollback", async () => {
    const { consumer, query } = setup();
    query.mockResolvedValueOnce([]);
    query.mockResolvedValueOnce([]);
    await expect(consumer.processBatch({ limit: 10 })).resolves.toMatchObject({
      ok: false, error: { code: "EVENT_CONSUMER_CHECKPOINT_CONFLICT", retryable: true }
    });
  });

  it("sanitizes unexpected projection exceptions and rolls back the page", async () => {
    const { consumer, apply, query } = setup();
    apply.mockRejectedValueOnce(new Error("sensitive database detail"));
    await expect(consumer.processBatch({ limit: 10 })).resolves.toMatchObject({
      ok: false, error: { code: "EVENT_HISTORY_PROJECTION_FAILED", retryable: true }
    });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]?.[0]?.text).toContain("pg_advisory_xact_lock");
  });

});
