import { describe, expect, it, vi } from "vitest";
import { createSupabaseRealtimeTransport } from "./supabase-realtime-transport.js";

describe("Supabase realtime transport", () => {
  it("maps a broadcast to the injected channel client", async () => {
    const send = vi.fn().mockResolvedValue("ok");
    const channel = vi.fn(() => ({ send }));
    const transport = createSupabaseRealtimeTransport({ channel });

    await expect(
      transport.publish({
        channel: "project_123",
        event: "project.changed",
        payload: { revision: 2 },
      }),
    ).resolves.toEqual({ ok: true, value: undefined });

    expect(channel).toHaveBeenCalledWith("project_123");
    expect(send).toHaveBeenCalledWith({
      type: "broadcast",
      event: "project.changed",
      payload: { revision: 2 },
    });
  });

  it("maps provider errors and thrown failures to a stable error", async () => {
    const failed = createSupabaseRealtimeTransport({
      channel: () => ({ send: vi.fn().mockResolvedValue("timed out") }),
    });
    const thrown = createSupabaseRealtimeTransport({
      channel: () => ({
        send: vi.fn().mockRejectedValue(new Error("provider details")),
      }),
    });

    await expect(
      failed.publish({ channel: "c", event: "e", payload: {} }),
    ).resolves.toEqual({
      ok: false,
      error: { code: "realtime_transport.send_failed" },
    });
    await expect(
      thrown.publish({ channel: "c", event: "e", payload: {} }),
    ).resolves.toEqual({
      ok: false,
      error: { code: "realtime_transport.send_failed" },
    });
  });
});
