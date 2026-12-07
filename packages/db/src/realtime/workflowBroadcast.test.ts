import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    publish: vi.fn(),
}));

vi.mock("@repo/core/server", () => ({
    supabaseRealtimeTransport: { publish: mocks.publish },
}));

import { workflowBroadcast, workflowRuntimeBroadcast } from "./workflowBroadcast.js";

describe("workflow realtime broadcasts", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.publish.mockResolvedValue({ ok: true, value: undefined });
    });

    it("publishes workflow actions through the core realtime transport", async () => {
        await workflowBroadcast("run-1").dispatch("NODE_CREATED", { nodeId: "node-1" });

        expect(mocks.publish).toHaveBeenCalledWith({
            channel: "workflow_run-1",
            event: "workflow_action",
            payload: { type: "NODE_CREATED", nodeId: "node-1" },
        });
    });

    it("publishes runtime actions through the core realtime transport", async () => {
        await workflowRuntimeBroadcast("run-2").dispatch("NODE_STARTED", { nodeId: "node-2" });

        expect(mocks.publish).toHaveBeenCalledWith({
            channel: "workflow_run-2",
            event: "workflow_runtime_action",
            payload: { type: "NODE_STARTED", nodeId: "node-2" },
        });
    });

    it("surfaces transport failures instead of silently dropping events", async () => {
        mocks.publish.mockResolvedValue({
            ok: false,
            error: { code: "realtime_transport.send_failed" },
        });

        await expect(
            workflowBroadcast("run-3").dispatch("NODE_FAILED", { nodeId: "node-3" }),
        ).rejects.toThrow("Unable to publish workflow realtime event.");
    });
});
