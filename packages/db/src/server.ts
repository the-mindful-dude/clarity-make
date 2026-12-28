import postgres from "postgres";

/** A postgres.js client created on demand; importing this module reads no environment variables. */
export function createDatabaseClient(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) {
    throw new Error("DATABASE_URL environment variable is required");
  }

  return postgres(connectionString, {
    prepare: false
  });
}

export type DatabaseClient = ReturnType<typeof createDatabaseClient>;
