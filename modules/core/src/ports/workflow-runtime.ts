import { createPortToken } from "./token.js";
import type { Result } from "../contracts/result.js";

/** Provider-neutral reference to an immutable executable artifact. */
export interface RuntimeArtifact {
  readonly identity: string;
  readonly revision: string;
  readonly digest?: string;
  readonly format: string;
  readonly content: unknown;
  readonly configuration?: unknown;
}

export interface RuntimeArtifactReference {
  readonly provider: string;
  readonly artifactId: string;
  readonly revision: string;
  readonly digest?: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface RuntimeInstance {
  readonly id: string;
  readonly provider: string;
  readonly artifact: RuntimeArtifactReference;
  readonly status: "provisioning" | "ready" | "stopped" | "unavailable" | "unknown";
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export type RuntimeExecutionStatus =
  | "accepted" | "queued" | "running" | "waiting" | "suspended"
  | "succeeded" | "failed" | "cancelled" | "timed_out" | "unknown";

export interface RuntimeExecution {
  readonly id: string;
  readonly instanceId: string;
  readonly status: RuntimeExecutionStatus;
  readonly providerStatus: string;
  readonly correlationId?: string;
  readonly parentExecutionId?: string;
  readonly startedAt?: string;
  readonly completedAt?: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface RuntimeExecutionResult {
  readonly executionId: string;
  readonly instanceId: string;
  readonly status: RuntimeExecutionStatus;
  readonly output?: unknown;
  readonly error?: { readonly code?: string; readonly message: string };
  readonly completedAt?: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface RuntimeExecutionRequest {
  readonly input?: Readonly<Record<string, unknown>>;
  readonly waitForCompletion?: boolean;
  /** Stable across retries/restarts of one logical operation; never an attempt ID. */
  readonly idempotencyKey?: string;
  /** Observability/trace correlation. Providers must not treat this as an idempotency key. */
  readonly correlationId?: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface RuntimeSignal {
  readonly deliveryId: string;
  readonly payload?: Readonly<Record<string, unknown>>;
  readonly correlationKey?: string;
}

export interface RuntimeProviderCapabilities {
  readonly artifactRegistration: boolean;
  readonly instanceProvisioning: boolean;
  readonly detachedExecution: boolean;
  readonly executionInspection: boolean;
  readonly resultRetrieval: boolean;
  readonly cancellation: boolean;
  readonly signals: boolean;
  readonly eventStreaming: boolean;
  /** True only when the provider durably deduplicates repeated start requests by idempotencyKey. */
  readonly idempotentExecutionStart?: boolean;
}

/**
 * Provider-neutral execution boundary. Runtime durability, scheduling, retries,
 * and recovery are implementation responsibilities and never leak into callers.
 */
export interface WorkflowRuntimePort {
  readonly providerId: string;
  readonly capabilities: RuntimeProviderCapabilities;
  registerArtifact(artifact: RuntimeArtifact, signal?: AbortSignal): Promise<Result<RuntimeArtifactReference>>;
  provision(artifact: RuntimeArtifactReference, signal?: AbortSignal): Promise<Result<RuntimeInstance>>;
  start(instanceId: string, request: RuntimeExecutionRequest, signal?: AbortSignal): Promise<Result<RuntimeExecution>>;
  inspect(instanceId: string, executionId: string, signal?: AbortSignal): Promise<Result<RuntimeExecution>>;
  retrieveResult(instanceId: string, executionId: string, signal?: AbortSignal): Promise<Result<RuntimeExecutionResult>>;
  cancel(instanceId: string, executionId: string, reason?: string, signal?: AbortSignal): Promise<Result<RuntimeExecution>>;
  publishSignal(executionId: string, name: string, signal: RuntimeSignal, abortSignal?: AbortSignal): Promise<Result<unknown>>;
}

export const workflowRuntimePort = createPortToken<WorkflowRuntimePort>("runtime.workflow");
