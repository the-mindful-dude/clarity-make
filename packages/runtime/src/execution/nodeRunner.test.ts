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
        fakes.executors["Trigger.Manual"] = async () => { throw new Error("Execution timeout"); };
        const result = await new NodeRunner().run(
            node({executionConfig: {timeout: {enabled: false}}}),
            {}
        );
        expect(result.signal).toBe("retry_exhausted");
        expect(result.result.error?.code).toBe("RETRY_EXHAUSTED");
    });

    it("propagates workflow cancellation into the active executor and waits for settlement", async () => {
        const parent = new AbortController();
        let observedSignal: AbortSignal | undefined;
        let markStarted!: () => void;
        const started = new Promise<void>(resolve => { markStarted = resolve; });
        fakes.executors["Trigger.Manual"] = async ({signal}: any) => new Promise((_, reject) => {
            observedSignal = signal;
            markStarted();
            signal.addEventListener("abort", () => reject(signal.reason), {once: true});
        });

        const execution = new NodeRunner().run(
            node({executionConfig: {timeout: {enabled: false}}}),
            {},
            parent.signal
        );
        await started;
        parent.abort(new Error("workflow cancelled"));

        await expect(execution).rejects.toThrow("workflow cancelled");
        expect(observedSignal?.aborted).toBe(true);
    });

    it("does not start another retry after cancellation during retry backoff", async () => {
        const parent = new AbortController();
        let markStarted!: () => void;
        const started = new Promise<void>(resolve => { markStarted = resolve; });
        const executor = vi.fn(async () => {
            markStarted();
            throw new Error("transient failure");
        });
        fakes.executors["Trigger.Manual"] = executor;

        const execution = new NodeRunner().run(
            node({executionConfig: {
                timeout: {enabled: false},
                retry: {enabled: true, maxAttempts: 3, delayMs: 1_000, strategy: "fixed"}
            }}),
            {},
            parent.signal
        );
        await started;
        await Promise.resolve();
        parent.abort(new Error("cancelled during backoff"));

        await expect(execution).rejects.toThrow("cancelled during backoff");
        expect(executor).toHaveBeenCalledTimes(1);
    });
});
