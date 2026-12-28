import { describe, expect, it, vi } from "vitest";
import { failure, success } from "../src/contracts/result.js";
import type { DomainEvent } from "../src/contracts/events.js";
import type { PersistencePort, PersistenceSession, SqlStatement } from "../src/ports/persistence.js";
import { createPostgresEventOutboxAdapter, createPostgresEventOutboxTransactionAdapter } from "../src/adapters/postgres-event-outbox.js";

const event: DomainEvent<"project.updated.v1", { projectId: string }> = {
  id: "event-1",
  type: "project.updated.v1",
  version: 1,
  occurredAt: "2026-12-12T00:00:00.000Z",
  correlationId: "request-1",
  payload: { projectId: "project-1" }
};

function setup() {
  let rows: readonly Record<string, unknown>[] = [];
  const query = vi.fn(async <T extends Record<string, unknown>>(_statement: SqlStatement) => success(rows as readonly T[]));
  const persistence: PersistencePort = {
    query,
    transaction: async <T>() => success(undefined as T)
  };
  return {
    outbox: createPostgresEventOutboxAdapter(persistence),
    query,
    setRows(value: readonly Record<string, unknown>[]) {
      rows = value;
    }
  };
}

const claimedRow = {
  id: event.id,
  event_type: event.type,
  event_version: event.version,
  occurred_at: new Date(event.occurredAt),
  correlation_id: event.correlationId,
  payload: event.payload,
  lease_token: "00000000-0000-4000-8000-000000000001",
  attempts: 1,
  exhausted_count: "0"
};

describe("PostgreSQL event outbox adapter", () => {
  it("enqueues a versioned event using parameterized JSONB and event-id idempotency", async () => {
    const { outbox, query, setRows } = setup();
    setRows([{ accepted: true, history_recorded: true }]);

    await expect(outbox.enqueue(event)).resolves.toEqual(success(undefined));
    expect(query).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining('ON CONFLICT ("id") DO UPDATE'),
      values: [
        event.id,
        event.type,
        event.version,
        new Date(event.occurredAt),
        event.correlationId,
        event.payload
      ]
    }));
    expect(query.mock.calls[0]?.[0]?.text).toContain("$6::jsonb");
    expect(query.mock.calls[0]?.[0]?.text).toContain('UPDATE "event_log_retention_state"');
    expect(query.mock.calls[0]?.[0]?.text).toContain('INSERT INTO "event_log"');
    expect(query.mock.calls[0]?.[0]?.text).toContain('"event_outbox"."payload" = EXCLUDED."payload"');
    expect(query.mock.calls[0]?.[0]?.text).toContain('"event_outbox"."event_type" = EXCLUDED."event_type"');
    expect(query.mock.calls[0]?.[0]?.text).toContain('INNER JOIN "accepted"');
  });

  it("rejects event ID reuse when the persisted event has different contents", async () => {
    const { outbox, setRows } = setup();
    setRows([]);

    await expect(outbox.enqueue({
      ...event,
      payload: { projectId: "different-project" }
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "OUTBOX_EVENT_ID_CONFLICT", retryable: false }
    });
  });

  it("rejects invalid events without issuing SQL", async () => {
    const { outbox, query } = setup();

    await expect(outbox.enqueue({ ...event, version: 0 })).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_OUTBOX_EVENT" }
    });
    await expect(outbox.enqueue({
      ...event,
      payload: undefined as unknown as { projectId: string }
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_OUTBOX_EVENT" }
    });
    expect(query).not.toHaveBeenCalled();
  });

  it("claims due and expired records atomically with SKIP LOCKED and fresh lease tokens", async () => {
    const { outbox, query, setRows } = setup();
    setRows([claimedRow]);
    await expect(outbox.claim({ limit: 5, leaseDurationMs: 30_000, maxAttempts: 8 }))
      .resolves.toEqual(success([{
        event,
        leaseToken: claimedRow.lease_token,
        attempts: 1
      }]));

    const statement = query.mock.calls[0]?.[0];
    expect(statement?.text).toContain("FOR UPDATE SKIP LOCKED");
    expect(statement?.text).toContain('"attempts" = "outbox"."attempts" + 1');
    expect(statement?.text).toContain('"lease_token" = gen_random_uuid()');
    expect(statement?.text).toContain("clock_timestamp() + ($2::double precision * interval '1 millisecond')");
    expect(statement?.text).toContain('"available_at" <= clock_timestamp()');
    expect(statement?.text).toContain('"lease_expires_at" <= clock_timestamp()');
    expect(statement?.values).toEqual([5, 30_000, 8]);
  });

  it("reports atomically exhausted records in claim summaries, including empty claims", async () => {
    const { outbox, query, setRows } = setup();
    setRows([{ exhausted_count: "2" }]);
    await expect(outbox.claimWithSummary!({ limit: 1, leaseDurationMs: 30_000, maxAttempts: 8 }))
      .resolves.toEqual(success({ events: [], exhaustedCount: 2 }));
    expect(query.mock.calls[0]?.[0]?.text).toContain('RIGHT JOIN (SELECT 1) AS "summary" ON TRUE');
  });

  it("decodes legacy JSON-string object payloads when claiming outbox records", async () => {
    const { outbox, setRows } = setup();
    setRows([{ ...claimedRow, payload: JSON.stringify(event.payload) }]);

    await expect(outbox.claim({ limit: 1, leaseDurationMs: 30_000, maxAttempts: 8 })).resolves.toEqual(success([{
      event,
      leaseToken: claimedRow.lease_token,
      attempts: 1
    }]));
  });

  it("rejects malformed persisted event rows", async () => {
    const { outbox, setRows } = setup();
    setRows([{ ...claimedRow, event_version: 0 }]);

    await expect(outbox.claim({
      limit: 1,
      leaseDurationMs: 30_000,
      maxAttempts: 8
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "OUTBOX_ROW_INVALID" }
    });
  });

  it("rejects invalid claim bounds before querying", async () => {
    const { outbox, query } = setup();

    await expect(outbox.claim({
      limit: 0,
      leaseDurationMs: 30_000,
      maxAttempts: 8
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_OUTBOX_CLAIM" }
    });
    expect(query).not.toHaveBeenCalled();
  });

  it("renews only the current unexpired lease using the database clock", async () => {
    const { outbox, query, setRows } = setup();
    setRows([{ id: event.id }]);
    await expect(outbox.renewLease!(event.id, claimedRow.lease_token, 45_000)).resolves.toEqual(success(undefined));
    const sql = query.mock.calls[0]?.[0]?.text ?? "";
    expect(sql).toContain("clock_timestamp() + ($3::double precision * interval");
    expect(sql).toContain('"lease_token" = $2');
    expect(sql).toContain('"lease_expires_at" > clock_timestamp()');
    expect(query.mock.calls[0]?.[0]?.values).toEqual([event.id, claimedRow.lease_token, 45_000]);
    query.mockClear();
    await expect(outbox.renewLease!(event.id, claimedRow.lease_token, 0)).resolves.toMatchObject({ ok: false, error: { code: "INVALID_OUTBOX_LEASE_RENEWAL" } });
    expect(query).not.toHaveBeenCalled();
  });

  it("returns lease-lost when renewal affects no current claim", async () => {
    const { outbox, setRows } = setup(); setRows([]);
    await expect(outbox.renewLease!(event.id, claimedRow.lease_token, 30_000)).resolves.toMatchObject({ ok: false, error: { code: "OUTBOX_LEASE_LOST" } });
  });

  it("fences publication acknowledgements by status, token, and lease expiry", async () => {
    const { outbox, query, setRows } = setup();
    setRows([{ id: event.id }]);

    await expect(outbox.markPublished(event.id, claimedRow.lease_token))
      .resolves.toEqual(success(undefined));
    const statement = query.mock.calls[0]?.[0];
    expect(statement?.text).toContain('"published_at" = clock_timestamp()');
    expect(statement?.text).toContain('"lease_token" = $2');
    expect(statement?.text).toContain('"lease_expires_at" > clock_timestamp()');
    expect(statement?.values).toEqual([event.id, claimedRow.lease_token]);
  });

  it("returns a lease-lost result when a stale worker updates no row", async () => {
    const { outbox, setRows } = setup();
    setRows([]);

    await expect(outbox.markPublished(
      event.id,
      claimedRow.lease_token
    )).resolves.toMatchObject({
      ok: false,
      error: { code: "OUTBOX_LEASE_LOST" }
    });
  });

  it("clears leases when rescheduling or dead-lettering and guards both updates", async () => {
    const { outbox, query, setRows } = setup();
    setRows([{ id: event.id }]);

    await expect(outbox.reschedule(
      event.id,
      claimedRow.lease_token,
      60_000,
      "TEMPORARY_FAILURE"
    )).resolves.toEqual(success(undefined));
    expect(query.mock.calls[0]?.[0]?.text).toContain('"lease_expires_at" > clock_timestamp()');
    expect(query.mock.calls[0]?.[0]?.text).toContain('"lease_token" = NULL');
    expect(query.mock.calls[0]?.[0]?.text).toContain("clock_timestamp() + ($3::double precision * interval '1 millisecond')");
    expect(query.mock.calls[0]?.[0]?.values).toEqual([
      event.id,
      claimedRow.lease_token,
      60_000,
      "TEMPORARY_FAILURE"
    ]);

    query.mockClear();
    await expect(outbox.markFailed(
      event.id,
      claimedRow.lease_token,
      "PERMANENT_FAILURE"
    )).resolves.toEqual(success(undefined));
    expect(query.mock.calls[0]?.[0]?.text).toContain('"status" = \'failed\'');
    expect(query.mock.calls[0]?.[0]?.text).toContain('"lease_token" = $2');
  });


  it("rejects invalid retry delays before issuing SQL", async () => {
    const { outbox, query } = setup();
    await expect(outbox.reschedule(
      event.id,
      claimedRow.lease_token,
      -1,
      "TEMPORARY_FAILURE"
    )).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_OUTBOX_RESCHEDULE" }
    });
    await expect(outbox.reschedule(
      event.id,
      claimedRow.lease_token,
      Number.NaN,
      "TEMPORARY_FAILURE"
    )).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_OUTBOX_RESCHEDULE" }
    });
    expect(query).not.toHaveBeenCalled();
  });

  it("binds enqueue to the caller's transaction session", async () => {
    const query = vi.fn(async <T extends Record<string, unknown>>(_statement: SqlStatement) => [
      { accepted: true, history_recorded: true } as T
    ]);
    const session: PersistenceSession = { query };
    const outbox = createPostgresEventOutboxTransactionAdapter(session);

    await expect(outbox.enqueue(event)).resolves.toEqual(success(undefined));
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]?.[0]?.text).toContain("INSERT INTO");
  });

  it("propagates persistence failures without exposing driver errors", async () => {
    const query = vi.fn(async () => failure({
      code: "PERSISTENCE_QUERY_FAILED",
      message: "The persistence operation could not be completed.",
      retryable: true
    }));
    const persistence: PersistencePort = {
      query,
      transaction: async <T>() => success(undefined as T)
    };
    const outbox = createPostgresEventOutboxAdapter(persistence);

    await expect(outbox.enqueue(event)).resolves.toMatchObject({
      ok: false,
      error: { code: "PERSISTENCE_QUERY_FAILED", retryable: true }
    });
  });
  it("replays published events with a stable published-at and id keyset cursor", async () => {
    const { outbox, query, setRows } = setup();
    const firstPublishedAt = new Date("2026-12-12T12:00:00.000Z");
    // Equal publication timestamps exercise the event-ID tie-breaker in the keyset.
    const secondPublishedAt = firstPublishedAt;
    setRows([
      { ...claimedRow, published_at: firstPublishedAt, published_at_cursor: "2026-12-12T12:00:00.123456Z" },
      { ...claimedRow, id: "event-2", published_at: secondPublishedAt, published_at_cursor: "2026-12-12T12:00:00.123456Z" }
    ]);

    const page = await outbox.replayPublished({ limit: 1 });
    expect(page).toMatchObject({
      ok: true,
      value: {
        events: [event],
        hasMore: true
      }
    });
    if (!page.ok) throw new Error("Published event replay failed");
    expect(page.value.nextCursor).toBeTruthy();
    expect(page.value.checkpointCursor).toBe(page.value.nextCursor);

    const statement = query.mock.calls[0]?.[0];
    expect(statement?.text).toContain('"published_at" > $1::timestamptz');
    expect(statement?.text).toContain('"published_at" = $1::timestamptz AND "id" > $2::text');
    expect(statement?.text).toContain('ORDER BY "published_at" ASC, "id" ASC');
    expect(statement?.text).toContain('"published_at" AT TIME ZONE \'UTC\'');
    expect(statement?.values).toEqual([null, null, 2]);

    const nextPage = await outbox.replayPublished({ limit: 1, after: page.value.nextCursor! });
    expect(nextPage.ok).toBe(true);
    const nextStatement = query.mock.calls[1]?.[0];
    expect(nextStatement?.values).toEqual(["2026-12-12T12:00:00.123456Z", "event-1", 2]);

    setRows([{ ...claimedRow, published_at: firstPublishedAt, published_at_cursor: "2026-12-12T12:00:00.123456Z" }]);
    const finalPage = await outbox.replayPublished({ limit: 1, after: page.value.nextCursor! });
    expect(finalPage).toMatchObject({
      ok: true,
      value: { hasMore: false, nextCursor: null, checkpointCursor: expect.any(String), events: [event] }
    });
  });

  it("rejects malformed published rows rather than emitting an incomplete event", async () => {
    const { outbox, setRows } = setup();
    setRows([{ ...claimedRow, published_at: "not-a-timestamp", published_at_cursor: "not-a-timestamp" }]);
    await expect(outbox.replayPublished({ limit: 10 })).resolves.toMatchObject({
      ok: false,
      error: { code: "OUTBOX_ROW_INVALID" }
    });
  });

  it("rejects invalid replay cursors and page sizes without querying", async () => {
    const { outbox, query } = setup();

    await expect(outbox.replayPublished({ limit: 1, after: "not-a-cursor" }))
      .resolves.toMatchObject({
        ok: false,
        error: { code: "INVALID_EVENT_REPLAY_CURSOR" }
      });
    await expect(outbox.replayPublished({ limit: 1, after: "" }))
      .resolves.toMatchObject({
        ok: false,
        error: { code: "INVALID_EVENT_REPLAY_CURSOR" }
      });
    await expect(outbox.replayPublished({ limit: 501 }))
      .resolves.toMatchObject({
        ok: false,
        error: { code: "INVALID_EVENT_REPLAY_LIMIT" }
      });
    expect(query).not.toHaveBeenCalled();
  });

});
