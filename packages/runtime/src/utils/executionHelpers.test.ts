import { afterEach, describe, expect, it, vi } from "vitest";
import { delay, runWithTimeout } from "./executionHelpers";

describe("runWithTimeout", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("invokes the operation exactly once and passes an abort signal", async () => {
        const operation = vi.fn(async (signal?: AbortSignal) => {
            expect(signal).toBeInstanceOf(AbortSignal);
            return "completed";
        });

        await expect(runWithTimeout(operation, 100)).resolves.toBe("completed");
        expect(operation).toHaveBeenCalledTimes(1);
    });

    it("provides an abort signal even when no timeout or parent signal is configured", async () => {
        let receivedSignal: AbortSignal | undefined;
        await expect(runWithTimeout(async signal => {
            receivedSignal = signal;
            return "completed";
        })).resolves.toBe("completed");
        expect(receivedSignal).toBeInstanceOf(AbortSignal);
        expect(receivedSignal?.aborted).toBe(false);
    });

    it("clears the timeout when the operation completes first", async () => {
        vi.useFakeTimers();
        await expect(runWithTimeout(async () => "completed", 1_000)).resolves.toBe("completed");
        expect(vi.getTimerCount()).toBe(0);
    });

    it("aborts on timeout and waits for cooperative executor settlement", async () => {
        vi.useFakeTimers();
        let settled = false;
        const operation = vi.fn((signal?: AbortS¶»§q«^