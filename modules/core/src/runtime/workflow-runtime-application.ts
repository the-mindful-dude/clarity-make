import { failure, success } from "../contracts/result.js";
import type { ApplicationError, Result } from "../contracts/result.js";
import type {
  RuntimeArtifact, RuntimeArtifactReference, RuntimeExecution, RuntimeExecutionRequest,
  RuntimeInstance, WorkflowRuntimePort
} from "../ports/workflow-runtime.js";
import type { WorkflowRuntimeResolver } from "./workflow-runtime-resolver.js";

export interface LaunchWorkflowCommand {
  readonly providerId: string;
  readonly artifact: RuntimeArtifact;
  readonly execution: RuntimeExecutionRequest & { readonly idempotencyKey: string };
  readonly signal?: AbortSignal;
}

export interface LaunchedWorkflow {
  readonly providerId: string;
  readonly artifact: RuntimeArtifactReference;
  readonly instance: RuntimeInstance;
  readonly execution: RuntimeExecution;
}

export interface WorkflowRuntimeApplication {
  launch(command: LaunchWorkflowCommand): Promise<Result<LaunchedWorkflow>>;
}

const invalid = (code: string, message: string): Result<never> =>
  failure({ code, message, retryable: false });

function validateCommand(command: LaunchWorkflowCommand): Result<true> {
  if (!command.providerId.trim()) return invalid("WORKFLOW_RUNTIME_PROVIDER_REQUIRED", "An explicit runtime provider must be selected.");
  if (!command.artifact.identity.trim() || !command.artifact.revision.trim() || !command.artifact.format.trim()) {
    return invalid("WORKFLOW_ARTIFACT_IDENTITY_INVALID", "Artifact identity, revision, and format are required.");
  }
  if (!command.execution.idempotencyKey.trim()) {
    return invalid("WORKFLOW_EXECUTION_IDEMPOTENCY_REQUIRED", "Execution start requires a stable idempotency key.");
  }
  if (command.signal?.aborted) {
    return failure({ code: "WORKFLOW_LAUNCH_ABORTED", message: "Workflow launch was aborted before runtime operations began.", retryable: true });
  }
  return success(true);
}

function providerError(resource: string, expected: string, actual: string): Result<never> {
  return invalid("WORKFLOW_RUNTIME_PROVIDER_MISMATCH", `Runtime ${resource} belongs to provider "${actual}", expected "${expected}".`);
}

/**
 * Coordinates the non-durable launch lifecycle through a selected runtime.
 * Durable scheduling, retries and recovery remain the provider's responsibility.
 * No implicit provider fallback or cross-provider resource adoption is allowed.
 */
export function createWorkflowRuntimeApplication(
  resolver: WorkflowRuntimeResolver
): WorkflowRuntimeApplication {
  return {
    async launch(command) {
      const validation = validateCommand(command);
      if (!validation.ok) return validation;

      const resolved = resolver.resolve(command.providerId);
      if (!resolved.ok) return resolved;
      const runtime: WorkflowRuntimePort = resolved.value;
      const capabilities = runtime.capabilities;

      if (!capabilities.artifactRegistration || !capabilities.instanceProvisioning) {
        return invalid("WORKFLOW_RUNTIME_CAPABILITY_UNAVAILABLE", `Provider "${runtime.providerId}" cannot register artifacts and provision instances.`);
      }
      if (command.execution.waitForCompletion === false && !capabilities.detachedExecution) {
        return invalid("WORKFLOW_RUNTIME_CAPABILITY_UNAVAILABLE", `Provider "${runtime.providerId}" does not support detached execution.`);
      }
      if (command.signal?.aborted) {
        return failure({ code: "WORKFLOW_LAUNCH_ABORTED", message: "Workflow launch was aborted before artifact registration.", retryable: true });
      }

      const registered = await runtime.registerArtifact(command.artifact, command.signal);
      if (!registered.ok) return registered;
      if (registered.value.provider !== runtime.providerId) {
        return providerError("artifact", runtime.providerId, registered.value.provider);
      }

      if (command.signal?.aborted) {
        return failure({ code: "WORKFLOW_LAUNCH_ABORTED", message: "Workflow launch was aborted after artifact registration.", retryable: true });
      }
      const provisioned = await runtime.provision(registered.value, command.signal);
      if (!provisioned.ok) return provisioned;
      if (provisioned.value.provider !== runtime.providerId) {
        return providerError("instance", runtime.providerId, provisioned.value.provider);
      }
      if (provisioned.value.artifact.provider !== runtime.providerId ||
          provisioned.value.artifact.artifactId !== registered.value.artifactId ||
          provisioned.value.artifact.revision !== registered.value.revision) {
        return invalid("WORKFLOW_RUNTIME_ARTIFACT_MISMATCH", "Provisioned instance does not reference the registered artifact revision.");
      }

      if (command.signal?.aborted) {
        return failure({ code: "WORKFLOW_LAUNCH_ABORTED", message: "Workflow launch was aborted before execution start.", retryable: true });
      }
      const started = await runtime.start(provisioned.value.id, command.execution, command.signal);
      if (!started.ok) return started;
      if (started.value.instanceId !== provisioned.value.id) {
        return invalid("WORKFLOW_RUNTIME_INSTANCE_MISMATCH", "Started execution references a different runtime instance.");
      }

      return success({
        providerId: runtime.providerId,
        artifact: registered.value,
        instance: provisioned.value,
        execution: started.value
      });
    }
  };
}
