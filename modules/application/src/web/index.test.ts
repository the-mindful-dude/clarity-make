import { describe, expect, it, vi } from "vitest";
import { err, ok, type ApiRequest, type ApiTransport, type ApiResponse, type ApiTransportError, type Result } from "@repo/core";
import { createWebApplication as createConfiguredWebApplication, type WebApplicationOptions } from "./index.js";
import type { AuthSessionProvider, RealtimeSubscriber } from "@repo/core";
import type { CapabilityCatalogReader } from "./capability-catalog.js";

type TestWebApplicationOptions = Omit<WebApplicationOptions, "authSessionProvider" | "realtimeSubscriber"> &
  Partial<Pick<WebApplicationOptions, "authSessionProvider" | "realtimeSubscriber">>;

const defaultAuthSessionProvider: AuthSessionProvider = {
  getSession: async () => ok(null),
  signInWithOAuth: async () => ok(undefined),
  signOut: async () => ok(undefined),
  subscribe: () => () => undefined,
};

const defaultRealtimeSubscriber: RealtimeSubscriber = {
  subscribeBroadcast: () => () => undefined,
  subscribeTableChanges: () => () => undefined,
};

function createWebApplication(options: TestWebApplicationOptions) {
  return createConfiguredWebApplication({
    ...options,
    authSessionProvider: options.authSessionProvider ?? defaultAuthSessionProvider,
    realtimeSubscriber: options.realtimeSubscriber ?? defaultRealtimeSubscriber,
  });
}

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

  it("provides query descriptors and an injectable application event bus", async () => {
    const application = createWebApplication({
      transport: createTransport(async () =>
        ok({ status: 200, ok: true, data: [] }),
      ),
    });
    const handler = vi.fn();
    const unsubscribe = application.events.subscribe("projects.changed", handler);
    const event = {
      id: "event-1",
      type: "projects.changed",
      schemaVersion: 1,
      occurredAt: "2026-12-07T08:00:00.000Z",
      aggregateId: "project-1",
      correlationId: "request-1",
      payload: { projectId: "project-1" },
    };

    expect(application.queryKeys.workflows.all()).toEqual(["workflows"]);
    expect(application.queries.workflows.list("access-token").queryKey).toEqual(["workflows"]);
    expect(await application.events.publish(event)).toEqual(ok(undefined));
    expect(handler).toHaveBeenCalledWith(event);

    unsubscribe();
    await application.events.publish(event);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("exposes injected realtime subscriptions through the web facade", () => {
    const unsubscribeBroadcast = vi.fn();
    const unsubscribeTableChanges = vi.fn();
    const realtimeSubscriber = {
      subscribeBroadcast: vi.fn(() => unsubscribeBroadcast),
      subscribeTableChanges: vi.fn(() => unsubscribeTableChanges),
    };
    const application = createWebApplication({
      transport: createTransport(async () =>
        ok({ status: 200, ok: true, data: null }),
      ),
      realtimeSubscriber,
    });
    const broadcastHandler = vi.fn();
    const tableHandler = vi.fn();

    const stopBroadcast = application.realtime.subscribeBroadcast(
      "workflow_wf-1",
      "workflow_action",
      broadcastHandler,
    );
    const stopTableChanges = application.realtime.subscribeTableChanges({
      channel: "tasks-channel",
      schema: "public",
      table: "tasks",
      event: "*",
      filter: "user_id=eq.user-1",
    }, tableHandler);

    expect(realtimeSubscriber.subscribeBroadcast).toHaveBeenCalledWith(
      "workflow_wf-1",
      "workflow_action",
      broadcastHandler,
    );
    expect(realtimeSubscriber.subscribeTableChanges).toHaveBeenCalledWith(
      {
        channel: "tasks-channel",
        schema: "public",
        table: "tasks",
        event: "*",
        filter: "user_id=eq.user-1",
      },
      tableHandler,
    );

    stopBroadcast();
    stopTableChanges();
    expect(unsubscribeBroadcast).toHaveBeenCalledOnce();
    expect(unsubscribeTableChanges).toHaveBeenCalledOnce();
  });

  it("maps secret operations to the established API routes", async () => {
    const request = vi.fn(async () =>
      ok({ status: 201, ok: true, data: { id: "secret-1" } }),
    );
    const application = createWebApplication({ transport: createTransport(request) });

    const result = await application.secrets.create("service-token", "secret-value", "access-token");

    expect(result).toEqual(ok({ id: "secret-1" }));
    expect(request).toHaveBeenCalledWith({
      path: "/secrets",
      method: "POST",
      accessToken: "access-token",
      body: JSON.stringify({ name: "service-token", value: "secret-value" }),
    });
  });

  it("encodes template identifiers in template operations", async () => {
    const request = vi.fn(async () =>
      ok({ status: 204, ok: true, data: null }),
    );
    const application = createWebApplication({ transport: createTransport(request) });

    const result = await application.workflowTemplates.delete("template/one", "access-token");

    expect(result).toEqual(ok(null));
    expect(request).toHaveBeenCalledWith({
      path: "/workflows/templates/template%2Fone",
      method: "DELETE",
      accessToken: "access-token",
    });
  });

  it("composes authentication use cases through the core session-provider port", async () => {
    const authSessionProvider = {
      getSession: vi.fn(async () =>
        ok({
          accessToken: "session-token",
          expiresAt: null,
          user: {
            id: "user-1",
            email: null,
            userMetadata: {},
          },
        }),
      ),
      signInWithOAuth: vi.fn(async () => ok(undefined)),
      signOut: vi.fn(async () => ok(undefined)),
      subscribe: vi.fn(() => () => undefined),
    };
    const application = createWebApplication({
      transport: createTransport(async () =>
        ok({ status: 200, ok: true, data: null }),
      ),
      authSessionProvider,
    });

    await expect(application.auth.getAccessToken()).resolves.toEqual(ok("session-token"));
    expect(authSessionProvider.getSession).toHaveBeenCalledOnce();

    const stop = application.authSession.start();
    for (let index = 0; index < 6; index += 1) await Promise.resolve();
    expect(application.authSession.getSnapshot()).toMatchObject({
      session: {
        accessToken: "session-token",
        user: { id: "user-1" },
      },
      loading: false,
      error: null,
    });
    stop();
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
  it("exposes Assembly draft creation and revision through the composed web application", () => {
    const application = createWebApplication({
      transport: createTransport(async () => ok({ status: 200, ok: true, data: null })),
    });
    const created = application.assemblies.create({
      id: "assembly-1",
      projectId: "project-1",
      name: "Onboarding",
      source: { formatVersion: 1, content: { nodes: [] } },
      createdAt: "2026-12-07T08:00:00.000Z",
    });
    expect(created).toMatchObject({ ok: true, value: { id: "assembly-1", revision: 1 } });
    if (!created.ok) return;

    const revised = application.assemblies.revise({
      draft: created.value,
      expectedRevision: 1,
      changes: { name: "Onboarding v2" },
      updatedAt: "2026-12-07T08:01:00.000Z",
    });
    expect(revised).toMatchObject({ ok: true, value: { name: "Onboarding v2", revision: 2 } });
  });


  it("exposes injected capability catalogue queries without selecting a persistence provider", async () => {
    const reader: CapabilityCatalogReader = {
      search: vi.fn(async () => ok([])),
      get: vi.fn(async () => ok(null)),
    };
    const application = createWebApplication({
      transport: createTransport(async () => ok({ status: 200, ok: true, data: null })),
      capabilityCatalogReader: reader,
    });

    const descriptor = application.capabilityCatalog.queries?.search({ query: "email" });
    expect(descriptor?.queryKey).toEqual(["capability-catalog", "search", { query: "email" }]);
    await expect(descriptor?.queryFn()).resolves.toEqual(ok([]));
    expect(reader.search).toHaveBeenCalledWith({ query: "email" });
    expect(application.capabilityCatalog.reader).toBe(reader);
  });

  it("keeps catalogue integration unavailable until the host injects a reader", () => {
    const application = createWebApplication({
      transport: createTransport(async () => ok({ status: 200, ok: true, data: null })),
    });

    expect(application.capabilityCatalog.reader).toBeNull();
    expect(application.capabilityCatalog.queries).toBeNull();
  });

});