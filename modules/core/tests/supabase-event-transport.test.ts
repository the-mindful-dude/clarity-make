import { describe, expect, it, vi } from "vitest";
import {
  createSupabaseEventTransport,
  type SupabaseBroadcastChannel,
  type SupabaseRealtimeClient
} from "../src/server.js";

const event = {
  id: "event-123",
  type: "project.updated.v1",
  version: 1,
  occurredAt: "2026-12-11T12:00:00.000Z",
  correlationId: "request-123",
  payload: { projectId: "project-1" }
} as const;

function createClient() {
  let broadcastHandler: ((message: { payload: unknown }) => void) | undefined;
  const channel: SupabaseBroadcastChannel = {
    on: vi.fn((_type, _filter, handler) => {
      broadcastHandler = handler;
      return channel;
    }),
    send: vi.fn(async () => "ok"),
    subscribe: vi.fn((callback) => {
      callback("SUBSCRIBED");
      return channel;
    })
  };
  const client: SupabaseRealtimeClient = {
    channel: vi.fn(() => channel),
    removeChannel: vi.fn(async () => "ok")
  };

  return {
    client,
    channel,
    emit(payload: unknown) {
      broadcastHandler?.({ payload });
    }
  };
}

describe("core Supabase event transport adapter", () => {
  it("publishes the complete versioned event as a broadcast payload", async () => {
    const { client, channel } = createClient();
    const transport = createSupabaseEventTransport(client);

    await expect(transport.publish("projects:project-1", event)).resolves.toEqual({
      ok: true,
      value: undefined
    });
    expect(channel.send).toHaveBeenCalledWith({
      type: "broadcast",
      event: "project.updated.v1",
      payload: event
    });
    expect(client.removeChannel).toHaveBeenCalledWith(channel);
  });

  it("normalizes send timeouts as retryable delivery failures", async () => {
    const { client, channel } = createClient();
    vi.mocked(channel.send).mockResolvedValueOnce("timed out");
    const transport = createSupabaseEventTransport(client);

    await expect(transport.publish("projects:project-1", event)).resolves.toEqual({
      ok: false,
      error: {
        code: "EVENT_TRANSPORT_FAILED",
        message: "The event could not be delivered.",
        retryable: true
      }
    });
  });

  it("normalizes synchronous channel creation failures during publish", async () => {
    const client: SupabaseRealtimeClient = {
      channel: vi.fn(() => {
        throw new Error("client is unavailable");
      }),
      removeChannel: vi.fn(async () => "ok")
    };
    const transport = createSupabaseEventTransport(client);

    await expect(transport.publish("projects:project-1", event)).resolves.toMatchObject({
      ok: false,
      error: { code: "EVENT_TRANSPORT_UNAVAILABLE", retryable: true }
    });
  });

  it("does not let synchronous cleanup errors replace a successful publish", async () => {
    const { client } = createClient();
    client.removeChannel = vi.fn(() => {
      throw new Error("cleanup failed");
    });
    const transport = createSupabaseEventTransport(client);

    await expect(transport.publish("projects:project-1", event)).resolves.toEqual({
      ok: true,
      value: undefined
    });
  });

  it("delivers valid typed events and ignores malformed payloads", async () => {
    const { client, emit } = createClient();
    const handler = vi.fn();
    const transport = createSupabaseEventTransport(client);

    const result = await transport.subscribe(
      "projects:project-1",
      "project.updated.v1",
      handler
    );
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected a successful subscription");

    emit({ ...event, type: "project.deleted.v1" });
    emit({ ...event, version: "one" });
    expect(handler).not.toHaveBeenCalled();

    emit(event);
    expect(handler).toHaveBeenCalledWith(event);

    result.value();
    result.value();
    expect(client.removeChannel).toHaveBeenCalledTimes(1);
  });

  it("normalizes subscription channel creation failures", async () => {
    const client: SupabaseRealtimeClient = {
      channel: vi.fn(() => {
        throw new Error("client is unavailable");
      }),
      removeChannel: vi.fn(async () => "ok")
    };
    const transport = createSupabaseEventTransport(client);

    await expect(transport.subscribe(
      "projects:project-1",
      "project.updated.v1",
      vi.fn()
    )).resolves.toMatchObject({
      ok: false,
      error: { code: "EVENT_SUBSCRIPTION_FAILED", retryable: false }
    });
  });

  it("normalizes synchronous subscription setup failures and removes the channel", async () => {
    const { client, channel } = createClient();
    vi.mocked(channel.on).mockImplementationOnce(() => {
      throw new Error("registration failed");
    });
    const transport = createSupabaseEventTransport(client);

    await expect(transport.subscribe(
      "projects:project-1",
      "project.updated.v1",
      vi.fn()
    )).resolves.toMatchObject({
      ok: false,
      error: { code: "EVENT_SUBSCRIPTION_FAILED", retryable: false }
    });
    expect(client.removeChannel).toHaveBeenCalledWith(channel);
  });

  it("normalizes subscription status failures and removes the failed channel", async () => {
    const { client, channel } = createClient();
    vi.mocked(channel.subscribe).mockImplementationOnce((callback) => {
      callback("CHANNEL_ERROR");
      return channel;
    });
    const transport = createSupabaseEventTransport(client);

    await expect(transport.subscribe(
      "projects:project-1",
      "project.updated.v1",
      vi.fn()
    )).resolves.toEqual({
      ok: false,
      error: {
        code: "EVENT_SUBSCRIPTION_FAILED",
        message: "The event subscription could not be established.",
        retryable: false
      }
    });
    expect(client.removeChannel).toHaveBeenCalledWith(channel);
  });

  it("normalizes synchronous subscribe errors and removes the channel", async () => {
    const { client, channel } = createClient();
    vi.mocked(channel.subscribe).mockImplementationOnce(() => {
      throw new Error("subscribe failed");
    });
    const transport = createSupabaseEventTransport(client);

    await expect(transport.subscribe(
      "projects:project-1",
      "project.updated.v1",
      vi.fn()
    )).resolves.toMatchObject({
      ok: false,
      error: { code: "EVENT_SUBSCRIPTION_FAILED", retryable: false }
    });
    expect(client.removeChannel).toHaveBeenCalledWith(channel);
  });

  it("reports asynchronous handler failures without breaking transport callbacks", async () => {
    const { client, emit } = createClient();
    const handlerError = vi.fn();
    const transport = createSupabaseEventTransport(client, { onHandlerError: handlerError });
    const handler = vi.fn(async () => {
      throw new Error("handler failure");
    });

    await transport.subscribe("projects:project-1", "project.updated.v1", handler);
    emit(event);
    await Promise.resolve();
    expect(handlerError).toHaveBeenCalledWith(expect.any(Error));
  });
});
