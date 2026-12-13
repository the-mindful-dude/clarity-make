import { describe, expect, it, vi } from "vitest";
import { success } from "../src/contracts/result.js";
import type { PersistencePort, PersistenceSession, SqlStatement } from "../src/ports/persistence.js";
import {
  createPostgresEventConsumerCheckpointAdapter,
  createPostgresEventConsumerCheckpointTransactionAdapter
} from "../src/adapters/postgres-event-consumer-checkpoint.js";

const checkpointRow = {
  consumer_id: "projection-v1",
  cursor: "opaque-cursor-1",
  revision: 1,
  updated_at: new Date("2026-12-13T00:00:00.000Z")
};

function setup() {
  let rows: readonly Record<string, unknown>[] = [];
  const query = vi.fn(async <T extends Record<string, unknown>>(_statement: SqlStatement) =>
    success(rows as readonly T[])
  );
  const persistence: PersistencePort = {
    query,
    transaction: async <T>() => success(undefined as T)
  };
  return {
    checkpoints: createPostgresEventConsumerCheckpointAdapter(persistence),
    query,
    setRows(value: readonly Record<string, unknown>[]) {
      rows = value;
    }
  };
}

describe("PostgreSQL event consumer checkpoint adapter", () => {
  it("loads a missing checkpoint as revision zero", async () => {
    const { checkpoints, query } = setup();
    await expect(checkpoints.load("projection-v1")).resolves.toEqual(success({
      consumerId: "projection-v1",
      cursor: null,
      revision: 0,
      updatedAt: null
    }));
    expect(query.mock.calls[0]?.[0]?.text).toContain('FROM "event_consumer_checkpoints"');
  });

  it("loads a persisted checkpoint and validates its revision", async () => {
    const { checkpoints, setRows } = setup();
    setRows([checkpointRow]);
    await expect(checkpoints.load("projection-v1")).resolves.toEqual(success({
      consumerId: "projection-v1",
      cursor: "opaque-cursor-1",
      revision: 1,
      updatedAt: "2026-12-13T00:00:00.000Z"
    }));
    setRows([{ ...checkpointRow, cursor: null, revision: 0 }]);
    await expect(checkpoints.load("projection-v1")).resolves.toMatchObject({
      ok: true,
      value: { cursor: null, revision: 0 }
    });
    setRows([{ ...checkpointRow, revision: -1 }]);
    await expect(checkpoints.load("projection-v1")).resolves.toMatchObject({
      ok: false,
      error: { code: "EVENT_CONSUMER_CHECKPOINT_ROW_INVALID" }
    });
  });

  it("advances with an atomic revision compare-and-set", async () => {
    const { checkpoints, query, setRows } = setup();
    setRows([{ ...checkpointRow, cursor: "opaque-cursor-2", revision: 2 }]);
    await expect(checkpoints.advance({
      consumerId: "projection-v1",
      expectedRevision: 1,
      cursor: "opaque-cursor-2"
    })).resolves.toMatchObject({
      ok: true,
      value: { cursor: "opaque-cursor-2", revision: 2 }
    });
    const statement = query.mock.calls[0]?.[0];
    expect(statement?.text).toContain('SELECT $1, $3, 1, clock_timestamp()');
    expect(statement?.text).toContain('WHERE $2 = 0');
    expect(statement?.text).toContain('ON CONFLICT ("consumer_id") DO UPDATE');
    expect(statement?.text).toContain('"revision" = "event_consumer_checkpoints"."revision" + 1');
    expect(statement?.text).toContain('WHERE "event_consumer_checkpoints"."revision" = $2');
    expect(statement?.values).toEqual(["projection-v1", 1, "opaque-cursor-2"]);
  });

  it("does not create a missing checkpoint when the expected revision is nonzero", async () => {
    const { checkpoints, setRows, query } = setup();
    setRows([]);
    await expect(checkpoints.advance({
      consumerId: "projection-v1",
      expectedRevision: 3,
      cursor: "opaque-cursor-4"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "EVENT_CONSUMER_CHECKPOINT_CONFLICT", retryable: true }
    });
    expect(query.mock.calls[0]?.[0]?.text).toContain("WHERE $2 = 0 OR EXISTS");
    expect(query.mock.calls[0]?.[0]?.text).toContain('FROM "event_consumer_checkpoints" AS "existing"');
  });

  it("rejects invalid identifiers, revisions, and cursors without querying", async () => {
    const { checkpoints, query } = setup();
    await expect(checkpoints.load("  ")).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_EVENT_CONSUMER_ID" }
    });
    await expect(checkpoints.advance({
      consumerId: "projection-v1",
      expectedRevision: -1,
      cursor: "cursor"
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_EVENT_CONSUMER_CHECKPOINT" }
    });
    await expect(checkpoints.advance({
      consumerId: "projection-v1",
      expectedRevision: 0,
      cursor: ""
    })).resolves.toMatchObject({
      ok: false,
      error: { code: "INVALID_EVENT_CONSUMER_CHECKPOINT" }
    });
    expect(query).not.toHaveBeenCalled();
  });

  it("reuses the caller transaction session", async () => {
    const query = vi.fn(async <T extends Record<string, unknown>>(_statement: SqlStatement) =>
      [checkpointRow as T]
    );
    const session: PersistenceSession = { query };
    const checkpoints = createPostgresEventConsumerCheckpointTransactionAdapter(session);
    await expect(checkpoints.load("projection-v1")).resolves.toMatchObject({ ok: true });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("normalizes transaction query exceptions", async () => {
    const session: PersistenceSession = {
      query: async () => { throw new Error("driver detail"); }
    };
    const checkpoints = createPostgresEventConsumerCheckpointTransactionAdapter(session);
    await expect(checkpoints.load("projection-v1")).resolves.toMatchObject({
      ok: false,
      error: {
        code: "EVENT_CONSUMER_CHECKPOINT_TRANSACTION_FAILED",
        retryable: true
      }
    });
  });
});
