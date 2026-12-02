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
        const operation = vi.fn((signal?: AbortSignal) => new Promise<string>((resolve, reject) => {
            signal?.addEventListener("abort", () => {
                settled = true;
                reject(signal.reason);
            }, {once: true});
        }));

        const result = runWithTimeout(operation, 10);
        const rejection = expect(result).rejects.toThrow("Execution timeout");
        await vi.advanceTimersByTimeAsync(10);
        await rejection;
        expect(operation).toHaveBeenCalledTimes(1);
        expect(settled).toBe(true);
    });

    it("keeps timeout authoritative when the executor resolves on abort", async () => {
        vi.useFakeTimers();
        const operation = vi.fn((signal?: AbortSignal) => new Promise<string>(resolve => {
            signal?.addEventListener("abort", () => resolve("late success"), {once: true});
        }));
        const result = runWithTimeout(operation, 10);
        const rejection = expect(result).rejects.toThrow("Execution timeout");
        await vi.advanceTimersByTimeAsync(10);
        await rejection;
        expect(operation).toHaveBeenCalledTimes(1);
    });

    it("does not reject on timeout until a non-cooperative executor settles", async () => {
        vi.useFakeTimers();
        let finish!: () => void;
        const operation = vi.fn(() => new Promise<string>(resolve => { finish = () => resolve("late"); }));
        let completed = false;
        const result = runWithTimeout(operation, 10).catch(error => {
            completed = true;
            throw error;
        });

        await vi.advanceTimersByTimeAsync(10);
        await Promise.resolve();
        expect(completed).toBe(false);
        finish();
        await expect(result).rejects.toThrow("Execution timeout");
        expect(completed).toBe(true);
    });

    it("propagates parent cancellation and waits for the executor to settle", async () => {
        const parent = new AbortController();
        let observedReason: unknown;
        const operation = vi.fn((signal?: AbortSignal) => new Promise<string>((_, reject) => {
            signal?.addEventListener("abort", () => {
                observedReason = signal.reason;
                reject(signal.reason);
            }, {once: true});
        }));

        const result = runWithTimeout(operation, undefined, parent.signal);
        await Promise.resolve();
        parent.abort(new Error("workflow cancelled"));
        await expect(result).rejects.toThrow("workflow cancelled");
        expect(observedReason).toEqual(new Error("workflow cancelled"));
    });

    it("does not start an attempt when the parent aborts before executor dispatch", async () => {
        const parent = new AbortController();
        const operation = vi.fn(async () => "must not run");
        const result = runWithTimeout(operation, undefined, parent.signal);
        parent.abort(new Error("cancelled before dispatch"));

        await expect(result).rejects.toThrow("cancelled before dispatch");
        expect(operation).not.toHaveBeenCalled();
    });

    it("rejects immediately when the parent signal is already aborted", async () => {
        const parent = new AbortController();
        parent.abort(new Error("already cancelled"));
        const operation = vi.fn();
        await expect(runWithTimeout(operation, 100, parent.signal)).rejects.toThrow("already cancelled");
        expect(operation).not.toHaveBeenCalled();
    });

    it("makes retry delays cancellation-aware", async () => {
        vi.useFakeTimers();
        const parent = new AbortController();
        const wait = delay(1_000, parent.signal);
        parent.abort(new Error("cancel delay"));
        await expect(wait).rejects.toThrow("cancel delay");
        expect(vi.getTimerCount()).toBe(0);
    });
});
