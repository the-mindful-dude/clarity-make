import {
  createWorkflowArtifactCompilationApplication,
  failure,
  success,
} from "@repo/application/api";
import type {
  CompiledWorkflowArtifact,
  ImmutableAssembly,
  Result,
  RuntimeArtifactReference,
  WorkflowArtifactCompilerResolver,
  WorkflowRuntimeResolver,
} from "@repo/application/api";
import { getWorkflowRuntimeArtifact } from "@neuron/db";
import { compileAndPersistWorkflowVersion } from "./workflow-version-artifact.service.js";
import { persistRegisteredWorkflowRuntimeArtifact } from "./workflow-runtime-artifact.service.js";

export interface RegisterWorkflowVersionRuntimeArtifactInput {
  readonly workflowId: string;
  readonly userId: string;
  readonly versionNumber: number;
  readonly providerId: string;
  readonly signal?: AbortSignal;
}

export interface RegisteredWorkflowVersionRuntimeArtifact {
  readonly canonicalArtifact: ImmutableAssembly;
  readonly compiledArtifact?: CompiledWorkflowArtifact;
  readonly reference: RuntimeArtifactReference;
  readonly mapping: Awaited<ReturnType<typeof persistRegisteredWorkflowRuntimeArtifact>> extends Result<infer T> ? T : never;
}

export async function compileRegisterWorkflowVersionRuntimeArtifact(
  input: RegisterWorkflowVersionRuntimeArtifactInput,
  dependencies: {
    readonly compilerResolver: WorkflowArtifactCompilerResolver;
    readonly runtimeResolver: WorkflowRuntimeResolver;
  }
): Promise<Result<RegisteredWorkflowVersionRuntimeArtifact>> {
  const providerId = input.providerId.trim();
  if (!providerId) return failure({
    code: "WORKFLOW_RUNTIME_PROVIDER_REQUIRED",
    message: "An explicit runtime provider must be selected.",
    retryable: false,
  });
  if (input.signal?.aborted) return failure({
    code: "WORKFLOW_RUNTIME_REGISTRATION_ABORTED",
    message: "Workflow runtime artifact registration was aborted before compilation.",
    retryable: true,
  });

  // Resolve both sides of the provider contract before persisting a canonical
  // artifact. Misconfiguration must not leave a version appearing ready for
  // provider registration when no matching compiler/runtime can accept it.
  const compiler = dependencies.compilerResolver.resolve(providerId);
  if (!compiler.ok) return compiler;
  if (compiler.value.providerId !== providerId) return failure({
    code: "WORKFLOW_ARTIFACT_COMPILER_PROVIDER_MISMATCH",
    message: "Resolved artifact compiler does not match the explicitly selected provider.",
    retryable: false,
  });

  const resolved = dependencies.runtimeResolver.resolve(providerId);
  if (!resolved.ok) return resolved;
  const runtime = resolved.value;
  if (runtime.providerId !== providerId) return failure({
    code: "WORKFLOW_RUNTIME_PROVIDER_MISMATCH",
    message: "Resolved runtime provider does not match the explicitly selected provider.",
    retryable: false,
  });
  if (!runtime.capabilities.artifactRegistration) return failure({
    code: "WORKFLOW_RUNTIME_REGISTRATION_UNSUPPORTED",
    message: `Runtime provider "${providerId}" does not support artifact registration.`,
    retryable: false,
  });

  const canonical = await compileAndPersistWorkflowVersion(input);
  if (!canonical.ok) return canonical;

  // Provider registrations are immutable for a canonical version/provider pair.
  // Reuse the owner-scoped mapping instead of recompiling and issuing another
  // remote registration request on every repeated deployment preparation.
  const existing = await getWorkflowRuntimeArtifact({
    workflowId: input.workflowId,
    userId: input.userId,
    versionNumber: input.versionNumber,
    providerId,
  });
  if (existing) {
    if (existing.canonicalDigest !== canonical.value.digest) return failure({
      code: "WORKFLOW_RUNTIME_ARTIFACT_SOURCE_MISMATCH",
      message: "Stored provider artifact mapping does not match the canonical workflow version digest.",
      retryable: false,
    });
    const reference: RuntimeArtifactReference = {
      provider: existing.providerId,
      artifactId: existing.artifactId,
      revision: existing.artifactRevision,
      ...(existing.artifactDigest ? { digest: existing.artifactDigest } : {}),
      ...(existing.metadata && typeof existing.metadata === "object"
        ? { metadata: existing.metadata as Readonly<Record<string, unknown>> }
        : {}),
    };
    return success({
      canonicalArtifact: canonical.value,
      reference,
      mapping: existing,
    });
  }

  const compilation = await createWorkflowArtifactCompilationApplication(dependencies.compilerResolver).compile({
    providerId,
    artifact: canonical.value,
    signal: input.signal,
  });
  if (!compilation.ok) return compilation;

  if (input.signal?.aborted) return failure({
    code: "WORKFLOW_RUNTIME_REGISTRATION_ABORTED",
    message: "Workflow runtime artifact registration was aborted before provider registration.",
    retryable: true,
  });

  const registered = await runtime.registerArtifact(compilation.value.artifact, input.signal);
  if (!registered.ok) return registered;
  if (registered.value.provider !== providerId) return failure({
    code: "WORKFLOW_RUNTIME_ARTIFACT_PROVIDER_MISMATCH",
    message: "Runtime registration returned an artifact reference for a different provider.",
    retryable: false,
  });

  const persisted = await persistRegisteredWorkflowRuntimeArtifact({
    workflowId: input.workflowId,
    userId: input.userId,
    versionNumber: input.versionNumber,
    providerArtifactFormat: compilation.value.artifact.format,
    reference: registered.value,
  });
  if (!persisted.ok) return persisted;

  return success({
    canonicalArtifact: canonical.value,
    compiledArtifact: compilation.value,
    reference: registered.value,
    mapping: persisted.value,
  });
}
