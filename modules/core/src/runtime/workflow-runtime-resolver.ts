import { failure, success } from "../contracts/result.js";
import type { Result } from "../contracts/result.js";
import type { WorkflowRuntimePort } from "../ports/workflow-runtime.js";

export interface WorkflowRuntimeResolver {
  resolve(providerId: string): Result<WorkflowRuntimePort>;
  list(): readonly string[];
}

/**
 * Explicit provider registry used by application composition. It never falls
 * back to another provider implicitly: a missing configured provider is a
 * startup/configuration error, not a reason to run work elsewhere.
 */
export function createWorkflowRuntimeResolver(
  providers: readonly WorkflowRuntimePort[]
): WorkflowRuntimeResolver {
  const byId = new Map<string, WorkflowRuntimePort>();
  for (const provider of providers) {
    const id = provider.providerId.trim();
    if (!id) throw new TypeError("Workflow runtime providerId must not be empty.");
    if (byId.has(id)) throw new TypeError(`Workflow runtime provider "${id}" is registered more than once.`);
    byId.set(id, provider);
  }

  return {
    resolve(providerId) {
      const id = providerId.trim();
      const provider = byId.get(id);
      return provider
        ? success(provider)
        : failure({
            code: "WORKFLOW_RUNTIME_PROVIDER_NOT_CONFIGURED",
            message: id ? `Workflow runtime provider "${id}" is not configured.` : "A workflow runtime provider must be selected.",
            retryable: false
          });
    },
    list() {
      return [...byId.keys()].sort();
    }
  };
}
