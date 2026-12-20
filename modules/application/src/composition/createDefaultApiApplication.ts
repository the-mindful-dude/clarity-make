import {
  createPostgresPersistenceAdapter,
  createSupabaseAuthenticationAdapter
} from "@repo/core/server";
import { createPostgresWorkspaceAccessAdapter } from "@repo/workspace/server";
import { createApiApplication } from "./createApiApplication.js";

/**
 * Production API composition. Infrastructure adapters are selected inside the
 * application boundary so HTTP apps depend only on @repo/application/api.
 */
export async function createDefaultApiApplication() {
  const persistence = createPostgresPersistenceAdapter();
  return createApiApplication({
    authentication: createSupabaseAuthenticationAdapter(),
    workspaceAccess: createPostgresWorkspaceAccessAdapter(persistence),
    persistence
  });
}
