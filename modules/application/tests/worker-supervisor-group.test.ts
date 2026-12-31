import { describe, expect, it, vi } from "vitest";
import { createWorkerSupervisorGroup } from "../src/maintenance/worker-supervisor-group.js";
import type { WorkerSupervisor, WorkerSupervisorSnapshot } from "../src/maintenance/worker-supervisor.js";

function fakeWorker(status: WorkerSupervisorSnapshot["status"] = "idle") {
  let current: WorkerSupervisorSnapshot = { status, consecutiveFailures: 0, lastRunAt: null, lastSuccessAt: null, lastErrorCode: null };
  let finish: ((next?: WorkerSupervisorSnapshot) => void) | undefined;
  const start = vi.fn(() => new Promise<WorkerSupervisorSnapshot>(resolve => { finish = (next) => { current = next ?? { ...current, status: "stopped" }; resolve(current); }; }));
  const stop = vi.fn(async () => { finish?.(); });
  return { worker: { start, stop, getSnapshot: () => current } as WorkerSupervisor, start, stop, finish: (next?: WorkerSupervisorSnapshot) => finish?.(next) };
}

describe("worker supervisor group", () => {
  it("starts every worker once and gracefully stops all of them", async () => {
    const outbox = fakeWorker();
    const delivery = fakeWorker();
    const group = createWorkerSupervisorGroup({ outbox: outbox.worker, invitationDelivery: delivery.worker });
    group.start();
    group.start();
    expect(outbox.start).toHaveBeenCalledOnce();
    expect(delivery.start).toHaveBeenCalledOnce();
    expect(group.getSnapshot().status).toBe("running");
    await group.stop();
    expect(outbox.stop).toHaveBeenCalledOnce();
    expect(delivery.stop).toHaveBeenCalledOnce();
    expect(group.getSnapshot().status).toBe("stopped");
    expect(group.getSnapshot().workers.outbox?.status).toBe("stopped");
  });

  it("supports a clean restart after a completed shutdown", async () => {
    const worker = fakeWorker();
    const group = createWorkerSupervisorGroup({ retention: worker.worker });
    group.start();
    await group.stop();
    group.start();
    expect(worker.start).toHaveBeenCalledTimes(2);
    await group.stop();
    expect(group.getSnapshot().status).toBe("stopped");
  });

  it("rejects empty or unsafe worker maps", () => {
    expect(() => createWorkerSupervisorGroup({})).toThrow(RangeError);
    expect(() => createWorkerSupervisorGroup({ "../unsafe": fakeWorker().worker })).toThrow(RangeError);
  });
});


describe("worker lifecycle rejection", () => {
  it("preserves a rejected worker lifecycle and still attempts all stops", async () => {
    const failed = fakeWorker();
    const healthy = fakeWorker();
    failed.start.mockRejectedValueOnce(new Error("worker lifecycle rejected"));
    const group = createWorkerSupervisorGroup({ failed: failed.worker, healthy: healthy.worker });
    group.start();
    await expect(group.stop()).rejects.toThrow(AggregateError);
    expect(failed.stop).toHaveBeenCalledOnce();
    expect(healthy.stop).toHaveBeenCalledOnce();
    expect(group.getSnapshot().status).toBe("failed");
  });
});


  it("surfaces synchronous startup failure after scheduling rollback of prior workers", async () => {
    const started = fakeWorker();
    const broken = fakeWorker();
    broken.start.mockImplementationOnce(() => { throw new Error("worker startup failed"); });
    const group = createWorkerSupervisorGroup({ started: started.worker, broken: broken.worker });

    expect(() => group.start()).toThrow("worker startup failed");
    await expect(group.stop()).rejects.toThrow(AggregateError);
    expect(started.stop).toHaveBeenCalledOnce();
    expect(broken.stop).not.toHaveBeenCalled();
    expect(group.getSnapshot().status).toBe("failed");
  });


  it("preserves terminal worker health without treating successful shutdown as a teardown failure", async () => {
    let resolveLifecycle!: (snapshot: WorkerSupervisorSnapshot) => void;
    let current: WorkerSupervisorSnapshot = {
      status: "running", consecutiveFailures: 1, lastRunAt: null, lastSuccessAt: null, lastErrorCode: "WORKER_FAILED"
    };
    const lifecycle = new Promise<WorkerSupervisorSnapshot>(resolve => { resolveLifecycle = resolve; });
    const worker: WorkerSupervisor = {
      start: vi.fn(() => lifecycle),
      stop: vi.fn(async () => { resolveLifecycle(current); }),
      getSnapshot: () => current
    };
    const group = createWorkerSupervisorGroup({ failed: worker });
    group.start();
    current = {
      status: "failed", consecutiveFailures: 1, lastRunAt: null, lastSuccessAt: null, lastErrorCode: "WORKER_FAILED"
    };
    resolveLifecycle(current);
    await Promise.resolve();
    await expect(group.stop()).resolves.toBeUndefined();
    expect(worker.stop).toHaveBeenCalledOnce();
    expect(group.getSnapshot().status).toBe("failed");
  });


it("stops peers and notifies the process owner when a worker fails terminally", async () => {
  const failed = fakeWorker();
  const peer = fakeWorker();
  const onFailure = vi.fn();
  const group = createWorkerSupervisorGroup({ failed: failed.worker, peer: peer.worker }, onFailure);
  group.start();
  failed.finish?.({
    status: "failed", consecutiveFailures: 1, lastRunAt: null, lastSuccessAt: null, lastErrorCode: "CONFIG_INVALID"
  });

  await Promise.resolve();
  await Promise.resolve();

  expect(onFailure).toHaveBeenCalledOnce();
  expect(peer.stop).toHaveBeenCalledOnce();
  await expect(group.stop()).resolves.toBeUndefined();
  expect(group.getSnapshot().status).toBe("failed");
});
