import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "../src/client.js";

describe("@repo/api-client", () => {
  it("uses the configured origin and injects an access token", async () => {
    const fetcherMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ id: "p-1" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    }));
    const fetcher = fetcherMock as unknown as typeof fetch;
    const client = createApiClient({
      baseUrl: "https://api.example.test/v1",
      getAccessToken: async () => "access-token",
      fetcher
    });

    const result = await client.request<{ id: string }>("projects", { method: "GET" });

    expect(result).toEqual({ ok: true, data: { id: "p-1" }, status: 200 });
    const firstCall = fetcherMock.mock.calls[0];
    expect(firstCall?.[1]?.headers).toBeInstanceOf(Headers);
    expect(new Headers(firstCall?.[1]?.headers).get("authorization")).toBe("Bearer access-token");
  });

  it("rejects requests that escape the configured origin", async () => {
    const fetcher = vi.fn() as unknown as typeof fetch;
    const client = createApiClient({ baseUrl: "https://api.example.test", fetcher });
    const result = await client.request("https://other.example.test/steal");

    expect(result).toMatchObject({ ok: false, error: { code: "INVALID_REQUEST_ORIGIN" } });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("maps HTTP errors into safe structured failures", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      code: "PROJECT_FORBIDDEN", message: "Access denied"
    }), { status: 403 })) as unknown as typeof fetch;
    const client = createApiClient({ baseUrl: "https://api.example.test", fetcher });

    const result = await client.request("projects/p-1");

    expect(result).toEqual({
      ok: false,
      error: { code: "PROJECT_FORBIDDEN", message: "Access denied", retryable: false, status: 403 }
    });
  });
});
