import { describe, expect, it, vi } from "vitest";
import { createFetchApiTransport } from "./fetch-api-transport.js";

describe("fetch API transport", () => {
  it("sends bearer credentials and decodes JSON without deciding HTTP status semantics", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ message: "forbidden" }), {
        status: 403,
        headers: { "content-type": "application/json" },
      }),
    );
    const transport = createFetchApiTransport({
      baseUrl: "https://api.example.test/",
      fetcher,
    });

    const result = await transport.request<{ message: string }>({
      path: "/workflows",
      accessToken: "verified-at-boundary",
    });

    expect(fetcher).toHaveBeenCalledWith(
      "https://api.example.test/workflows",
      expect.objectContaining({
        method: "GET",
        headers: expect.any(Headers),
      }),
    );
    const init = fetcher.mock.calls[0]?.[1];
    expect(new Headers(init?.headers).get("authorization")).toBe(
      "Bearer verified-at-boundary",
    );
    expect(result).toEqual({
      ok: true,
      value: {
        status: 403,
        ok: false,
        data: { message: "forbidden" },
      },
    });
  });

  it("rejects absolute and protocol-relative paths", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const transport = createFetchApiTransport({
      baseUrl: "https://api.example.test",
      fetcher,
    });

    await expect(
      transport.request({ path: "//attacker.example/path" }),
    ).resolves.toEqual({
      ok: false,
      error: { code: "api_transport.invalid_path" },
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("returns a safe network error without exposing fetch exceptions", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(
      new Error("secret-bearing transport detail"),
    );
    const transport = createFetchApiTransport({
      baseUrl: "https://api.example.test",
      fetcher,
    });

    await expect(transport.request({ path: "/health" })).resolves.toEqual({
      ok: false,
      error: { code: "api_transport.network_failure" },
    });
  });
});
