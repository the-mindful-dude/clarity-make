import { failure, success } from "../contracts/result.js";
import type { Result } from "../contracts/result.js";
import type {
  XironAssemblyRegistration,
  XironExecuteInput,
  XironExecution,
  XironExecutionResult,
  XironInstance,
  XironRuntimePort,
  XironSignalInput
} from "../ports/xiron-runtime.js";

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

interface XironResponse<T> {
  readonly data?: T;
  readonly code?: string;
  readonly message?: string;
}

export interface XironHttpAdapterOptions {
  readonly baseUrl: string;
  readonly token: string;
  readonly fetch?: typeof fetch;
}

function validateOptions(options: XironHttpAdapterOptions): URL {
  if (typeof options.token !== "string" || options.token.trim().length === 0) {
    throw new TypeError("Xiron API token is required.");
  }
  let base: URL;
  try {
    base = new URL(options.baseUrl);
  } catch {
    throw new TypeError("Xiron baseUrl must be an absolute HTTP(S) URL.");
  }
  if ((base.protocol !== "http:" && base.protocol !== "https:") ||
      base.username || base.password || base.search || base.hash) {
    throw new TypeError("Xiron baseUrl must be HTTP(S) without credentials, query, or fragment.");
  }
  if (!options.fetch && typeof fetch !== "function") {
    throw new TypeError("A Fetch-compatible implementation is required.");
  }
  return new URL(base.toString().endsWith("/") ? base.toString() : base.toString() + "/");
}

function safeSegment(value: string, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > 512) {
    throw new TypeError(`${label} must be a non-empty string of at most 512 characters.`);
  }
  return encodeURIComponent(value);
}

function decodeResponse<T>(value: unknown): XironResponse<T> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as XironResponse<T>;
}

export function createXironHttpAdapter(options: XironHttpAdapterOptions): XironRuntimePort {
  const baseUrl = validateOptions(options);
  const requestFetch = options.fetch ?? fetch;
  const authorization = `Bearer ${options.token.trim()}`;

  async function request<T>(
    path: string,
    method: "GET" | "POST",
    body?: unknown,
    signal?: AbortSignal
  ): Promise<Result<T>> {
    let response: Response;
    try {
      const url = new URL(path.replace(/^\/+/, ""), baseUrl);
      response = await requestFetch(url, {
        method,
        headers: {
          Accept: "application/json",
          Authorization: authorization,
          ...(body === undefined ? {} : { "Content-Type": "application/json" })
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        ...(signal ? { signal } : {})
      });
    } catch (error) {
      if (signal?.aborted) {
        return failure({ code: "XIRON_REQUEST_ABORTED", message: "The Xiron request was aborted.", retryable: true });
      }
      return failure({
        code: "XIRON_TRANSPORT_UNAVAILABLE",
        message: error instanceof Error ? error.message : "The Xiron runtime could not be reached.",
        retryable: true
      });
    }

    let text: string;
    try {
      text = await response.text();
    } catch {
      return failure({ code: "XIRON_RESPONSE_UNREADABLE", message: "The Xiron response could not be read.", retryable: response.status >= 500 });
    }
    if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BYTES) {
      return failure({ code: "XIRON_RESPONSE_TOO_LARGE", message: "The Xiron response exceeded the 2 MiB limit.", retryable: false });
    }

    let payload: unknown;
    if (text.length > 0) {
      try {
        payload = JSON.parse(text);
      } catch {
        if (response.ok) {
          return failure({ code: "XIRON_RESPONSE_INVALID", message: "The Xiron runtime returned an invalid JSON response.", retryable: false });
        }
      }
    }

    const envelope = decodeResponse<T>(payload);
    if (!response.ok) {
      const code = typeof envelope?.code === "string" && envelope.code.length > 0
        ? envelope.code
        : `XIRON_HTTP_${response.status}`;
      const message = typeof envelope?.message === "string" && envelope.message.length > 0
        ? envelope.message
        : `Xiron request failed with HTTP ${response.status}.`;
      return failure({ code, message, retryable: response.status === 408 || response.status === 429 || response.status >= 500 });
    }
    if (!envelope || !("data" in envelope)) {
      return failure({ code: "XIRON_RESPONSE_INVALID", message: "The Xiron response did not contain a data payload.", retryable: false });
    }
    return success(envelope.data as T);
  }

  return {
    registerAssembly(input: XironAssemblyRegistration, signal?: AbortSignal) {
      return request<unknown>("v1/register", "POST", input, signal);
    },
    createInstance(key, signal?: AbortSignal) {
      return request<XironInstance>("v1/instances", "POST", { key }, signal);
    },
    execute(instanceId: string, input: XironExecuteInput, signal?: AbortSignal) {
      return request<unknown>(`v1/instances/${safeSegment(instanceId, "instanceId")}/executions`, "POST", input, signal);
    },
    getExecution(instanceId: string, executionId: string, signal?: AbortSignal) {
      return request<XironExecution>(
        `v1/instances/${safeSegment(instanceId, "instanceId")}/executions/${safeSegment(executionId, "executionId")}`,
        "GET",
        undefined,
        signal
      );
    },
    getExecutionResult(instanceId: string, executionId: string, signal?: AbortSignal) {
      return request<XironExecutionResult>(
        `v1/instances/${safeSegment(instanceId, "instanceId")}/executions/${safeSegment(executionId, "executionId")}/result`,
        "GET",
        undefined,
        signal
      );
    },
    cancelExecution(instanceId: string, executionId: string, reason?: string, signal?: AbortSignal) {
      return request<XironExecution>(
        `v1/instances/${safeSegment(instanceId, "instanceId")}/executions/${safeSegment(executionId, "executionId")}/cancel`,
        "POST",
        reason === undefined ? {} : { reason },
        signal
      );
    },
    deliverSignal(executionId: string, signalName: string, input: XironSignalInput, signal?: AbortSignal) {
      return request<unknown>(
        `v1/executions/${safeSegment(executionId, "executionId")}/signals/${safeSegment(signalName, "signalName")}`,
        "POST",
        input,
        signal
      );
    }
  };
}
