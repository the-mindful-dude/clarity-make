import type { WorkerSupervisor, WorkerSupervisorSnapshot } from "./worker-supervisor.js";

export type WorkerSupervisorGroupStatus = "idle" | "running" | "stopping" | "stopped" | "failed";
export interface WorkerSupervisorGroupSnapshot {
  readonly status: WorkerSupervisorGroupStatus;
  readonly workers: Readonly<Record<string, WorkerSupervisorSnapshot>>;
}
export interface WorkerSupervisorGroup {
  start(): void;
  stop(): Promise<void>;
  getSnapshot(): WorkerSupervisorGroupSnapshot;
}

/**
 * Coordinates process-local workers. A partial startup is rolled back, all
 * workers are stopped even when one fails, and failures remain observable.
 */
export function createWorkerSupervisorGroup(
  workers: Readonly<Record<string, WorkerSupervisor>>,
  onFailure?: (error: unknown) => void
): WorkerSupervisorGroup {
  const entries = Object.entries(workers);
  if (entries.length === 0 || entries.some(([name, worker]) =>
    !/^[a-z][a-zA-Z0-9_-]{0,63}$/.test(name) || !worker ||
    typeof worker.start !== "function" || typeof worker.stop !== "function" || typeof worker.getSnapshot !== "function")) {
    throw new RangeError("A worker supervisor group requires named, valid worker supervisors.");
  }

  let status: WorkerSupervisorGroupStatus = "idle";
  let started: WorkerSupervisor[] = [];
  let lifecycles: Promise<WorkerSupervisorSnapshot>[] = [];
  let stopPromise: Promise<void> | null = null;
  let failures: unknown[] = [];
  let terminalWorkerFailure = false;

  const failGroup = (error: unknown, lifecycleRejected = false): void => {
    if (lifecycleRejected) failures.push(error);
    terminalWorkerFailure = true;
    if (status !== "running") return;
    status = "failed";
    // A terminal worker failure invalidates the process as a whole. Stop peers
    // immediately and notify the process owner so shared resources are disposed.
    const shutdown = stop();
    onFailure?.(error);
    void shutdown.catch(() => undefined);
  };

  const stopStarted = async (): Promise<void> => {
    const stopped = await Promise.allSettled(started.map(worker => Promise.resolve().then(() => worker.stop())));
    failures.push(...stopped.filter((result): result is PromiseRejectedResult => result.status === "rejected").map(result => result.reason));
    const completed = await Promise.allSettled(lifecycles);
    failures.push(...completed.filter((result): result is PromiseRejectedResult => result.status === "rejected").map(result => result.reason));
    terminalWorkerFailure ||= completed.some(
      result => result.status === "fulfilled" && result.value.status === "failed"
    );
    // A worker's terminal lifecycle outcome is operational health, not a
    // shutdown-hook failure. Preserve it in the group snapshot without making
    // successful stop hooks/resource disposal reject.
    status = failures.length > 0 || terminalWorkerFailure ? "failed" : "stopped";
    if (failures.length > 0) throw new AggregateError(failures, "Worker supervisor group shutdown was not clean.");
  };

  return {
    start() {
      if (status === "running" || status === "stopping") return;
      failures = [];
      terminalWorkerFailure = false;
      started = [];
      lifecycles = [];
      stopPromise = null;
      status = "running";

      try {
        for (const [, worker] of entries) {
          const lifecycle = worker.start();
          started.push(worker);
          lifecycles.push(lifecycle);
          void lifecycle.then(snapshot => {
            if (snapshot.status === "failed") {
              failGroup(new Error("A maintenance worker entered a terminal failed state."));
            }
          }, error => {
            failGroup(error, true);
          });
        }
      } catch (error) {
        failures.push(error);
        status = "stopping";
        stopPromise = stopStarted();
        void stopPromise.catch(() => undefined);
        throw error;
      }

      void Promise.all(lifecycles).then(snapshots => {
        if (status !== "stopping" && status !== "failed") {
          status = snapshots.some(snapshot => snapshot.status === "failed") ? "failed" : "stopped";
        }
      }, () => {
        if (status !== "stopping") status = "failed";
      });
    },

    stop() {
      if (stopPromise) return stopPromise;
      if (status === "idle" || status === "stopped") {
        status = "stopped";
        return Promise.resolve();
      }
      status = "stopping";
      stopPromise = stopStarted();
      return stopPromise;
    },

    getSnapshot() {
      return { status, workers: Object.fromEntries(entries.map(([name, worker]) => [name, worker.getSnapshot()])) };
    }
  };
}
