import { createPortToken } from "./token.js";
import type { Result } from "../contracts/result.js";
import type { RuntimeArtifact } from "./workflow-runtime.js";

/** A provider compiler transforms Clarity's canonical artifact without owning its identity. */
export interface WorkflowArtifactCompilerPort {
  readonly providerId: string;
  readonly sourceFormat: "clarity-assembly-v1";
  readonly targetFormat: string;
  compile(artifact: RuntimeArtifact, signal?: AbortSignal): Promise<Result<RuntimeArtifact>>;
}

export const workflowArtifactCompilerPort = createPortToken<WorkflowArtifactCompilerPort>("workflow.artifact-compiler");
