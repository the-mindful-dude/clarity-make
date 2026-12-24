import { describe, expect, it, vi } from "vitest";
import type { WorkerSupervisor, WorkerSupervisorSnapshot } from "../src/maintenance/worker-supervisor.js";
import { createMaintenanceProcessRuntime } from "../src/maintenance/process-runtime.js";

function deferredWorker() {
  let resolveLifecycle!: (snapshot: WorkerSupervisorSnapshot) => void;
  let snapshot: WorkerSupervisorSnapshot = {
    status: "idle", consecutiveFailures: 0, lastRunAt: null, lastSuccessAt: null, lastErrorCode: null
  };
  const lifecycle = new Promise<WorkerSupervisorSnapshot>(resolve => { resolveLifecycle = resolve; });
  const start = vi.fn(() => {
    snapshot = { ...snapshot, status: "running" };
    return lifecycle;
  });
  const stop = vi.fn(async () => {
    snapshot = { ...snapshot, status: "stopped" };
    resolveLifecycle(snapshot);
  });
  const supervisor = { start, stop, getSnapshot: () => snapshot } as WorkerSupervisor;
  return { supervisor, start, stop, resolveLifecycle, setSnapshot: (next: WorkerSupervisorSnapshot) => { snapshot = next; } };
}

describe("maintenance process runtime", () => {
  it("starts each worker once and disposes shared resources after every worker settles", async () => {
    const outbox = deferredWorker();
    const delivery = deferredWorker();
    const order: string[] = [];
    const runtime = createMaintenanceProcessRuntime({
      workers: { outbox: outbox.supervisor, delivery: delivery.supervisor },
      close: async () => { order.push("close"); }
    });

    runtime.start();
    runtime.start();
    expect(outbox.start).toHaveBeenCalledOnce();
    expect(delivery.start).toHaveBeenCalledOnce();

    const stopping = runtime.stop();
    expect(runtime.getSnapshot()).toMatchObject({ status: "stopping", resourcesClosed: false });
    await stopping;
    expect(outbox.stop).toHaveBeenCalledOnce();
    expect(delivery.stop).toHaveBeenCalledOnce();
    expect(order).toEqual(["close"]);
    expect(runtime.getSnapshot()).toMatchObject({ status: "stopped", resourcesClosed: true });
  });

  it("attempts resource disposal even when a worker stop operation fails", async () => {
    const item = deferredWorker();
    item.stop.mockImplementationOnce(async () => {
      item.resolveLifecycle({ status: "stopped", consecutiveFailures: 0, lastRunAt: null, lastSuccessAt: null, lastErrorCode: null });
      throw new Error("worker stop hook failed");
    });
    const close = vi.fn(async () => undefined);
    const runtime = createMaintenanceProcessRuntime({ workers: { worker: item.supervisor }, close });
    runtime.start();

    await expect(runtime.stop()).rejects.toThrow(AggregateError);
    expect(close).toHaveBeenCalledOnce();
    expect(runtime.getSnapshot()).toMatchObject({ status: "failed", resourcesClosed: true });
  });

  it("preserves worker and infrastructure disposal failures together", async () => {
    const item = deferredWorker();
    item.stop.mockImplementationOnce(async () => {
      item.resolveLifecycle({ status: "stopped", consecutiveFailures: 0, lastRunAt: null, lastSuccessAt: null, lastErrorCode: null });
      throw new Error("worker stop hook failed");
    });
    const closeError = new Error("database pool close failed");
    const runtime = createMaintenanceProcessRuntime({
      workers: { worker: item.supervisor },
      close: async () => { throw closeError; }
    });
    runtime.start();

    let caught: unknown;
    try { await runtime.stop(); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(AggregateError);
    expect((caught as AggregateError).errors).toHaveLength(2);
    expect((caught as AggregateError).errors[1]).toBe(closeError);
    expect(runtime.getSnapshot()).toMatchObject({ status: "failed", resourcesClosed: false });
  });

  it("shares concurrent shutdown and never closes resources twice", async () => {
    const item = deferredWorker();
    const close = vi.fn(async () => undefined);
    const runtime = createMaintenanceProcessRuntime({ workers: { worker: item.supervisor }, close });
    runtime.start();

    const first = runtime.stop();
    const second = runtime.stop();
    expect(second).toBe(first);
    await first;
    await runtime.stop();
    expect(close).toHaveBeenCalledOnce();
    expect(() => runtime.start()).toThrow(/cannot be restarted/);
  });

  it("supports disposal before worker startup", async () => {
    const close = vi.fn(async () => undefined);
    const runtime = createMaintenanceProcessRuntime({
      workers: { worker: deferredWorker().supervisor },
      close
    });

    await runtime.stop();
    expect(close).toHaveBeenCalledOnce();
    expect(runtime.getSnapshot()).toMatchObject({ status: "stopped", resourcesClosed: true });
  });

  it("reports a terminal worker lifecycle without leaking infrastructure ownership", async () => {
    const item = deferredWorker();
    const runtime = createMaintenanceProcessRuntime({
      workers: { worker: item.supervisor },
      close: async () => undefined
    });
    runtime.start();
    item.resolveLifecycle({
      status: "failed", consecutiveFailures: 1, lastRunAt: null, lastSuccessAt: null, lastErrorCode: "CONFIG_INVALID"
    });
    await Promise.resolve();
    await expect(runtime.stop()).resolves.toBeUndefined();
    expect(runtime.getSnapshot()).toMatchObject({ status: "failed", resourcesClosed: true });
  });
});


  it("surfaces synchronous startup failure and disposes resources after rollback", async () => {
    const item = deferredWorker();
    const startError = new Error("worker startup failed");
    item.start.mockImplementationOnce(() => { throw startError; });
    const order: string[] = [];
    const runtime = createMaintenanceProcessRuntime({
      workers: { worker: item.supervisor },
      close: async () => { order.push("close"); }
    });

    expect(() => runtime.start()).toThrow(startError);
    await expect(runtime.stop()).rejects.toThrow(AggregateError);
    expect(order).toEqual(["close"]);
    expect(runtime.getSnapshot()).toMatchObject({ status: "failed", resourcesClosed: true });
  });


  it("automatically closes shared resources after a worker fails terminally", async () => {
    const item = deferredWorker();
    const close = vi.fn(async () => undefined);
    const runtime = createMaintenanceProcessRuntime({ workers: { worker: item.supervisor }, close });
    runtime.start();

    item.resolveLifecycle({
      status: "failed", consecutiveFailures: 1, lastRunAt: null, lastSuccessAt: null, lastErrorCode: "CONFIG_INVALID"
    });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(close).toHaveBeenCalledOnce();
    expect(runtime.getSnapshot()).toMatchObject({ status: "failed", resourcesClosed: true });
  });


it("automatically closes shared resources after a worker fails terminally", async () => {
  const item = deferredWorker();
  const close = vi.fn(async () => undefined);
  const runtime = createMaintenanceProcessRuntime({ workers: { worker: item.supervisor }, close });
  runtime.start();

  item.resolveLifecycle({
    status: "failed", consecutiveFailures: 1, lastRunAt: null, lastSuccessAt: null, lastErrorCode: "CONFIG_INVALID"
  });
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();

  expect(close).toHaveBeenCalledOnce();
  expect(runtime.getSnapshot()).toMatchObject({ status: "failed", resourcesClosed: true });
  await expect(runtime.stop()).resolves.toBeUndefined();
});


it("disposes shared resources when a worker lifecycle rejects unexpectedly", async () => {
  const lifecycleError = new Error("worker lifecycle rejected");
  const failedSnapshot: WorkerSupervisorSnapshot = {
    status: "failed", consecutiveFailures: 1, lastRunAt: null, lastSuccessAt: null, lastErrorCode: "WORKER_EXECUTION_FAILED"
  };
  const worker: WorkerSupervisor = {
    start: vi.fn(() => Promise.reject(lifecycleError)),
    stop: vi.fn(async () => undefined),
    getSnapshot: () => failedSnapshot
  };
  const close = vi.fn(async () => undefined);
  const runtime = createMaintenanceProcessRuntime({ workers: { worker }, close });
  runtime.start();

  await expect(runtime.stop()).rejects.toThrow(AggregateError);
  expect(worker.stop).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
  expect(runtime.getSnapshot()).toMatchObject({ status: "failed", resourcesClosed: true });
});
