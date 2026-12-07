import { describe, expect, it, vi } from "vitest";
import { createSupabaseRealtimeSubscriber } from "./supabase-realtime-subscriber.js";
import type { SupabaseRealtimeSubscriptionClient } from "./supabase-realtime-subscriber.js";

function createClient() {
  const on = vi.fn();
  const subscribe = vi.fn();
  const channel = { on, subscribe };
  on.mockReturnValue(channel);
  subscribe.mockReturnValue(channel);
  const removeChannel = vi.fn();
  const client = {
    channel: vi.fn(() => channel),
    removeChannel,
  } as unknown as SupabaseRealtimeSubscriptionClient;
  return { client, channel, on, subscribe, removeChannel };
}

describe("Supabase realtime subscriber", () => {
  it("subscribes to a broadcast event and removes the channel on cleanup", () => {
    const { client, channel, on, subscribe, removeChannel } = createClient();
    const subscriber = createSupabaseRealtimeSubscriber(client);
    const handler = vi.fn();
    const cleanup = subscriber.subscribeBroadcast("workflow_wf-1", "workflow_action", handler);

    expect(client.channel).toHaveBeenCalledWith("workflow_wf-1");
    expect(on).toHaveBeenCalledWith("broadcast", { event: "workflow_action" }, expect.any(Function));
    expect(subscribe).toHaveBeenCalledOnce();
    const callback = on.mock.calls[0]?.[2] as ((message: { payload: unknown }) => void) | undefined;
    callback?.({ payload: { type: "NODE_EXECUTION_START", nodeId: "node-1" } });
    callback?.({ payload: "invalid" });
    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith({ type: "NODE_EXECUTION_START", nodeId: "node-1" });

    cleanup();
    expect(removeChannel).toHaveBeenCalledWith(channel);
  });

  it("subscribes to filtered table changes without leaking provider details", () => {
    const { client, channel, on, removeChannel } = createClient();
    const subscriber = createSupabaseRealtimeSubscriber(client);
    const handler = vi.fn();
    const cleanup = subscriber.subscribeTableChanges({
      channel: "tasks-channel",
      schema: "public",
      table: "tasks",
      event: "*",
      filter: "user_id=eq.user-1",
    }, handler);

    expect(client.channel).toHaveBeenCalledWith("tasks-channel");
    expect(on).toHaveBeenCalledWith(
      "postgres_changes",
      { event: "*", schema: "public", table: "tasks", filter: "user_id=eq.user-1" },
      handler,
    );

    const callback = on.mock.calls[0]?.[2] as ((change: unknown) => void) | undefined;
    const change = { eventType: "UPDATE", new: { id: "task-1" } };
    callback?.(change);
    expect(handler).toHaveBeenCalledWith(change);

    cleanup();
    expect(removeChannel).toHaveBeenCalledWith(channel);
  });
});
