import type { ApplicationError, Result } from "@repo/core/client";

export type WorkerSupervisorStatus = "idle" | "running" | "stopping" | "stopped" | "failed";
export interface WorkerSupervisorSnapshot {
  readonly status: WorkerSupervisorStatus;
  readonly consecutiveFailures: number;
  readonly lastRunAt: string | null;
  readonly lastSuccessAt: string | null;
  readonly lastErrorCode: string | null;
}
export interface WorkerSupervisorOptions {
  readonly pollIntervalMs: number;
  readonly retryInitialDelayMs?: number;
  readonly retryMaxDelayMs?: number;
  readonly retryMultiplier?: number;
  readonly clock?: () => Date;
}
export interface WorkerSupervisor {
  start(): Promise<WorkerSupervisorSnapshot>;
  stop(): Promise<void>;
  getSnapshot(): WorkerSupervisorSnapshot;
}
const MAX_DELAY_MS = 24 * 60 * 60 * 1_000;

function validate(options: WorkerSupervisorOptions): void {
  const initial = options.retryInitialDelayMs ?? options.pollIntervalMs;
  const maximum = options.retryMaxDelayMs ?? 5 * 60_000;
  const multiplier = options.retryMultiplier ?? 2;
  if (!Number.isSafeInteger(options.pollIntervalMs) || options.pollIntervalMs < 1 ||
    !Number.isSafeInteger(initial) || initial < 1 ||
    !Number.isSafeInteger(maximum) || maximum < initial || maximum > MAX_DELAY_MS ||
    !Number.isFinite(multiplier) || multiplier < 1 || multiplier > 10) {
    throw new RangeError("Worker supervisor timing configuration is invalid.");
  }
}
function executionFailure(): ApplicationError {
  return { code: "WORKER_EXECUTION_FAILED", message: "The supervised worker execution failed unexpectedly.", retryable: true };
}
function safeErrorCode(code: string): string {
  return /^[A-Z0-9_]{1,96}$/.test(code) ? code : "WORKER_EXECUTION_FAILED";
}

/** Serializes bounded batches, backs off retryable failures and halts on terminal failures. */
export function createWorkerSupervisor<T>(run: () => Promise<Result<T>>, options: WorkerSupervisorOptions): WorkerSupervisor {
  validate(options);
  const clock = options.clock ?? (() => new Date());
  const initialDelay = options.retryInitialDelayMs ?? options.pollIntervalMs;
  const maximumDelay = options.retryMaxDelayMs ?? 5 * 60_000;
  const multiplier = options.retryMultiplier ?? 2;
  let snapshot: WorkerSupervisorSnapshot = {
    status: "idle", consecutiveFailures: 0, lastRunAt: null, lastSuccessAt: null, lastErrorCode: null
  };
  let stopRequested = false;
  let lifecycle: Promise<WorkerSupervisorSnapshot> | null = null;
  let wakeDelay: (() => void) | null = null;
  const publish = (patch: Partial<WorkerSupervisorSnapshot>) => { snapshot = { ...snapshot, ...patch }; };
  const wait = (durationMs: number): Promise<void> => new Promise(resolve => {
    const timer = setTimeout(() => { wakeDelay = null; resolve(); }, durationMs);
    wakeDelay = () => { clearTimeout(timer); wakeDelay = null; resolve(); };
  });
  const loop = async (): Promise<WorkerSupervisorSnapshot> => {
    let terminal = false;
    try {
      while (!stopRequested) {
        publish({ status: "running", lastRunAt: clock().toISOString() });
        let outcome: Result<T>;
        try { outcome = await run(); }
        catch { outcome = { ok: false, error: executionFailure() }; }
        if (stopRequested) break;
        if (outcome.ok) {
          publish({ consecutiveFailures: 0, lastSuccessAt: clock().toISOString(), lastErrorCode: null });
          await wait(options.pollIntervalMs);
          continue;
        }
        const failures = snapshot.consecutiveFailures + 1;
        publish({ consecutiveFailures: failures, lastErrorCode: safeErrorCode(outcome.error.code) });
        if (!outcome.error.retryable) { terminal = true; break; }
        await wait(Math.min(maximumDelay, initialDelay * multiplier ** Math.min(failures - 1, 52)));
      }
    } finally {
      publish({ status: terminal ? "failed" : "stopped" });
      stopRequested = false;
      wakeDelay = null;
    }
    return snapshot;
  };
  return {
    start() {
      if (lifecycle) return lifecycle;
      stopRequested = false;
      publish({ status: "running" });
      lifecycle = loop().finally(() => { lifecycle = null; });
      return lifecycle;
    },
    async stop() {
      if (!lifecycle) { stopRequested = true; publish({ status: "stopped" }); return; }
      stopRequested = true;
      publish({ status: "stopping" });
      wakeDelay?.();
      await lifecycle;
    },
    getSnapshot() { return snapshot; }
  };
}
