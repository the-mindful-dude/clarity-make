import { describe, expect, it, vi } from "vitest";
import { failure, success } from "@repo/core/client";
import type { Result } from "@repo/core/client";
import { createWorkerSupervisor } from "../src/maintenance/worker-supervisor.js";

describe("worker supervisor", () => {
  it("serializes successful batches and stops without starting another batch", async () => {
    vi.useFakeTimers();
    try {
      const run = vi.fn(async () => success(undefined));
      const supervisor = createWorkerSupervisor(run, { pollIntervalMs: 100 });
      const lifecycle = supervisor.start();
      expect(run).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(100);
      expect(run).toHaveBeenCalledTimes(2);
      await supervisor.stop();
      await expect(lifecycle).resolves.toMatchObject({ status: "stopped" });
      await vi.advanceTimersByTimeAsync(1_000);
      expect(run).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it("waits for an active batch before resolving stop and prevents overlap", async () => {
    let finish!: (value: Result<void>) => void;
    const run = vi.fn(() => new Promise<Result<void>>(resolve => { finish = resolve; }));
    const supervisor = createWorkerSupervisor(run, { pollIntervalMs: 10 });
    const lifecycle = supervisor.start();
    expect(run).toHaveBeenCalledOnce();
    const stopping = supervisor.stop();
    expect(supervisor.getSnapshot().status).toBe("stopping");
    finish(success(undefined));
    await stopping;
    await expect(lifecycle).resolves.toMatchObject({ status: "stopped" });
    expect(run).toHaveBeenCalledOnce();
  });

  it("applies capped exponential backoff and resets after a successful batch", async () => {
    vi.useFakeTimers();
    try {
      const run = vi.fn()
        .mockResolvedValueOnce(failure({ code: "TEMPORARY", message: "retry", retryable: true }))
        .mockResolvedValueOnce(failure({ code: "TEMPORARY", message: "retry", retryable: true }))
        .mockResolvedValueOnce(success(undefined));
      const supervisor = createWorkerSupervisor(run, { pollIntervalMs: 100, retryInitialDelayMs: 200, retryMaxDelayMs: 300 });
      const lifecycle = supervisor.start();
      await vi.advanceTimersByTimeAsync(0);
      expect(run).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(199);
      expect(run).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(run).toHaveBeenCalledTimes(2);
      expect(supervisor.getSnapshot().consecutiveFailures).toBe(2);
      await vi.advanceTimersByTimeAsync(299);
      expect(run).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(run).toHaveBeenCalledTimes(3);
      expect(supervisor.getSnapshot()).toMatchObject({ consecutiveFailures: 0, lastErrorCode: null, status: "running" });
      await supervisor.stop();
      await lifecycle;
    } finally { vi.useRealTimers(); }
  });

  it("halts on terminal errors and can be restarted explicitly", async () => {
    const run = vi.fn()
      .mockResolvedValueOnce(failure({ code: "CONFIG_INVALID", message: "invalid", retryable: false }))
      .mockResolvedValueOnce(success(undefined));
    const supervisor = createWorkerSupervisor(run, { pollIntervalMs: 10 });
    await expect(supervisor.start()).resolves.toMatchObject({ status: "failed", consecutiveFailures: 1, lastErrorCode: "CONFIG_INVALID" });
    vi.useFakeTimers();
    try {
      const restarted = supervisor.start();
      expect(run).toHaveBeenCalledTimes(2);
      await supervisor.stop();
      await restarted;
    } finally { vi.useRealTimers(); }
  });

  it("sanitizes thrown exceptions into retryable failures", async () => {
    vi.useFakeTimers();
    try {
      const run = vi.fn().mockRejectedValue(new Error("secret adapter details"));
      const supervisor = createWorkerSupervisor(run, { pollIntervalMs: 50 });
      const lifecycle = supervisor.start();
      await vi.advanceTimersByTimeAsync(0);
      expect(supervisor.getSnapshot()).toMatchObject({ consecutiveFailures: 1, lastErrorCode: "WORKER_EXECUTION_FAILED" });
      await supervisor.stop();
      await lifecycle;
    } finally { vi.useRealTimers(); }
  });

  it("rejects unsafe timing configuration", () => {
    expect(() => createWorkerSupervisor(async () => success(undefined), { pollIntervalMs: 0 })).toThrow(RangeError);
    expect(() => createWorkerSupervisor(async () => success(undefined), { pollIntervalMs: 10, retryInitialDelayMs: 20, retryMaxDelayMs: 10 })).toThrow(RangeError);
  });
});
