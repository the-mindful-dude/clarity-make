import { failure, success } from "../contracts/result.js";
import type { Result } from "../contracts/result.js";
import type { RuntimeArtifact } from "../ports/workflow-runtime.js";
import type { WorkflowArtifactCompilerResolver } from "./workflow-artifact-compiler-resolver.js";

export interface CompileWorkflowArtifactCommand {
  readonly providerId: string;
  readonly artifact: RuntimeArtifact;
  readonly signal?: AbortSignal;
}

export interface CompiledWorkflowArtifact {
  readonly providerId: string;
  readonly sourceFormat: "clarity-assembly-v1";
  readonly sourceDigest: string;
  readonly artifact: RuntimeArtifact;
}

export interface WorkflowArtifactCompilationApplication {
  compile(command: CompileWorkflowArtifactCommand): Promise<Result<CompiledWorkflowArtifact>>;
}

function invalid(code: string, message: string): Result<never> {
  return failure({ code, message, retryable: false });
}

/**
 * Translates a canonical immutable Clarity artifact for one selected provider.
 * It deliberately performs no registration, persistence, retry, or scheduling.
 */
export function createWorkflowArtifactCompilationApplication(
  resolver: WorkflowArtifactCompilerResolver
): WorkflowArtifactCompilationApplication {
  return {
    async compile(command) {
      const source = command.artifact;
      if (!command.providerId.trim()) return invalid("WORKFLOW_RUNTIME_PROVIDER_REQUIRED", "An explicit provider is required for artifact compilation.");
      if (source.format !== "clarity-assembly-v1" || !source.identity.trim() || !source.revision.trim() ||
          !source.digest || !/^sha256:[a-f0-9]{64}$/.test(source.digest)) {
        return invalid("WORKFLOW_CANONICAL_ARTIFACT_INVALID", "Compilation requires a valid immutable clarity-assembly-v1 artifact and SHA-256 digest.");
      }
      if (command.signal?.aborted) return failure({
        code: "WORKFLOW_ARTIFACT_COMPILATION_ABORTED",
        message: "Artifact compilation was aborted before provider resolution.",
        retryable: true
      });

      const resolved = resolver.resolve(command.providerId);
      if (!resolved.ok) return resolved;
      const compiler = resolved.value;
      if (compiler.sourceFormat !== source.format) return invalid(
        "WORKFLOW_ARTIFACT_SOURCE_FORMAT_UNSUPPORTED",
        `Compiler "${compiler.providerId}" does not accept "${source.format}".`
      );

      const compiled = await compiler.compile(source, command.signal);
      if (!compiled.ok) return compiled;
      if (compiled.value.identity !== source.identity || compiled.value.revision !== source.revision) {
        return invalid("WORKFLOW_ARTIFACT_IDENTITY_MISMATCH", "Provider compilation must preserve the canonical workflow identity and revision.");
      }
      if (compiled.value.format !== compiler.targetFormat || compiled.value.format === source.format) {
        return invalid("WORKFLOW_ARTIFACT_TARGET_FORMAT_INVALID", "Provider compiler returned an artifact outside its declared target format.");
      }
      if (command.signal?.aborted) return failure({
        code: "WORKFLOW_ARTIFACT_COMPILATION_ABORTED",
        message: "Artifact compilation was aborted before its result could be accepted.",
        retryable: true
      });

      return success({
        providerId: compiler.providerId,
        sourceFormat: source.format,
        sourceDigest: source.digest,
        artifact: compiled.value
      });
    }
  };
}
