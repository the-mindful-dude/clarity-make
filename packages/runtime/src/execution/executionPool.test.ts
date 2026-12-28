import { describe, expect, it, vi } from "vitest";
import { ExecutionPool } from "./executionPool";

describe("ExecutionPool", () => {
    it("limits active work and drains queued work", async () => {
        const pool = new ExecutionPool({ maxConcurrentExecutions: 1, maxQueuedExecutions: 1 });
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const first = pool.submit("one", async () => { await gate; return 1; });
        const second = pool.submit("two", async () => 2);

        expect(first.status()).toBe("running");
        expect(second.status()).toBe("pending");
        release();

        await expect(first.result()).resolves.toBe(1);
        await expect(second.result()).resolves.toBe(2);
        expect(second.status()).toBe("success");
    });

    it("rejects submissions when active and queued capacity is exhausted", async () => {
        const pool = new ExecutionPool({ maxConcurrentExecutions: 1, maxQueuedExecutions: 0 });
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const first = pool.submit("one", async () => { await gate; });
        expect(() => pool.submit("two", async () => undefined)).toThrow("Execution pool is full");
        release();
        await first.result();
    });

    it("cancels queued work without running it", async () => {
        const pool = new ExecutionPool({ maxConcurrentExecutions: 1, maxQueuedExecutions: 1 });
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const first = pool.submit("one", async () => { await gate; });
        const task = vi.fn(async () => "never");
        const second = pool.submit("two", task);

        expect(second.cancel()).toBe(true);
        await expect(second.result()).rejects.toThrow("Execution cancelled");
        expect(second.status()).toBe("cancelled");
        expect(task).not.toHaveBeenCalled();
        release();
        await first.result();
        expect(pool.getDeadLetters()).toHaveLength(1);
    });

    it("propagates cancellation to running work and records failures", async () => {
        const pool = new ExecutionPool({ maxConcurrentExecutions: 1 });
        let markStarted!: () => void;
        const started = new Promise<void>(resolve => { markStarted = resolve; });
        const handle = pool.submit("cancel-me", signal => new Promise<never>((_, reject) => {
            markStarted();
            if (signal.aborted) return reject(new Error("aborted"));
            signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        }));
        await started;
        expect(handle.cancel()).toBe(true);
        await expect(handle.result()).rejects.toThrow("aborted");
        expect(handle.status()).toBe("cancelled");
        expect(pool.getDeadLetters()[0]).toMatchObject({
            executionId: "cancel-me",
            status: "cancelled",
            error: "aborted"
        });
    });

    it("aborts work at its deadline and records a timeout dead letter", async () => {
        const pool = new ExecutionPool({ maxConcurrentExecutions: 1 });
        const handle = pool.submit("deadline", signal => new Promise<never>((_, reject) => {
            if (signal.aborted) return reject(signal.reason);
            signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        }), { deadlineMs: 5 });

        await expect(handle.result()).rejects.toThrow("Execution deadline exceeded");
        expect(handle.status()).toBe("timeout");
        expect(pool.getDeadLetters()[0]).toMatchObject({
            executionId: "deadline",
            status: "timeout"
        });
    });

    it("bounds dead-letter retention", async () => {
        const pool = new ExecutionPool({ maxDeadLetters: 1 });
        const a = pool.submit("a", async () => { throw new Error("first"); });
        const b = pool.submit("b", async () => { throw new Error("second"); });
        await expect(a.result()).rejects.toThrow("first");
        await expect(b.result()).rejects.toThrow("second");
        expect(pool.getDeadLetters()).toHaveLength(1);
        expect(pool.getDeadLetters()[0].executionId).toBe("b");
    });
});
