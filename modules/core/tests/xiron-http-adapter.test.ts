import { describe, expect, it, vi } from "vitest";
import { createXironHttpAdapter } from "../src/server.js";

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify({ message: "ok", status, data }), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

describe("Xiron HTTP adapter", () => {
  it("registers an Assembly using the Xiron wire contract and bearer authentication", async () => {
    const fetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ key: { assembly_id: "billing", version: "1.0.0" }, status: "registered" }));
    const adapter = createXironHttpAdapter({ baseUrl: "https://xiron.example/runtime", token: "secret", fetch });
    const registration = {
      assembly: { metadata: { id: "billing" }, capabilities: [] },
      key: { assembly_id: "billing", version: "1.0.0", env: "production" }
    };

    await expect(adapter.registerAssembly(registration)).resolves.toMatchObject({
      ok: true, value: { status: "registered" }
    });
    expect(fetch).toHaveBeenCalledWith(
      new URL("https://xiron.example/runtime/v1/register"),
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer secret", "Content-Type": "application/json" }),
        body: JSON.stringify(registration)
      })
    );
  });

  it("creates an instance and executes with detached mode and idempotency identities", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ id: "inst_123", status: "running", assembly_id: "billing" }))
      .mockResolvedValueOnce(jsonResponse({ execution_id: "exec_123", instance_id: "inst_123", status: "pending" }, 202));
    const adapter = createXironHttpAdapter({ baseUrl: "http://127.0.0.1:8080/", token: "token", fetch });
    const key = { assembly_id: "billing", version: "1.0.0", env: "production" };
    const instance = await adapter.createInstance(key);
    expect(instance).toMatchObject({ ok: true, value: { id: "inst_123" } });

    const input = {
      params: { invoiceId: "inv-1" },
      mode: "detach" as const,
      attempt_id: "attempt-1",
      logical_operation_id: "invoice-1"
    };
    await expect(adapter.execute("inst_123", input)).resolves.toMatchObject({
      ok: true, value: { execution_id: "exec_123", status: "pending" }
    });
    expect(fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ key }));
    expect(fetch.mock.calls[1]?.[0]).toEqual(new URL("http://127.0.0.1:8080/v1/instances/inst_123/executions"));
    expect(fetch.mock.calls[1]?.[1]?.body).toBe(JSON.stringify(input));
  });

  it("reads execution state and result through instance-scoped resources", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ id: "exec_1", status: "suspended", waits: [] }))
      .mockResolvedValueOnce(jsonResponse({ execution_id: "exec_1", instance_id: "inst_1", status: "success", result: { ok: true } }));
    const adapter = createXironHttpAdapter({ baseUrl: "https://xiron.example", token: "token", fetch });

    await expect(adapter.getExecution("inst_1", "exec_1")).resolves.toMatchObject({
      ok: true, value: { id: "exec_1", status: "suspended" }
    });
    await expect(adapter.getExecutionResult("inst_1", "exec_1")).resolves.toMatchObject({
      ok: true, value: { execution_id: "exec_1", result: { ok: true } }
    });
    expect(fetch.mock.calls.map(call => String(call[0]))).toEqual([
      "https://xiron.example/v1/instances/inst_1/executions/exec_1",
      "https://xiron.example/v1/instances/inst_1/executions/exec_1/result"
    ]);
  });

  it("cancels and signals by Xiron's execution-scoped routes", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ id: "exec_1", status: "cancelled" }))
      .mockResolvedValueOnce(jsonResponse({ delivery_id: "delivery-1", status: "accepted" }));
    const adapter = createXironHttpAdapter({ baseUrl: "https://xiron.example", token: "token", fetch });

    await expect(adapter.cancelExecution("inst_1", "exec_1", "operator request")).resolves.toMatchObject({
      ok: true, value: { status: "cancelled" }
    });
    await expect(adapter.deliverSignal("exec_1", "payment.authorized", {
      deliveryId: "delivery-1", payload: { authorizationId: "auth-1" }, correlationKey: "order-1"
    })).resolves.toMatchObject({ ok: true });
    expect(fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ reason: "operator request" }));
    expect(fetch.mock.calls[1]?.[0]).toEqual(new URL("https://xiron.example/v1/executions/exec_1/signals/payment.authorized"));
    expect(fetch.mock.calls[1]?.[1]?.body).toBe(JSON.stringify({
      deliveryId: "delivery-1", payload: { authorizationId: "auth-1" }, correlationKey: "order-1"
    }));
  });

  it("maps retryable HTTP failures without treating authorization failures as retryable", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: "busy", message: "Runtime busy" }), { status: 503 }))
      .mockResolvedValueOnce(new Response("Unauthorized", { status: 401 }));
    const adapter = createXironHttpAdapter({ baseUrl: "https://xiron.example", token: "token", fetch });

    await expect(adapter.createInstance({ assembly_id: "billing" })).resolves.toMatchObject({
      ok: false, error: { code: "busy", message: "Runtime busy", retryable: true }
    });
    await expect(adapter.createInstance({ assembly_id: "billing" })).resolves.toMatchObject({
      ok: false, error: { code: "XIRON_HTTP_401", retryable: false }
    });
  });

  it("rejects malformed success envelopes and oversized responses", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: "missing data" }), { status: 200 }))
      .mockResolvedValueOnce(new Response("x".repeat(2 * 1024 * 1024 + 1), { status: 200 }));
    const adapter = createXironHttpAdapter({ baseUrl: "https://xiron.example", token: "token", fetch });

    await expect(adapter.createInstance({ assembly_id: "billing" })).resolves.toMatchObject({
      ok: false, error: { code: "XIRON_RESPONSE_INVALID", retryable: false }
    });
    await expect(adapter.createInstance({ assembly_id: "billing" })).resolves.toMatchObject({
      ok: false, error: { code: "XIRON_RESPONSE_TOO_LARGE", retryable: false }
    });
  });

  it("encodes path identifiers and rejects empty identifiers before making a request", async () => {
    const fetch = vi.fn(async () => jsonResponse({ id: "exec", status: "running" }));
    const adapter = createXironHttpAdapter({ baseUrl: "https://xiron.example", token: "token", fetch });

    await adapter.getExecution("instance/other", "exec?admin=true");
    expect(fetch.mock.calls[0]?.[0]).toEqual(new URL("https://xiron.example/v1/instances/instance%2Fother/executions/exec%3Fadmin%3Dtrue"));
    await expect(adapter.getExecution("", "exec")).rejects.toThrow("instanceId");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("requires a token and a safe absolute HTTP(S) base URL", () => {
    expect(() => createXironHttpAdapter({ baseUrl: "https://xiron.example", token: " " })).toThrow("token");
    expect(() => createXironHttpAdapter({ baseUrl: "file:///tmp/xiron", token: "token" })).toThrow("HTTP(S)");
    expect(() => createXironHttpAdapter({ baseUrl: "https://user:pass@xiron.example", token: "token" })).toThrow("HTTP(S)");
  });

  it("forwards AbortSignal and maps transport rejection to a retryable result", async () => {
    const controller = new AbortController();
    const fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.signal).toBe(controller.signal);
      throw new Error("connection reset");
    });
    const adapter = createXironHttpAdapter({ baseUrl: "https://xiron.example", token: "token", fetch });

    await expect(adapter.createInstance({ assembly_id: "billing" }, controller.signal)).resolves.toMatchObject({
      ok: false, error: { code: "XIRON_TRANSPORT_UNAVAILABLE", retryable: true }
    });
  });
});
