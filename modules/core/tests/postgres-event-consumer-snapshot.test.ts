import { describe, expect, it, vi } from "vitest";
import { failure, success } from "../src/contracts/result.js";
import type { EventConsumerCheckpointPort, EventConsumerSnapshotPort, EventHistoryPort, PersistencePort, PersistenceSession, SqlStatement } from "../src/client.js";
import {
  createPostgresEventConsumerSnapshotAdapter,
  createPostgresEventConsumerSnapshotTransactionAdapter
} from "../src/adapters/postgres-event-consumer-snapshot.js";
import { createEventConsumerSnapshotManager } from "../src/events/event-consumer-snapshot-manager.js";

const snapshotRow = {
  consumer_id: "project-projection-v1",
  schema_version: 1,
  cursor: "cursor-10",
  state: { projects: [{ id: "p1" }] },
  revision: 1,
  updated_at: new Date("2026-12-20T00:00:00.000Z")
};

function adapterSetup() {
  let rows: readonly Record<string, unknown>[] = [];
  const query = vi.fn(async <T extends Record<string, unknown>>(_statement: SqlStatement) => success(rows as readonly T[]));
  const persistence: PersistencePort = { query, transaction: async <T>() => success(undefined as T) };
  return {
    snapshots: createPostgresEventConsumerSnapshotAdapter(persistence),
    query,
    setRows(value: readonly Record<string, unknown>[]) { rows = value; }
  };
}

describe("PostgreSQL event consumer snapshot adapter", () => {
  it("loads an absent snapshot without inventing a projection state", async () => {
    const { snapshots, query } = adapterSetup();
    await expect(snapshots.load("project-projection-v1")).resolves.toEqual(success(null));
    expect(query.mock.calls[0]?.[0]?.text).toContain('FROM "event_consumer_snapshots"');
  });

  it("decodes versioned state and validates persisted snapshot invariants", async () => {
    const { snapshots, setRows } = adapterSetup();
    setRows([snapshotRow]);
    await expect(snapshots.load("project-projection-v1")).resolves.toMatchObject({
      ok: true, value: { schemaVersion: 1, cursor: "cursor-10", state: { projects: [{ id: "p1" }] }, revision: 1 }
    });
    setRows([{ ...snapshotRow, schema_version: 0 }]);
    await expect(snapshots.load("project-projection-v1")).resolves.toMatchObject({
      ok: false, error: { code: "EVENT_CONSUMER_SNAPSHOT_ROW_INVALID" }
    });
  });

  it("saves with revision fencing and JSONB serialization", async () => {
    const { snapshots, query, setRows } = adapterSetup();
    setRows([{ ...snapshotRow, schema_version: 2, cursor: "cursor-20", revision: 2 }]);
    await expect(snapshots.save({
      consumerId: "project-projection-v1", schemaVersion: 2, cursor: "cursor-20",
      state: { projects: [{ id: "p2" }] }, expectedRevision: 1
    })).resolves.toMatchObject({ ok: true, value: { revision: 2, schemaVersion: 2 } });
    expect(query.mock.calls[0]?.[0]?.text).toContain('ON CONFLICT ("consumer_id") DO UPDATE');
    expect(query.mock.calls[0]?.[0]?.text).toContain('WHERE "event_consumer_snapshots"."revision" = $5');
    expect(query.mock.calls[0]?.[0]?.values).toEqual([
      "project-projection-v1", 2, "cursor-20", JSON.stringify({ projects: [{ id: "p2" }] }), 1
    ]);
  });

  it("rejects invalid or oversized state before issuing SQL", async () => {
    const { snapshots, query } = adapterSetup();
    await expect(snapshots.save({
      consumerId: "project-projection-v1", schemaVersion: 1, cursor: "cursor",
      state: undefined, expectedRevision: 0
    })).resolves.toMatchObject({ ok: false, error: { code: "INVALID_EVENT_CONSUMER_SNAPSHOT" } });
    await expect(snapshots.save({
      consumerId: "project-projection-v1", schemaVersion: 1, cursor: "cursor",
      state: { payload: "x".repeat(1_048_577) }, expectedRevision: 0
    })).resolves.toMatchObject({ ok: false, error: { code: "INVALID_EVENT_CONSUMER_SNAPSHOT" } });
    await expect(snapshots.save({
      consumerId: "project-projection-v1", schemaVersion: 1, cursor: "cursor",
      state: { payload: "é".repeat(600_000) }, expectedRevision: 0
    })).resolves.toMatchObject({ ok: false, error: { code: "INVALID_EVENT_CONSUMER_SNAPSHOT" } });
    expect(query).not.toHaveBeenCalled();
  });

  it("reports a stale snapshot revision as a retryable conflict", async () => {
    const { snapshots, setRows } = adapterSetup();
    setRows([]);
    await expect(snapshots.save({
      consumerId: "project-projection-v1", schemaVersion: 1, cursor: "cursor",
      state: {}, expectedRevision: 4
    })).resolves.toMatchObject({ ok: false, error: { code: "EVENT_CONSUMER_SNAPSHOT_CONFLICT", retryable: true } });
  });

  it("reuses a caller transaction session", async () => {
    const query = vi.fn(async <T extends Record<string, unknown>>(_statement: SqlStatement) => [snapshotRow as T]);
    const snapshots = createPostgresEventConsumerSnapshotTransactionAdapter({ query });
    await expect(snapshots.load("project-projection-v1")).resolves.toMatchObject({ ok: true });
    expect(query).toHaveBeenCalledTimes(1);
  });
});

function managerSetup(
  mode: "save" | "restore" = "save",
  restoreResult = success(undefined),
  historyResult: Awaited<ReturnType<EventHistoryPort["replay"]>> = success({
    records: [], hasMore: false, nextCursor: null, checkpointCursor: null, retainedFrom: "2026-01-01T00:00:00.000Z"
  })
) {
  const checkpoint = { consumerId: "project-projection-v1", cursor: "cursor-10", revision: 4, updatedAt: "2026-12-20T00:00:00.000Z" };
  const snapshot = { consumerId: "project-projection-v1", schemaVersion: 1, cursor: "cursor-10", state: { projects: ["p1"] }, revision: 3, updatedAt: "2026-12-20T00:00:00.000Z" };
  const checkpoints = { load: vi.fn(async () => success(checkpoint)), advance: vi.fn() } as unknown as EventConsumerCheckpointPort;
  const snapshots = {
    load: vi.fn(async () => mode === "restore" ? success(snapshot) : success(null)),
    save: vi.fn()
  } as unknown as EventConsumerSnapshotPort;
  const restore = vi.fn(async (_session: PersistenceSession, _state: unknown, _version: number) => restoreResult);
  const history = { replay: vi.fn(async () => historyResult), pruneBefore: vi.fn() } as unknown as EventHistoryPort;
  const statements: SqlStatement[] = [];
  const session: PersistenceSession = {
    query: async <T extends Record<string, unknown>>(statement: SqlStatement) => {
      statements.push(statement);
      if (statement.text.includes('SELECT "cursor", "revision" FROM "event_consumer_checkpoints"')) {
        return [{ cursor: checkpoint.cursor, revision: checkpoint.revision } as T];
      }
      if (statement.text.includes('FROM "event_log_retention_state"')) return [{ id: 1 } as T];
      if (statement.text.includes('FROM "event_consumer_rebuilds"')) return [{ consumer_id: "project-projection-v1" } as T];
      if (statement.text.includes('FROM "event_consumer_snapshots"')) {
        return (mode === "restore" ? [{ ...snapshotRow, state: { projects: ["p1"] }, revision: 3 }] : []) as unknown as T[];
      }
      if (statement.text.includes('INSERT INTO "event_consumer_snapshots"')) {
        return [{ ...snapshotRow, cursor: "cursor-10", revision: 1 } as T];
      }
      if (statement.text.includes('INSERT INTO "event_consumer_checkpoints"') && statement.text.includes("RETURNING")) {
        return [{ consumer_id: checkpoint.consumerId, cursor: "cursor-10", revision: 5, updated_at: new Date() } as T];
      }
      return [];
    }
  };
  const transaction = vi.fn(async <T>(work: (session: PersistenceSession) => Promise<T>) => {
    try { return success(await work(session)); }
    catch { return failure({ code: "PERSISTENCE_TRANSACTION_FAILED", message: "Rolled back.", retryable: true }); }
  });
  const persistence = { query: vi.fn(), transaction } as unknown as PersistencePort;
  const manager = createEventConsumerSnapshotManager({
    consumerId: "project-projection-v1", snapshots, checkpoints, history, persistence, restore
  });
  return { manager, snapshots, checkpoints, history, restore, transaction, statements };
}

describe("event consumer snapshot lifecycle", () => {
  it("captures only against the exact committed checkpoint and writes inside its transaction", async () => {
    const { manager, snapshots, transaction, statements } = managerSetup();
    const capture = vi.fn(async () => success({ projects: ["p1"] }));
    await expect(manager.save(2, capture)).resolves.toEqual(success({
      snapshotRevision: 1, checkpointRevision: 4, cursor: "cursor-10"
    }));
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(statements[0]?.text).toContain("pg_advisory_xact_lock");
    expect(statements[1]?.text).toContain('INSERT INTO "event_consumer_checkpoints"');
    expect(statements[2]?.text).toContain("FOR UPDATE");
    expect(statements[3]?.text).toContain("FOR SHARE");
    expect(capture).toHaveBeenCalledTimes(1);
    expect(statements[4]?.text).toContain('FROM "event_consumer_snapshots"');
    expect(statements[5]?.text).toContain('INSERT INTO "event_consumer_snapshots"');
    expect(snapshots.load).not.toHaveBeenCalled();
  });

  it("restores projection state and rewinds checkpoint in the same transaction", async () => {
    const { manager, snapshots, restore, transaction, statements } = managerSetup("restore");
    await expect(manager.restore({ schemaVersion: 1 })).resolves.toEqual(success({
      snapshotRevision: 3, checkpointRevision: 5, cursor: "cursor-10"
    }));
    expect(restore).toHaveBeenCalledWith(expect.anything(), { projects: ["p1"] }, 1);
    expect(snapshots.load).not.toHaveBeenCalled();
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(statements[0]?.text).toContain("pg_advisory_xact_lock");
    expect(statements.some(statement => statement.text.includes("FOR UPDATE"))).toBe(true);
    expect(statements.some(statement => statement.text.includes("FOR SHARE"))).toBe(true);
    expect(statements.some(statement => statement.text.includes('INSERT INTO "event_consumer_checkpoints"') && statement.text.includes("RETURNING"))).toBe(true);
  });

  it("fences snapshot restoration with the active rebuild lease in the same transaction", async () => {
    const { manager, statements, restore } = managerSetup("restore");
    await expect(manager.restore({ schemaVersion: 1, rebuildLeaseToken: "fence-1" })).resolves.toEqual(success({
      snapshotRevision: 3, checkpointRevision: 5, cursor: "cursor-10"
    }));
    expect(statements[1]?.text).toContain('FROM "event_consumer_rebuilds"');
    expect(statements[1]?.text).toContain('"lease_token" = $2');
    expect(statements[1]?.text).toContain('"lease_expires_at" > clock_timestamp()');
    expect(statements[1]?.text).toContain("FOR SHARE");
    expect(restore).toHaveBeenCalledTimes(1);
  });
  it("rolls back without moving the checkpoint when projection restore fails", async () => {
    const restoreError = { code: "PROJECTION_RESTORE_FAILED", message: "Could not restore.", retryable: false };
    const { manager, restore, statements } = managerSetup("restore", failure(restoreError));
    await expect(manager.restore({ schemaVersion: 1 })).resolves.toEqual(failure(restoreError));
    expect(restore).toHaveBeenCalledTimes(1);
    expect(statements.some(statement => statement.text.includes("RETURNING"))).toBe(false);
  });

  it("rejects unsupported snapshot versions after reading the locked snapshot", async () => {
    const { manager, transaction, restore, statements } = managerSetup("restore");
    await expect(manager.restore({ schemaVersion: 2 })).resolves.toMatchObject({
      ok: false, error: { code: "EVENT_CONSUMER_SNAPSHOT_VERSION_UNSUPPORTED" }
    });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(statements.some(statement => statement.text.includes('FROM "event_consumer_snapshots"'))).toBe(true);
    expect(restore).not.toHaveBeenCalled();
  });
  it("does not persist a snapshot when capture fails", async () => {
    const captureError = { code: "PROJECTION_CAPTURE_FAILED", message: "Could not capture.", retryable: true };
    const { manager, statements } = managerSetup();
    const capture = vi.fn(async () => failure(captureError));
    await expect(manager.save(1, capture)).resolves.toEqual(failure(captureError));
    expect(capture).toHaveBeenCalledTimes(1);
    expect(statements.some(statement => statement.text.includes('INSERT INTO "event_consumer_snapshots"'))).toBe(false);
  });

  it("refuses to restore a snapshot after its replay cursor expires", async () => {
    const expired = { code: "EVENT_HISTORY_CURSOR_EXPIRED", message: "Cursor expired.", retryable: false };
    const { manager, restore, statements } = managerSetup("restore", success(undefined), failure(expired));
    await expect(manager.restore({ schemaVersion: 1 })).resolves.toEqual(failure(expired));
    expect(restore).not.toHaveBeenCalled();
    expect(statements.some(statement => statement.text.includes("FOR SHARE"))).toBe(true);
    expect(statements.some(statement => statement.text.includes("RETURNING"))).toBe(false);
  });

});
