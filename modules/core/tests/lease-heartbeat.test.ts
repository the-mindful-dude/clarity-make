import { afterEach, describe, expect, it, vi } from "vitest";
import { failure, success } from "../src/contracts/result.js";
import { runWithLeaseHeartbeat } from "../src/events/lease-heartbeat.js";

afterEach(() => vi.useRealTimers());

describe("runWithLeaseHeartbeat", () => {
  it("fences the result when a renewal fails during the action", async () => {
    vi.useFakeTimers();
    let finishAction!: () => void;
    const action = new Promise<void>(resolve => { finishAction = resolve; });
    const run = runWithLeaseHeartbeat({
      leaseDurationMs: 900,
      renewLease: async () => failure({ code: "LEASE_LOST", message: "Lease lost", retryable: false }),
      action: () => action
    });

    await vi.advanceTimersByTimeAsync(300);
    finishAction();
    await expect(run).resolves.toEqual({ value: undefined, leaseLost: true });
  });

  it("bounds a stalled renewal so a completed action cannot hang indefinitely", async () => {
    vi.useFakeTimers();
    let finishAction!: () => void;
    const action = new Promise<void>(resolve => { finishAction = resolve; });
    const run = runWithLeaseHeartbeat({
      leaseDurationMs: 900,
      renewLease: () => new Promise(() => undefined),
      action: () => action
    });

    await vi.advanceTimersByTimeAsync(600);
    finishAction();
    await expect(run).resolves.toEqual({ value: undefined, leaseLost: true });
  });

  it("keeps a successful renewal from fencing a still-running action", async () => {
    vi.useFakeTimers();
    let finishAction!: () => void;
    const action = new Promise<string>(resolve => { finishAction = () => resolve("published"); });
    const renewLease = vi.fn(async () => success(undefined));
    const run = runWithLeaseHeartbeat({ leaseDurationMs: 900, renewLease, action: () => action });

    await vi.advanceTimersByTimeAsync(600);
    finishAction();
    await expect(run).resolves.toEqual({ value: "published", leaseLost: false });
    expect(renewLease).toHaveBeenCalledTimes(2);
  });
});
