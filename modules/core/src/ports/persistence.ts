import { createPortToken } from "./token.js";

export interface SqlStatement {
  readonly text: string;
  readonly values: readonly unknown[];
}

export interface PersistenceSession {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    statement: SqlStatement
  ): Promise<readonly T[]>;
}

export interface PersistencePort {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    statement: SqlStatement
  ): Promise<import("../contracts/result.js").Result<readonly T[]>>;

  transaction<T>(
    work: (session: PersistenceSession) => Promise<T>
  ): Promise<import("../contracts/result.js").Result<T>>;
}

export const persistencePort = createPortToken<PersistencePort>("core.persistence");
