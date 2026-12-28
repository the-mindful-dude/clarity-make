import {
  createPostgresPersistenceRuntime,
  createSupabaseAuthenticationAdapter
} from "@repo/core/server";
import { createPostgresWorkspaceAccessAdapter } from "@repo/workspace/server";
import { createApiApplication } from "./createApiApplication.js";

/** Production API runtime owns its PostgreSQL pool and exposes explicit disposal. */
export async function createDefaultApiApplicationRuntime() {
  const database = createPostgresPersistenceRuntime();
  try {
    const application = await createApiApplication({
      authentication: createSupabaseAuthenticationAdapter(),
      workspaceAccess: createPostgresWorkspaceAccessAdapter(database.persistence),
      persistence: database.persistence
    });
    return { application, persistence: database.persistence, close: database.close };
  } catch (compositionError) {
    try {
      await database.close();
    } catch (disposalError) {
      throw new AggregateError(
        [compositionError, disposalError],
        "API application composition failed and the owned PostgreSQL pool could not be closed.",
        { cause: compositionError }
      );
    }
    throw compositionError;
  }
}

/** Compatibility factory for application-only consumers. Long-lived processes should use the runtime factory. */
export async function createDefaultApiApplication() {
  const runtime = await createDefaultApiApplicationRuntime();
  return runtime.application;
}
