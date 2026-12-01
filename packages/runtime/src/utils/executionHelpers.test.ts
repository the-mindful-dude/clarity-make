import { afterEach, describe, expect, it, vi } from "vitest";
import { runWithTimeout } from "./executionHelpers";

describe("runWithTimeout", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("invokes the operation exactly once", async () => {
        const operation = vi.fn().mockResolvedValue("completed");

        await expect(runWithTimeout(operation, 100)).resolves.toBe("completed");
        expect(operation).toHaveBeenCalledTimes(1);
    });

    it("clears the timeout when the operation completes first", async () => {
        vi.useFakeTimers();

        await expect(
            runWithTimeout(async () => "completed", 1_000)
        ).resolves.toBe("completed");

        expect(vi.getTimerCount()).toBe(0);
    });

    it("rejects when the deadline expires", async () => {
        vi.useFakeTimers();

        const operation = vi.fn(
            () => new Promise<string>(resolve => setTimeout(() => resolve("late"), 100))
        );
        const result = runWithTimeout(operation, 10);

        await vi.advanceTimersByTimeAsync(10);
        await expect(result).rejects.toThrow("Execution timeout");
        expect(operation).toHaveBeenCalledTimes(1);
    });
});
