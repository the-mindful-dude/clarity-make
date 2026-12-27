import { failure, success } from "../contracts/result.js";
import type { Result } from "../contracts/result.js";
import type { WorkflowArtifactCompilerPort } from "../ports/workflow-artifact-compiler.js";

export interface WorkflowArtifactCompilerResolver {
  resolve(providerId: string): Result<WorkflowArtifactCompilerPort>;
  list(): readonly string[];
}

/** Compiler selection is explicit and fail-closed, matching runtime provider selection. */
export function createWorkflowArtifactCompilerResolver(
  compilers: readonly WorkflowArtifactCompilerPort[]
): WorkflowArtifactCompilerResolver {
  const byId = new Map<string, WorkflowArtifactCompilerPort>();
  for (const compiler of compilers) {
    const id = compiler.providerId.trim();
    if (!id) throw new TypeError("Workflow artifact compiler providerId must not be empty.");
    if (!compiler.targetFormat.trim()) throw new TypeError(`Workflow artifact compiler "${id}" must declare a target format.`);
    if (byId.has(id)) throw new TypeError(`Workflow artifact compiler "${id}" is registered more than once.`);
    byId.set(id, compiler);
  }
  return {
    resolve(providerId) {
      const id = providerId.trim();
      const compiler = byId.get(id);
      return compiler ? success(compiler) : failure({
        code: "WORKFLOW_ARTIFACT_COMPILER_NOT_CONFIGURED",
        message: id ? `No artifact compiler is configured for provider "${id}".` : "A runtime provider must be selected for artifact compilation.",
        retryable: false
      });
    },
    list() { return [...byId.keys()].sort(); }
  };
}
