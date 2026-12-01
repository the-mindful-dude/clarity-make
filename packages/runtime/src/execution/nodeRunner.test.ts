import {beforeEach, describe, expect, it, vi} from "vitest";

const fakes = vi.hoisted(() => ({
    executors: {} as Record<string, (ctx: any) => Promise<any>>
}));

vi.mock("@neuron/nodes/server", () => ({nodeExecutors: fakes.executors}));

import {NodeRunner} from "./nodeRunner";

function node(config: Record<string, any>) {
    return {
        id: "node-1",
        type: "Trigger.Manual",
        config
    } as any;
}

describe("NodeRunner cancellation and timeout", () => {
    beforeEach(() => {
        for (const key of Object.keys(fakes.executors)) delete fakes.executors[key];
    });

    it("passes an attempt-scoped signal and aborts it when the timeout expires", async () => {
        let observedSignal: AbortSignal | undefined;
        fakes.executors["Trigger.Manual"] = async ({signal}: any) => new Promise((_, reject) => {
            observedSignal = signal;
            signal.addEventListener("abort", () => reject(signal.reason), {once: true});
        });

        const result = await new NodeRunner().run(
            node({executionConfig: {timeout: {enabled: true, durationMs: 5}}}),
            {}
        );

        expect(result.signal).toBe("timeout");
        expect(observedSignal?.aborted).toBe(true);
        expect(observedSignal?.reason).toMatchObject({name: "ExecutionTimeoutError", message: "Execution timeout"});
    });

    it("does not classify an executor-thrown timeout message as a deadline expiry", async () => {
        fakes.executors["Trigger.¶»§q«^