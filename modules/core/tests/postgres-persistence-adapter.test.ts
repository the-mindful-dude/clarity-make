import { describe, expect, it, vi } from "vitest";
import {
  createPostgresPersistenceAdapter,
  createPostgresPersistenceRuntime,
  type PostgresQueryExecutor,
  type PostgresTransactionalClient
} from "../src/server.js";

function createClient(): PostgresTransactionalClient {
  const transactionExecutor: PostgresQueryExecutor = {
    unsafe: vi.fn(async <T extends Record<string, unknown>>() =>
      [{ count: 2 }] as unknown as readonly T[])
  };

  return {
    unsafe: vi.fn(async <T extends Record<string, unknown>>() =>
      [{ id: "row-1" }] as unknown as readonly T[]),
    begin: vi.fn(async <T>(
      work: (transaction: PostgresQueryExecutor) => Promise<T>
    ) => work(transactionExecutor))
  };
}

describe("core Postgres persistence adapter", () => {
  it("executes parameterized queries and returns rows through the neutral port", async () => {
    const client = createClient();
    const persistence = createPostgresPersistenceAdapter(client);

    await expect(persistence.query<{ id: string }>({
      text: "select id from projects where owner_id = $1",
      values: ["owner-1"]
    })).resolves.toEqual({
      ok: true,
      value: [{ id: "row-1" }]
    });

    expect(client.unsafe).toHaveBeenCalledWith(
      "select id from projects where owner_id = $1",
      ["owner-1"]
    );
  });

  it("runs transaction work against the transaction-scoped executor", async () => {
    const client = createClient();
    const persistence = createPostgresPersistenceAdapter(client);

    await expect(persistence.transaction(async (session) => {
      const rows = await session.query<{ count: number }>({
        text: "select count(*) as count from projects",
        values: []
      });
      return rows[0]?.count ?? 0;
    })).resolves.toEqual({ ok: true, value: 2 });

    expect(client.begin).toHaveBeenCalledTimes(1);
  });

  it("normalizes query failures without leaking database error details", async () => {
    const client = createClient();
    vi.mocked(client.unsafe).mockRejectedValueOnce(
      new Error("postgres://user:secret@host/private")
    );
    const persistence = createPostgresPersistenceAdapter(client);

    await expect(persistence.query({
      text: "select 1",
      values: []
    })).resolves.toEqual({
      ok: false,
      error: {
        code: "PERSISTENCE_QUERY_FAILED",
        message: "The persistence operation could not be completed.",
        retryable: false
      }
    });
  });

  it("normalizes transaction failures using the injected error policy", async () => {
    const client = createClient();
    vi.mocked(client.begin).mockRejectedValueOnce(new Error("connection reset"));
    const persistence = createPostgresPersistenceAdapter(client, (error, operation) => ({
      code: operation === "transaction" ? "DB_TRANSIENT" : "DB_QUERY",
      message: error instanceof Error ? "A safe database failure occurred." : "Database failure.",
      retryable: true
    }));

    await expect(persistence.transaction(async () => "unreachable")).resolves.toEqual({
      ok: false,
      error: {
        code: "DB_TRANSIENT",
        message: "A safe database failure occurred.",
        retryable: true
      }
    });
  });
});


describe("owned Postgres persistence runtime", () => {
  it("exposes the neutral persistence port and closes the owned pool exactly once", async () => {
    const client = createClient() as PostgresTransactionalClient & { end: ReturnType<typeof vi.fn> };
    client.end = vi.fn(async () => undefined);
    const runtime = createPostgresPersistenceRuntime(client);
    await expect(runtime.persistence.query({ text: "select 1", values: [] }))
      .resolves.toEqual({ ok: true, value: [{ id: "row-1" }] });
    await Promise.all([runtime.close(), runtime.close()]);
    expect(client.end).toHaveBeenCalledOnce();
    expect(client.end).toHaveBeenCalledWith({ timeout: 5 });
  });

  it("shares a failed close result across repeated calls", async () => {
    const client = createClient() as PostgresTransactionalClient & { end: ReturnType<typeof vi.fn> };
    const closeError = new Error("pool close failed");
    client.end = vi.fn(async () => { throw closeError; });
    const runtime = createPostgresPersistenceRuntime(client);
    const first = runtime.close();
    const second = runtime.close();
    expect(second).toBe(first);
    await expect(first).rejects.toBe(closeError);
    expect(client.end).toHaveBeenCalledOnce();
  });
});
