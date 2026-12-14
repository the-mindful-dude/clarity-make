import { describe, expect, it, vi } from "vitest";
import type { ApiClient } from "@repo/api-client/client";
import { success } from "../src/client.js";
import { createApiTransportAdapter } from "../src/server.js";

describe("core API transport adapter", () => {
  it("maps the technical client result to the core Result contract", async () => {
    const request = vi.fn(async <T>() => ({
      ok: true as const, data: { id: "p-1" } as T, status: 200
    }));
    const client: ApiClient = { request };
    const adapter = createApiTransportAdapter(client);

    await expect(adapter.request<{ id: string }>("projects/p-1")).resolves.toEqual(
      success({ id: "p-1" })
    );
    expect(client.request).toHaveBeenCalledWith("projects/p-1", {});
  });

  it("maps transport errors without leaking provider-specific response types", async () => {
    const client: ApiClient = {
      request: async <T>() => ({
        ok: false as const,
        error: { code: "HTTP_503", message: "Service unavailable", retryable: true, status: 503 }
      })
    };
    const adapter = createApiTransportAdapter(client);

    await expect(adapter.request("projects")).resolves.toEqual({
      ok: false,
      error: { code: "HTTP_503", message: "Service unavailable", retryable: true }
    });
  });
});
