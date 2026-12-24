import { createWorkerSupervisorGroup } from "./worker-supervisor-group.js";
import type { WorkerSupervisorGroupSnapshot } from "./worker-supervisor-group.js";
import type { WorkerSupervisor } from "./worker-supervisor.js";

export interface MaintenanceProcessRuntimeSnapshot {
  readonly status: "idle" | "running" | "stopping" | "stopped" | "failed";
  readonly workers: WorkerSupervisorGroupSnapshot["workers"];
  readonly resourcesClosed: boolean;
}

export interface MaintenanceProcessRuntime {
  start(): void;
  stop(): Promise<void>;
  getSnapshot(): MaintenanceProcessRuntimeSnapshot;
}

export interface MaintenanceProcessRuntimeOptions {
  readonly workers: Readonly<Record<string, WorkerSupervisor>>;
  /** Dispose shared infrastructure only after all worker lifecycles settle. */
  readonly close: () => Promise<void>;
}

/** Owns worker shutdown and shared infrastructure disposal for one maintenance process. */
export function createMaintenanceProcessRuntime(
  options: MaintenanceProcessRuntimeOptions
): MaintenanceProcessRuntime {
  if (typeof options.close !== "function") {
    throw new TypeError("A maintenance process runtime requires a resource disposer.");
  }

  let runtime!: MaintenanceProcessRuntime;
  const group = createWorkerSupervisorGroup(options.workers, () => {
    // A worker that halts terminally makes this process unhealthy; coordinate
    // peer shutdown and shared-resource disposal through the same idempotent path.
    void runtime.stop().catch(() => undefined);
  });
  let status: MaintenanceProcessRuntimeSnapshot["status"] = "idle";
  let resourcesClosed = false;
  let stopPromise: Promise<void> | null = null;

  runtime = {
    start() {
      if (status === "running") return;
      if (status !== "idle") {
        throw new Error("A stopped or stopping maintenance process runtime cannot be restarted.");
      }
      status = "running";
      try {
        group.start();
      } catch (error) {
        status = "failed";
        // The group has already begun rolling back partially started workers.
        // Join that rollback and dispose shared resources before surfacing completion.
        void this.stop().catch(() => undefined);
        throw error;
      }
      if (group.getSnapshot().status === "failed") status = "failed";
    },

    stop() {
      if (stopPromise) return stopPromise;
      if (resourcesClosed) return Promise.resolve();

      status = "stopping";
      stopPromise = (async () => {
        const failures: unknown[] = [];
        try {
          await group.stop();
        } catch (error) {
          failures.push(error);
        }

        try {
          await options.close();
          resourcesClosed = true;
        } catch (error) {
          failures.push(error);
        }

        status = failures.length === 0 && group.getSnapshot().status !== "failed" ? "stopped" : "failed";
        if (failures.length > 0) {
          throw new AggregateError(failures, "Maintenance process shutdown was not clean.");
        }
      })();
      return stopPromise;
    },

    getSnapshot() {
      const snapshot = group.getSnapshot();
      if (status === "running" && snapshot.status === "failed") status = "failed";
      return { status, workers: snapshot.workers, resourcesClosed };
    }
  };
  return runtime;
}
