import { failure, success } from "../../contracts/result.js";
import type { Result } from "../../contracts/result.js";
import type {
  RuntimeArtifact, RuntimeArtifactReference, RuntimeExecution, RuntimeExecutionRequest,
  RuntimeExecutionResult, RuntimeExecutionStatus, RuntimeInstance, RuntimeSignal,
  WorkflowRuntimePort
} from "../../ports/workflow-runtime.js";

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const PROVIDER_ID = "xiron";

interface Envelope<T> { readonly data?: T; readonly code?: string; readonly message?: string; }
interface XironKey { readonly assembly_id: string; readonly version?: string; readonly hash?: string; readonly env?: string; }
interface XironRegistration { readonly key: XironKey; readonly status?: string; readonly message?: string; }
interface XironInstance { readonly id: string; readonly status: string; readonly assembly_id: string; readonly version?: string; readonly hash?: string; readonly env?: string; }
interface XironExecution { readonly id?: string; readonly execution_id?: string; readonly instance_id?: string; readonly correlation_id?: string; readonly status: string; readonly started_at?: number; readonly completed_at?: number; readonly time?: string; readonly error?: string; readonly parent_execution_id?: string; }
interface XironResult { readonly execution_id: string; readonly instance_id?: string; readonly status: string; readonly result?: unknown; readonly error?: { readonly code?: string; readonly message: string }; readonly completed_at?: string; readonly attempt_id?: string; }

export interface XironHttpAdapterOptions {
  readonly baseUrl: string;
  readonly token: string;
  /** Request deadline in milliseconds. Defaults to 30 seconds; valid range is 1–120 seconds. */
  readonly requestTimeoutMs?: number;
  readonly fetch?: typeof fetch;
}

function validateOptions(options: XironHttpAdapterOptions): URL {
  const timeout = options.requestTimeoutMs ?? 30_000;
  if (!Number.isInteger(timeout) || timeout < 1_000 || timeout > 120_000) {
    throw new TypeError("Runtime requestTimeoutMs must be an integer between 1000 and 120000 milliseconds.");
  }
  if (typeof options.token !== "string" || options.token.trim().length === 0) throw new TypeError("Runtime API token is required.");
  let base: URL;
  try { base = new URL(options.baseUrl); } catch { throw new TypeError("Runtime baseUrl must be an absolute HTTP(S) URL."); }
  if ((base.protocol !== "http:" && base.protocol !== "https:") || base.username || base.password || base.search || base.hash) {
    throw new TypeError("Runtime baseUrl must be HTTP(S) without credentials, query, or fragment.");
  }
  if (!options.fetch && typeof fetch !== "function") throw new TypeError("A Fetch-compatible implementation is required.");
  return new URL(base.toString().endsWith("/") ? base.toString() : base.toString() + "/");
}

function segment(value: string, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > 512) throw new TypeError(`${label} must be a non-empty string of at most 512 characters.`);
  return encodeURIComponent(value);
}

function normalizeStatus(value: string): RuntimeExecutionStatus {
  switch (value.toLowerCase()) {
    case "pending": case "accepted": return "accepted";
    case "queued": return "queued";
    case "running": return "running";
    case "suspended": return "suspended";
    case "waiting": return "waiting";
    case "success": case "succeeded": return "succeeded";
    case "failed": case "error": return "failed";
    case "cancelled": case "canceled": return "cancelled";
    case "timeout": case "timed_out": return "timed_out";
    default: return "unknown";
  }
}

function timestamp(value: number | undefined): string | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  // Xiron's execution timestamps are Unix nanoseconds.
  const date = new Date(value / 1_000_000);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function execution(value: XironExecution, instanceId: string): RuntimeExecution {
  const id = value.id ?? value.execution_id;
  if (!id) throw new TypeError("Runtime response omitted execution identity.");
  const startedAt = timestamp(value.started_at);
  const completedAt = timestamp(value.completed_at);
  return {
    id,
    instanceId,
    status: normalizeStatus(value.status),
    providerStatus: value.status,
    ...(value.correlation_id ? { correlationId: value.correlation_id } : {}),
    ...(value.parent_execution_id ? { parentExecutionId: value.parent_execution_id } : {}),
    ...(startedAt ? { startedAt } : {}),
    ...(completedAt ? { completedAt } : {})
  };
}

function envelope<T>(value: unknown): Envelope<T> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Envelope<T> : null;
}

export function createXironHttpAdapter(options: XironHttpAdapterOptions): WorkflowRuntimePort {
  const baseUrl = validateOptions(options);
  const requestFetch = options.fetch ?? fetch;
  const authorization = `Bearer ${options.token.trim()}`;

  async function request<T>(path: string, method: "GET" | "POST", body?: unknown, signal?: AbortSignal): Promise<Result<T>> {
    const controller = new AbortController();
    const timeoutMs = options.requestTimeoutMs ?? 30_000;
    let timedOut = false;
    const abortFromCaller = () => controller.abort(signal?.reason);
    if (signal?.aborted) abortFromCaller();
    else signal?.addEventListener("abort", abortFromCaller, { once: true });
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error("Runtime request deadline exceeded."));
    }, timeoutMs);

    let response: Response;
    let text: string;
    try {
      response = await requestFetch(new URL(path.replace(/^\/+/, ""), baseUrl), {
        method,
        headers: { Accept: "application/json", Authorization: authorization, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: controller.signal
      });
      // Keep the deadline active while consuming the body; fetch may resolve headers before a stalled stream delivers its payload.
      text = await response.text();
    } catch (error) {
      if (timedOut) return failure({ code: "RUNTIME_REQUEST_TIMEOUT", message: "The runtime request exceeded its " + timeoutMs + " ms deadline.", retryable: true });
      if (signal?.aborted) return failure({ code: "RUNTIME_REQUEST_ABORTED", message: "The runtime request was aborted by its caller.", retryable: true });
      return failure({ code: "RUNTIME_TRANSPORT_UNAVAILABLE", message: error instanceof Error ? error.message : "The runtime could not be reached.", retryable: true });
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abortFromCaller);
    }

    if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BYTES) return failure({ code: "RUNTIME_RESPONSE_TOO_LARGE", message: "The runtime response exceeded the 2 MiB limit.", retryable: false });
    let payload: unknown;
    if (text.length) {
      try { payload = JSON.parse(text); } catch {
        if (response.ok) return failure({ code: "RUNTIME_RESPONSE_INVALID", message: "The runtime returned invalid JSON.", retryable: false });
      }
    }
    const result = envelope<T>(payload);
    if (!response.ok) return failure({
      code: typeof result?.code === "string" && result.code ? result.code : "RUNTIME_HTTP_" + response.status,
      message: typeof result?.message === "string" && result.message ? result.message : "Runtime request failed with HTTP " + response.status + ".",
      retryable: response.status === 408 || response.status === 429 || response.status >= 500
    });
    if (!result || !("data" in result)) return failure({ code: "RUNTIME_RESPONSE_INVALID", message: "The runtime response did not contain a data payload.", retryable: false });
    return success(result.data as T);
  }

  return {
    providerId: PROVIDER_ID,
    capabilities: {
      artifactRegistration: true, instanceProvisioning: true, detachedExecution: true,
      executionInspection: true, resultRetrieval: true, cancellation: true,
      signals: true, eventStreaming: false, idempotentExecutionStart: false
    },

    async registerArtifact(artifact: RuntimeArtifact, signal?: AbortSignal) {
      if (!artifact.identity.trim() || !artifact.revision.trim() || !artifact.format.trim()) {
        return failure({ code: "RUNTIME_ARTIFACT_INVALID", message: "Artifact identity, revision, and format are required.", retryable: false });
      }
      if (artifact.format !== "xiron-assembly") {
        return failure({ code: "RUNTIME_ARTIFACT_FORMAT_UNSUPPORTED", message: `Xiron cannot register artifact format "${artifact.format}".`, retryable: false });
      }
      const key: XironKey = {
        assembly_id: artifact.identity,
        version: artifact.revision,
      };
      const registered = await request<XironRegistration>("v1/register", "POST", {
        assembly: artifact.content,
        key,
        ...(artifact.configuration === undefined ? {} : { execution_configurations: artifact.configuration })
      }, signal);
      if (!registered.ok) return registered;
      const resolved = registered.value.key;
      if (!resolved?.assembly_id || !resolved.version) {
        return failure({ code: "RUNTIME_REGISTRATION_INVALID", message: "The runtime registration response omitted its artifact key.", retryable: false });
      }
      return success({
        provider: PROVIDER_ID, artifactId: resolved.assembly_id, revision: resolved.version,
        ...(resolved.hash ? { digest: resolved.hash } : {}),
        metadata: { registrationStatus: registered.value.status ?? "unknown" }
      });
    },

    async provision(artifact: RuntimeArtifactReference, signal?: AbortSignal) {
      if (artifact.provider !== PROVIDER_ID) return failure({ code: "RUNTIME_PROVIDER_MISMATCH", message: "The artifact reference belongs to a different runtime provider.", retryable: false });
      const created = await request<XironInstance>("v1/instances", "POST", {
        key: { assembly_id: artifact.artifactId, version: artifact.revision }
      }, signal);
      if (!created.ok) return created;
      return success({
        id: created.value.id, provider: PROVIDER_ID, artifact,
        status: created.value.status === "running" ? "ready" : "unknown",
        metadata: { providerStatus: created.value.status }
      });
    },

    async start(instanceId: string, input: RuntimeExecutionRequest, signal?: AbortSignal) {
      const mode = input.waitForCompletion ? "wait" : "detach";
      const body = {
        params: input.input ?? {}, mode,
        // Xiron defines logical_operation_id as stable across retries/restarts.
        // Clarity idempotency keys have those semantics; trace correlation does not.
        ...(input.idempotencyKey ? { logical_operation_id: input.idempotencyKey } : {})
      };
      const started = await request<XironExecution & { readonly result?: unknown }>(
        `v1/instances/${segment(instanceId, "instanceId")}/executions`, "POST", body, signal
      );
      if (!started.ok) return started;
      const id = started.value.id ?? started.value.execution_id;
      if (!id) return failure({ code: "RUNTIME_EXECUTION_INVALID", message: "The runtime did not return an execution identifier.", retryable: false });
      return success(execution(started.value, instanceId));
    },

    async inspect(instanceId: string, executionId: string, signal?: AbortSignal) {
      const inspected = await request<XironExecution>(
        `v1/instances/${segment(instanceId, "instanceId")}/executions/${segment(executionId, "executionId")}`, "GET", undefined, signal
      );
      return inspected.ok ? success(execution(inspected.value, instanceId)) : inspected;
    },

    async retrieveResult(instanceId: string, executionId: string, signal?: AbortSignal) {
      const retrieved = await request<XironResult>(
        `v1/instances/${segment(instanceId, "instanceId")}/executions/${segment(executionId, "executionId")}/result`, "GET", undefined, signal
      );
      if (!retrieved.ok) return retrieved;
      return success({
        executionId: retrieved.value.execution_id, instanceId: retrieved.value.instance_id ?? instanceId,
        status: normalizeStatus(retrieved.value.status),
        ...(retrieved.value.result === undefined ? {} : { output: retrieved.value.result }),
        ...(retrieved.value.error ? { error: retrieved.value.error } : {}),
        ...(retrieved.value.completed_at ? { completedAt: retrieved.value.completed_at } : {}),
        ...(retrieved.value.attempt_id ? { metadata: { attemptId: retrieved.value.attempt_id } } : {})
      });
    },

    async cancel(instanceId: string, executionId: string, reason?: string, signal?: AbortSignal) {
      const cancelled = await request<XironExecution>(
        `v1/instances/${segment(instanceId, "instanceId")}/executions/${segment(executionId, "executionId")}/cancel`,
        "POST", reason === undefined ? {} : { reason }, signal
      );
      return cancelled.ok ? success(execution(cancelled.value, instanceId)) : cancelled;
    },

    publishSignal(executionId: string, name: string, input: RuntimeSignal, signal?: AbortSignal) {
      return request<unknown>(
        `v1/executions/${segment(executionId, "executionId")}/signals/${segment(name, "signalName")}`,
        "POST", { deliveryId: input.deliveryId, ...(input.payload ? { payload: input.payload } : {}), ...(input.correlationKey ? { correlationKey: input.correlationKey } : {}) }, signal
      );
    }
  };
}
