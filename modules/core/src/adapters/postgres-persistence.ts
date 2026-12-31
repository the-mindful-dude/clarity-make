import { createDatabaseClient } from "@neuron/db/server";
import { failure, success } from "../contracts/result.js";
import type { ApplicationError, Result } from "../contracts/result.js";
import type {
  PersistencePort,
  PersistenceSession,
  SqlStatement
} from "../ports/persistence.js";

export interface PostgresQueryExecutor {
  unsafe<T extends Record<string, unknown> = Record<string, unknown>>(
    query: string,
    parameters?: readonly unknown[]
  ): Promise<readonly T[]>;
}

export interface PostgresTransactionalClient extends PostgresQueryExecutor {
  begin<T>(work: (transaction: PostgresQueryExecutor) => Promise<T>): Promise<T>;
}

export type PersistenceOperation = "query" | "transaction";
export type PersistenceErrorMapper = (
  error: unknown,
  operation: PersistenceOperation
) => ApplicationError;

const defaultErrorMapper: PersistenceErrorMapper = (_error, operation) => ({
  code: operation === "query"
    ? "PERSISTENCE_QUERY_FAILED"
    : "PERSISTENCE_TRANSACTION_FAILED",
  message: "The persistence operation could not be completed.",
  retryable: false
});

function createSession(executor: PostgresQueryExecutor): PersistenceSession {
  return {
    async query<T extends Record<string, unknown>>(statement: SqlStatement) {
      return executor.unsafe<T>(statement.text, [...statement.values]);
    }
  };
}

/**
 * Adapts the legacy postgres.js driver to the provider-neutral persistence port.
 * The default client is created only when this factory is called.
 */
export function createPostgresPersistenceAdapter(
  client: PostgresTransactionalClient = createDatabaseClient() as unknown as PostgresTransactionalClient,
  mapError: PersistenceErrorMapper = defaultErrorMapper
): PersistencePort {
  return {
    async query<T extends Record<string, unknown>>(statement: SqlStatement): Promise<Result<readonly T[]>> {
      try {
        const rows = await createSession(client).query<T>(statement);
        return success(rows);
      } catch (error) {
        return failure(mapError(error, "query"));
      }
    },

    async transaction<T>(work: (session: PersistenceSession) => Promise<T>): Promise<Result<T>> {
      try {
        const value = await client.begin(async (transaction) => work(createSession(transaction)));
        return success(value);
      } catch (error) {
        return failure(mapError(error, "transaction"));
      }
    }
  };
}

 
export interface PostgresPersistenceRuntime {
  readonly persistence: PersistencePort;
  /** Closes the owned postgres.js pool. Safe to call more than once. */
  close(): Promise<void>;
}

/**
 * Creates a persistence adapter together with an explicit owner for its
 * postgres.js connection pool. Prefer this in long-lived application processes.
 */
export function createPostgresPersistenceRuntime(
  client: PostgresTransactionalClient & { end(options?: { readonly timeout?: number }): Promise<void> } =
    createDatabaseClient() as unknown as PostgresTransactionalClient & { end(options?: { readonly timeout?: number }): Promise<void> },
  mapError: PersistenceErrorMapper = defaultErrorMapper
): PostgresPersistenceRuntime {
  const persistence = createPostgresPersistenceAdapter(client, mapError);
  let closing: Promise<void> | null = null;
  return {
    persistence,
    close() {
      if (!closing) closing = client.end({ timeout: 5 });
      return closing;
    }
  };
}
