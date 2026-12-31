import { describe, expect, it, vi } from "vitest";
import { createXironHttpAdapter } from "../src/server.js";

const artifact = {
  identity: "billing", revision: "1.2.0", format: "xiron-assembly",
  content: { metadata: { id: "billing" }, capabilities: [] }
};
function response(data: unknown, status = 200): Response {
  return new Response(JSON.stringify({ message: "ok", status, data }), { status, headers: { "Content-Type": "application/json" } });
}

describe("Xiron provider implements the provider-neutral runtime contract", () => {
  it("advertises capabilities without exposing provider-specific types to callers", () => {
    const runtime = createXironHttpAdapter({ baseUrl: "https://runtime.example", token: "secret", fetch: vi.fn() });
    expect(runtime.providerId).toBe("xiron");
    expect(runtime.capabilities).toEqual({
      artifactRegistration: true, instanceProvisioning: true, detachedExecution: true,
      executionInspection: true, resultRetrieval: true, cancellation: true, signals: true,
      eventStreaming: false, idempotentExecutionStart: false
    });
    expect(runtime).toHaveProperty("registerArtifact");
    expect(runtime).toHaveProperty("provision");
    expect(runtime).toHaveProperty("start");
    expect(runtime).toHaveProperty("inspect");
    expect(runtime).toHaveProperty("retrieveResult");
  });

  it("registers generic artifacts and returns provider-qualified immutable references", async () => {
    const fetch = vi.fn(async () => response({
      key: { assembly_id: "billing", version: "1.2.0", hash: "canonical-xiron-hash" }, status: "registered"
    }));
    const runtime = createXironHttpAdapter({ baseUrl: "https://runtime.example/api", token: "secret", fetch });
    await expect(runtime.registerArtifact({ ...artifact, format: "other-format" })).resolves.toMatchObject({
      ok: false, error: { code: "RUNTIME_ARTIFACT_FORMAT_UNSUPPORTED", retryable: false }
    });
    expect(fetch).not.toHaveBeenCalled();
    const result = await runtime.registerArtifact(artifact);
    expect(result).toEqual({
      ok: true, value: {
        provider: "xiron", artifactId: "billing", revision: "1.2.0",
        digest: "canonical-xiron-hash", metadata: { registrationStatus: "registered" }
      }
    });
    const init = fetch.mock.calls[0]?.[1] as RequestInit;
    expect(fetch.mock.calls[0]?.[0]).toEqual(new URL("https://runtime.example/api/v1/register"));
    expect(init.headers).toMatchObject({ Authorization: "Bearer secret" });
    expect(JSON.parse(String(init.body))).toEqual({ assembly: artifact.content, key: { assembly_id: "billing", version: "1.2.0" } });
  });

  it("refuses artifacts registered by another provider and provisions matching artifacts", async () => {
    const fetch = vi.fn(async () => response({ id: "inst_1", status: "running", assembly_id: "billing", version: "1.2.0" }));
    const runtime = createXironHttpAdapter({ baseUrl: "https://runtime.example", token: "secret", fetch });
    await expect(runtime.provision({ provider: "other", artifactId: "billing", revision: "1.2.0" })).resolves.toMatchObject({
      ok: false, error: { code: "RUNTIME_PROVIDER_MISMATCH", retryable: false }
    });
    expect(fetch).not.toHaveBeenCalled();
    const provisioned = await runtime.provision({ provider: "xiron", artifactId: "billing", revision: "1.2.0" });
    expect(provisioned).toMatchObject({ ok: true, value: { id: "inst_1", provider: "xiron", status: "ready" } });
  });

  it("normalizes execution states and translates provider-neutral execution requests", async () => {
    const fetch = vi.fn(async () => response({
      execution_id: "exec_1", instance_id: "inst_1", status: "suspended",
      correlation_id: "corr_1", parent_execution_id: "exec_parent", started_at: 1_800_000_000_000_000_000
    }, 202));
    const runtime = createXironHttpAdapter({ baseUrl: "https://runtime.example", token: "secret", fetch });
    const result = await runtime.start("inst_1", {
      input: { invoiceId: "inv_1" }, waitForCompletion: false,
      idempotencyKey: "logical-operation-1", correlationId: "trace-1"
    });
    expect(result).toMatchObject({
      ok: true, value: {
        id: "exec_1", instanceId: "inst_1", status: "suspended", providerStatus: "suspended",
        correlationId: "corr_1", parentExecutionId: "exec_parent"
      }
    });
    expect(fetch.mock.calls[0]?.[0]).toEqual(new URL("https://runtime.example/v1/instances/inst_1/executions"));
    expect(JSON.parse(String((fetch.mock.calls[0]?.[1] as RequestInit).body))).toEqual({
      params: { invoiceId: "inv_1" }, mode: "detach", logical_operation_id: "logical-operation-1"
    });
  });

  it("does not confuse a trace correlation ID with the stable logical operation identity", async () => {
    const fetch = vi.fn(async () => response({ execution_id: "exec_2", instance_id: "inst_1", status: "accepted" }, 202));
    const runtime = createXironHttpAdapter({ baseUrl: "https://runtime.example", token: "secret", fetch });
    await runtime.start("inst_1", { waitForCompletion: false, correlationId: "trace-only" });
    expect(JSON.parse(String((fetch.mock.calls[0]?.[1] as RequestInit).body))).toEqual({ params: {}, mode: "detach" });
  });

  it("inspects, retrieves, cancels and signals using the correct resource scopes", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(response({ id: "exec_1", status: "running", correlation_id: "corr_1" }))
      .mockResolvedValueOnce(response({ execution_id: "exec_1", instance_id: "inst_1", status: "success", result: { paid: true }, attempt_id: "attempt_1" }))
      .mockResolvedValueOnce(response({ id: "exec_1", status: "cancelled" }))
      .mockResolvedValueOnce(response({ delivery_id: "delivery_1", status: "accepted" }));
    const runtime = createXironHttpAdapter({ baseUrl: "https://runtime.example", token: "secret", fetch });
    await expect(runtime.inspect("inst_1", "exec_1")).resolves.toMatchObject({ ok: true, value: { status: "running" } });
    await expect(runtime.retrieveResult("inst_1", "exec_1")).resolves.toMatchObject({
      ok: true, value: { status: "succeeded", output: { paid: true }, metadata: { attemptId: "attempt_1" } }
    });
    await expect(runtime.cancel("inst_1", "exec_1", "operator")).resolves.toMatchObject({ ok: true, value: { status: "cancelled" } });
    await expect(runtime.publishSignal("exec_1", "payment.authorized", {
      deliveryId: "delivery_1", payload: { authorizationId: "auth_1" }, correlationKey: "order_1"
    })).resolves.toMatchObject({ ok: true });
    expect(fetch.mock.calls.map(call => String(call[0]))).toEqual([
      "https://runtime.example/v1/instances/inst_1/executions/exec_1",
      "https://runtime.example/v1/instances/inst_1/executions/exec_1/result",
      "https://runtime.example/v1/instances/inst_1/executions/exec_1/cancel",
      "https://runtime.example/v1/executions/exec_1/signals/payment.authorized"
    ]);
  });

  it("maps waiting, suspended, timeout and unknown provider states without losing raw state", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(response({ id: "e1", status: "timeout" }))
      .mockResolvedValueOnce(response({ id: "e2", status: "waiting" }))
      .mockResolvedValueOnce(response({ id: "e3", status: "provider_new_state" }));
    const runtime = createXironHttpAdapter({ baseUrl: "https://runtime.example", token: "secret", fetch });
    await expect(runtime.inspect("i1", "e1")).resolves.toMatchObject({ ok: true, value: { status: "timed_out", providerStatus: "timeout" } });
    await expect(runtime.inspect("i1", "e2")).resolves.toMatchObject({ ok: true, value: { status: "waiting", providerStatus: "waiting" } });
    await expect(runtime.inspect("i1", "e3")).resolves.toMatchObject({ ok: true, value: { status: "unknown", providerStatus: "provider_new_state" } });
  });

  it("maps retryability, rejects invalid envelopes and bounds response sizes", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "busy", message: "Busy" }), { status: 503 }))
      .mockResolvedValueOnce(new Response("Unauthorized", { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: "missing data" }), { status: 200 }))
      .mockResolvedValueOnce(new Response("x".repeat(2 * 1024 * 1024 + 1), { status: 200 }));
    const runtime = createXironHttpAdapter({ baseUrl: "https://runtime.example", token: "secret", fetch });
    await expect(runtime.provision({ provider: "xiron", artifactId: "a", revision: "1" })).resolves.toMatchObject({ ok: false, error: { code: "busy", retryable: true } });
    await expect(runtime.provision({ provider: "xiron", artifactId: "a", revision: "1" })).resolves.toMatchObject({ ok: false, error: { code: "RUNTIME_HTTP_401", retryable: false } });
    await expect(runtime.provision({ provider: "xiron", artifactId: "a", revision: "1" })).resolves.toMatchObject({ ok: false, error: { code: "RUNTIME_RESPONSE_INVALID" } });
    await expect(runtime.provision({ provider: "xiron", artifactId: "a", revision: "1" })).resolves.toMatchObject({ ok: false, error: { code: "RUNTIME_RESPONSE_TOO_LARGE" } });
  });

  it("encodes path identifiers, forwards abort signals, and validates configuration", async () => {
    const fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.signal).toBeDefined();
      throw new Error("connection reset");
    });
    const runtime = createXironHttpAdapter({ baseUrl: "https://runtime.example", token: "secret", fetch });
    const controller = new AbortController();
    await expect(runtime.inspect("instance/other", "execution?admin=true", controller.signal)).resolves.toMatchObject({
      ok: false, error: { code: "RUNTIME_TRANSPORT_UNAVAILABLE", retryable: true }
    });
    expect(String(fetch.mock.calls[0]?.[0])).toBe("https://runtime.example/v1/instances/instance%2Fother/executions/execution%3Fadmin%3Dtrue");
    expect(() => createXironHttpAdapter({ baseUrl: "file:///tmp/runtime", token: "secret" })).toThrow("HTTP(S)");
    expect(() => createXironHttpAdapter({ baseUrl: "https://user:pass@runtime.example", token: "secret" })).toThrow("HTTP(S)");
    expect(() => createXironHttpAdapter({ baseUrl: "https://runtime.example", token: " " })).toThrow("token");
  });
  it("enforces request deadlines across response-body reads and distinguishes caller aborts", async () => {
    vi.useFakeTimers();
    try {
      const stalledFetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
        })
      );
      const runtime = createXironHttpAdapter({ baseUrl: "https://runtime.example", token: "secret", requestTimeoutMs: 1_000, fetch: stalledFetch });
      const timed = runtime.inspect("instance-1", "execution-1");
      await vi.advanceTimersByTimeAsync(1_000);
      await expect(timed).resolves.toMatchObject({ ok: false, error: { code: "RUNTIME_REQUEST_TIMEOUT", retryable: true } });
      const bodyStalledFetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
        Promise.resolve(new Response(new ReadableStream<Uint8Array>({
          start(controller) {
            init?.signal?.addEventListener("abort", () => {
              controller.error(new DOMException("Aborted", "AbortError"));
            }, { once: true });
          }
        })))
      );
      const bodyRuntime = createXironHttpAdapter({
        baseUrl: "https://runtime.example", token: "secret", requestTimeoutMs: 1_000, fetch: bodyStalledFetch
      });
      const bodyTimed = bodyRuntime.inspect("instance-1", "execution-body");
      await vi.advanceTimersByTimeAsync(1_000);
      await expect(bodyTimed).resolves.toMatchObject({
        ok: false, error: { code: "RUNTIME_REQUEST_TIMEOUT", retryable: true }
      });

      const caller = new AbortController();
      const aborted = runtime.inspect("instance-1", "execution-2", caller.signal);
      caller.abort();
      await expect(aborted).resolves.toMatchObject({ ok: false, error: { code: "RUNTIME_REQUEST_ABORTED", retryable: true } });
      expect(stalledFetch).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it("rejects request deadlines outside the supported operational range", () => {
    expect(() => createXironHttpAdapter({ baseUrl: "https://runtime.example", token: "secret", requestTimeoutMs: 999 })).toThrow("between 1000 and 120000");
    expect(() => createXironHttpAdapter({ baseUrl: "https://runtime.example", token: "secret", requestTimeoutMs: 120_001 })).toThrow("between 1000 and 120000");
  });
});