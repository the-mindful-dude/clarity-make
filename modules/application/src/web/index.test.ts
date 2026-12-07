import { describe, expect, it, vi } from "vitest";
import { err, ok, type ApiRequest, type ApiTransport, type ApiResponse, type ApiTransportError, type Result } from "@repo/core";
import { createWebApplication } from "./index.js";

function createTransport(
  handler: (request: ApiRequest) => Promise<Result<ApiResponse<unknown>, ApiTransportError>>,
): ApiTransport {
  return {
    async request<T>(request: ApiRequest) {
      const response = await handler(request);
      return response.ok
        ? ok({ ...response.value, data: response.value.data as T | null })
        : response;
    },
  };
}

describe("web application facade", () => {
  it("routes workflow operations through the injected transport", async () => {
    const request = vi.fn(async (input: ApiRequest) =>
      ok({ status: 200, ok: true, data: [{ id: "workflow-1" }] }),
    );
    const application = createWebApplication({ transport: createTransport(request) });

    const result = await application.workflows.list<{ id: string }[]>("access-token");

    expect(result).toEqual(ok([{ id: "workflow-1" }]));
    expect(request).toHaveBeenCalledWith({
      path: "/workflows",
      method: "GET",
      accessToken: "access-token",
    });
  });

  it("encodes resource identifiers and serializes mutation payloads", async () => {
    const request = vi.fn(async (input: ApiRequest) =>
      ok({ status: 200, ok: true, data: { id: "workflow/one" } }),
    );
    const application = createWebApplication({ transport: createTransport(request) });

    const result = await application.workflows.update(
      "workflow/one",
      { name: "Updated" },
      "access-token",
    );

    expect(result).toEqual(ok({ id: "workflow/one" }));
    expect(request).toHaveBeenCalledWith({
      path: "/workflows/workflow%2Fone",
      method: "PATCH",
      accessToken: "access-token",
      body: JSON.stringify({ name: "Updated" }),
    });
  });

  it("maps unsuccessful HTTP responses to a stable application error", async () => {
    const application = createWebApplication({
      transport: createTransport(async () =>
        ok({ status: 403, ok: false, data: { message: "forbidden" } }),
      ),
    });

    const result = await application.workspaces.list("access-token");

    expect(result).toEqual(
      err({ code: "application.web.http_failure", status: 403 }),
    );
  });

  it("preserves transport failures", async () => {
    const application = createWebApplication({
      transport: createTransport(async () => err({ code: "api_transport.network_failure" })),
    });

    const result = await application.workflows.list("access-token");

    expect(result).toEqual(err({ code: "api_transport.network_failure" }));
  });

  it("exposes project domain behavior through the composed application", () => {
    const application = createWebApplication({
      transport: createTransport(async () =>
        ok({ status: 200, ok: true, data: null }),
      ),
    });

    expect(
      application.projects.create({
        id: "project-1",
        name: "Portal",
        createdAt: "2026-12-07T08:00:00.000Z",
      }),
    ).toMatchObject({ ok: true, value: { id: "project-1", revision: 1 } });
  });
});
