import { describe, expect, it, vi } from "vitest";
import { success } from "../src/contracts/result.js";
import type { PersistencePort, PersistenceSession, SqlStatement } from "../src/ports/persistence.js";
import { createPostgresEventHistoryAdapter } from "../src/adapters/postgres-event-history.js";

const baseRow = {
  event_id: "event-1",
  event_type: "project.updated.v1",
  event_version: 1,
  occurred_at: new Date("2026-12-12T00:00:00.000Z"),
  correlation_id: "request-1",
  payload: { projectId: "project-1" },
  recorded_at_cursor: "2026-12-12T00:00:00.123456Z",
  recorded_sequence_cursor: "1",
  retained_from: new Date("1970-01-01T00:00:00.000Z"),
  cursor_expired: false
};
function setup() {
  let rows: readonly Record<string, unknown>[] = [baseRow];
  const query = vi.fn(async <T extends Record<string, unknown>>(_statement: SqlStatement) =>
    success(rows as readonly T[])
  );
  const transactionStatements: SqlStatement[] = [];
  const transaction = vi.fn(async <T>(work: (session: PersistenceSession) => Promise<T>) => {
    const session: PersistenceSession = {
      query: async <R extends Record<string, unknown>>(statement: SqlStatement) => {
        transactionStatements.push(statement);
        if (statement.text.includes('SELECT "id" FROM "event_log_retention_state" WHERE "id" = 1 FOR UPDATE')) return [{ id: 1 } as R];
        return [{
          pruned_count: 2,
          retained_from: new Date("2026-12-01T00:00:00.000Z"),
          complete: false,
          cutoff_valid: true
        } as R];
      }
    };
    return success(await work(session));
  });
  const persistence: PersistencePort = { query, transaction };
  return {
    history: createPostgresEventHistoryAdapter(persistence),
    query,
    transaction,
    transactionStatements,
    setRows(value: readonly Record<string, unknown>[]) { rows = value; }
  };
}
describe("PostgreSQL event history adapter", () => {
  it("replays immutable history with a versioned monotonic sequence cursor", async () => {
    const { history, query } = setup();
    const page = await history.replay({ limit: 1 });
    expect(page).toMatchObject({
      ok: true,
      value: {
        records: [{
          event: { id: "event-1", type: "project.updated.v1", version: 1 },
          recordedAt: "2026-12-12T00:00:00.123456Z"
        }],
        retainedFrom: "1970-01-01T00:00:00.000Z",
        hasMore: false
      }
    });
    if (!page.ok) throw new Error("Event history replay failed");
    expect(page.value.records[0]?.sequence).toBe("1");
    expect(page.value.checkpointCursor).toBeTruthy();
    const cursor = JSON.parse(decodeURIComponent(page.value.checkpointCursor!)) as { version: number; sequence: string; eventId: string };
    expect(cursor).toEqual({ version: 2, sequence: "1", eventId: "event-1" });
    expect(page.value.nextCursor).toBeNull();
    expect(query.mock.calls[0]?.[0]?.text).toContain('FROM "event_log_retention_state"');
    expect(query.mock.calls[0]?.[0]?.text).toContain('FROM "event_log"');
    expect(query.mock.calls[0]?.[0]?.text).toContain('ORDER BY "recorded_sequence" ASC');
    expect(query.mock.calls[0]?.[0]?.text).toContain("AT TIME ZONE 'UTC'");
    // A cursor immediately before the first retained event is still resumable.
    expect(query.mock.calls[0]?.[0]?.text).toContain('"retained_from_sequence" - 1');
  });
  it("decodes legacy JSON-string object payloads in immutable history", async () => {
    const { history, setRows } = setup();
    setRows([{ ...baseRow, payload: JSON.stringify(baseRow.payload) }]);

    await expect(history.replay({ limit: 1 })).resolves.toMatchObject({
      ok: true,
      value: { records: [{ event: { payload: { projectId: "project-1" } } }] }
    });
  });
  it("uses the persisted cursor to resume after the previous keyset position", async () => {
    const { history, query, setRows } = setup();
    const first = await history.replay({ limit: 1 });
    if (!first.ok || !first.value.checkpointCursor) throw new Error("Expected a replay cursor");
    setRows([{ ...baseRow, event_id: "event-2", recorded_sequence_cursor: "2" }]);
    const next = await history.replay({ after: first.value.checkpointCursor, limit: 1 });
    expect(next).toMatchObject({ ok: true, value: { records: [{ event: { id: "event-2" } }] } });
    expect(query.mock.calls[1]?.[0]?.values).toEqual(["1", 2]);
  });
  it("rejects cursors below the retention watermark", async () => {
    const { history, setRows } = setup();
    const first = await history.replay({ limit: 1 });
    if (!first.ok || !first.value.checkpointCursor) throw new Error("Expected a replay cursor");
    setRows([{ ...baseRow, retained_from: new Date("2026-12-13T00:00:00.000Z"), cursor_expired: true }]);
    await expect(history.replay({ after: first.value.checkpointCursor, limit: 1 })).resolves.toMatchObject({
      ok: false,
      error: { code: "EVENT_HISTORY_CURSOR_EXPIRED", retryable: false }
    });
  });
  it("rejects malformed cursors and invalid page bounds without querying", async () => {
    const { history, query } = setup();
    await expect(history.replay({ after: "", limit: 1 })).resolves.toMatchObject({
      ok: false, error: { code: "INVALID_EVENT_HISTORY_CURSOR" }
    });
    await expect(history.replay({ limit: 501 })).resolves.toMatchObject({
      ok: false, error: { code: "INVALID_EVENT_HISTORY_LIMIT" }
    });
    expect(query).not.toHaveBeenCalled();
  });
  it("prunes bounded batches under the retention-state lock and returns the watermark", async () => {
    const { history, transaction, transactionStatements } = setup();
    await expect(history.pruneBefore({
      before: "2026-12-12T00:00:00.000Z",
      limit: 100
    })).resolves.toEqual(success({
      prunedCount: 2,
      retainedFrom: "2026-12-01T00:00:00.000Z",
      complete: false
    }));
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transactionStatements).toHaveLength(2);
    expect(transactionStatements[0]?.text).toContain("FOR UPDATE");
    expect(transactionStatements[1]?.text).toContain("FOR UPDATE OF \"history\"");
    expect(transactionStatements[1]?.text).not.toContain("SKIP LOCKED");
    expect(transactionStatements[1]?.text).toContain('"retained_from_sequence" = GREATEST');
    expect(transactionStatements[1]?.text).toContain('"first_not_eligible"');
    expect(transactionStatements[1]?.text).toContain('FROM "deleted"');
  });
  it("rejects invalid retention cutoffs and bounds before opening a transaction", async () => {
    const { history, transaction } = setup();
    await expect(history.pruneBefore({ before: "not-a-date", limit: 100 })).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_EVENT_HISTORY_RETENTION" }
    });
    await expect(history.pruneBefore({
      before: "2026-12-12T00:00:00.000Z", limit: 0
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_EVENT_HISTORY_RETENTION" }
    });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("advances the replay watermark on every contiguous prune batch", async () => {
    const { history, transactionStatements } = setup();
    await history.pruneBefore({ before: "2026-12-12T00:00:00.000Z", limit: 1 });
    const pruneSql = transactionStatements[1]?.text ?? "";
    expect(pruneSql).toContain('"retained_from_sequence" = GREATEST');
    expect(pruneSql).toContain('min("history"."recorded_sequence")');
    expect(pruneSql).toContain('FOR UPDATE OF "history"');
    expect(pruneSql).not.toContain("SKIP LOCKED");
  });

});
