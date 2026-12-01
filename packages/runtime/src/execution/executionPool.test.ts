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
        const pool = new ExecutionPool({ maxConcurrentExecutions: 1, maxQueuedExecu¶»§q«^