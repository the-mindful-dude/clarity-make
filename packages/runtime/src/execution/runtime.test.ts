import { describe, expect, it } from "vitest";
import { Execution } from "./runtime";

describe("Execution node concurrency", () => {
    it("limits active node slots and releases queued work in FIFO order", async () => {
        const execution = new Execution();
        const releases = await Promise.all(
            Array.from({ length: 10 }, () => execution.acquireNodeSlot())
        );
        let acquired = false;
        const queued = execution.acquireNodeSlot().then(release => {
            acquired = true;
            return release;
        });

        await Promise.resolve();
        expect(acquired).toBe(false);
        releases[0]();
        const queuedRelease = await queued;
        expect(acquired).toBe(true);
        queuedRelease();
        releases.slice(1).forEach(release => release());
    });

    it("bounds the waiter queue and removes cancelled waiters", async () => {
        const execution = new Execution();
        const releases = await Promise.all(
            Array.from({ length: 10 }, () => execution.acquireNodeSlot())
        );
        const controller = new AbortController();
        const cancelled = execution.acquireNodeSlot(controller.signal);
        controller.abort(new Error("cancelled"));
        await expect(cancelled).rejects.toThrow("cancelled");

        const waiters = Array.from({ length: 100 }, () => execution.acquireNodeSlot());
        await expect(execution.acquireNodeSlot()).rejects.toThrow("Node execution queue is full");
        releases.forEach(release => release());
        for (let offset = 0; offset < waiters.length; offset += releases.length) {
            const batch = await Promise.all(waiters.slice(offset, offset + releases.length));
            batch.forEach(release => release());
        }
    });
});


describe("Execution compensation graph validation", () => {
    it("rejects a compensation reference that does not resolve to a graph node", () => {
        const execution = new Execution();
        expect(() => execution.initialize([
            {
                id: "side-effect",
                type: "Integration.Service",
                config: {
                    executionConfig: {
                        compensationNodeId: "missing-undo"
                    }
                }
            } as any
        ], [])).toThrow("Invalid compensationNodeId 'missing-undo' on node 'side-effect'");
    });
});
