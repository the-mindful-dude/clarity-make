import type { WorkerSupervisor, WorkerSupervisorSnapshot } from "./worker-supervisor.js";

export type WorkerSupervisorGroupStatus = "idle" | "running" | "stopping" | "stopped";
export interface WorkerSupervisorGroupSnapshot {
  readonly status: WorkerSupervisorGroupStatus;
  readonly workers: Readonly<Record<string, WorkerSupervisorSnapshot>>;
}
export interface WorkerSupervisorGroup {
  start(): void;
  stop(): Promise<void>;
  getSnapshot(): WorkerSupervisorGroupSnapshot;
}

/** Coordinates process-local worker lifecycles without taking ownership of process signals. */
export function createWorkerSupervisorGroup(workers: Readonly<Record<string, WorkerSupervisor>>): WorkerSupervisorGroup {
  const entries = Object.entries(workers);
  if (entries.length === 0 || entries.some(([name, worker]) =>
    !/^[a-z][a-zA-Z0-9_-]{0,63}$/.test(name) || !worker ||
    typeof worker.start !== "function" || typeof worker.stop !== "function" || typeof worker.getSnapshot !== "function")) {
    throw new RangeError("A worker supervisor group requires named, valid worker supervisors.");
  }
  let status: WorkerSupervisorGroupStatus = "idle";
  let lifecycles: Promise<WorkerSupervisorSnapshot>[] = [];
  return {
    start() {
      if (status === "running" || status === "stopping") return;
      status = "running";
      lifecycles = entries.map(([, worker]) => worker.start());
      void Promise.all(lifecycles).then(() => {
        if (status !== "stopping") status = "stopped";
      }).catch(() => {
        if (status !== "stopping") status = "stopped";
      });
    },
    async stop() {
      if (status === "idle" || status === "stopped") {
        status = "stopped";
        return;
      }
      status = "stopping";
      const results = await Promise.allSettled(entries.map(([, worker]) => worker.stop()));
      await Promise.allSettled(lifecycles);
      status = "stopped";
      const failed = results.filter((result): result is PromiseRejectedResult => result.status === "rejected");
      if (failed.length > 0) throw new AggregateError(failed.map(result => result.reason), "One or more maintenance workers failed to stop.");
    },
    getSnapshot() {
      return { status, workers: Object.fromEntries(entries.map(([name, worker]) => [name, worker.getSnapshot()])) };
    }
  };
}
