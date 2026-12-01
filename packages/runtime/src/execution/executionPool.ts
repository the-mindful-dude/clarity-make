export type ExecutionPoolStatus = "pending" | "running" | "success" | "failed" | "timeout" | "cancelled";

export interface ExecutionPoolDeadLetter {
    executionId: string;
    status: "failed" | "timeout" | "cancelled";
    error: string;
    timestamp: string;
}

export interface ExecutionPoolOptions {
    maxConcurrentExecutions?: number;
    maxQueuedExecutions?: number;
    maxDeadLetters?: number;
}

export interface ExecutionHandle<T> {
    readonly executionId: string;
    status(): ExecutionPoolStatus;
    cancel(reason?: string): boolean;
    result(): Promise<T>;
}

interface Job<T> {
    executionId: string;
    task: (signal: AbortSignal) => Promise<T>;
    controller: AbortController;
    status: ExecutionPoolStatus;
    resolve(value: T): void;
    reject(reason: unknown): void;
    deadlineTimer?: ReturnType<typeof setTimeout>;
    timedOut?: boolean;
}

/**
 * In-process supervisor with bounded active and queued work.
 * Tasks must honor AbortSignal cooperatively. A task that ignores cancellation
 * or its deadline retains its active slot until the underlying promise settles.
 */
export class ExecutionPool {
    private readonly maxConcurrent: number;
    private readonly maxQueued: number;
    private readonly maxDeadLetters: number;
    private readonly queue: Job<unknown>[] = [];
    private readonly jobs = new Map<string, Job<unknown>>();
    private readonly deadLetters: ExecutionPoolDeadLetter[] = [];
    private active = 0;

    constructor(options: ExecutionPoolOptions = {}) {
        this.maxConcurrent = this.positiveInteger(options.maxConcurrentExecutions, 4);
        this.maxQueued = this.nonNegativeInteger(options.maxQueuedExecutions, 100);
        this.maxDeadLetters = this.nonNegativeInteger(options.maxDeadLetters, 100);
    }

    submit<T>(
        executionId: string,
        task: (signal: AbortSignal) => Promise<T>,
        options: { deadlineMs?: number } = {}
    ): ExecutionHandle<T> {
        if (!executionId.trim()) throw new Error("executionId is required");
        if (this.jobs.has(executionId)) throw new Error(`Execution already submitted: ${executionId}`);
        if (this.active + this.queue.length >= this.maxConcurrent + this.maxQueued) {
            const error = new Error("Execution pool is full");
            error.name = "ExecutionPoolFullError";
            throw error;
        }

        let resolve!: (value: T) => void;
        let reject!: (reason: unknown) => void;
        const result = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
        // The service intentionally detaches accepted work; observe rejection here.
        void result.catch(() => undefined);

        const job: Job<T> = {
            executionId,
            task,
            controller: new AbortController(),
            status: "pending",
            resolve,
            reject
        };
        this.jobs.set(executionId, job as Job<unknown>);
        this.queue.push(job as Job<unknown>);

        if (Number.isSafeInteger(options.deadlineMs) && options.deadlineMs! > 0) {
            job.deadlineTimer = setTimeout(
                () => this.expire(job, options.deadlineMs!),
                options.deadlineMs
            );
        }
        this.pump();

        return {
            executionId,
            status: () => job.status,
            result: () => result,
            cancel: (reason = "Execution cancelled") => this.cancelJob(job, reason)
        };
    }

    cancel(executionId: string, reason = "Execution cancelled"): boolean {
        const job = this.jobs.get(executionId);
        return job ? this.cancelJob(job, reason) : false;
    }

    getDeadLetters(): readonly ExecutionPoolDeadLetter[] {
        return this.deadLetters.slice();
    }

    private pump(): void {
        while (this.active < this.maxConcurrent && this.queue.length > 0) {
            const job = this.queue.shift()!;
            if (job.status !== "pending") continue;
            this.active++;
            job.status = "running";

            Promise.resolve()
                .then(() => {
                    if (job.controller.signal.aborted) throw job.controller.signal.reason;
                    return job.task(job.controller.signal);
                })
                .then(value => {
                    if (job.timedOut) return;
                    if (job.controller.signal.aborted) {
                        const reason = job.controller.signal.reason ?? new Error("Execution cancelled");
                        job.status = "cancelled";
                        job.reject(reason);
                        this.recordDeadLetter({
                            executionId: job.executionId,
                            status: "cancelled",
                            error: this.errorMessage(reason),
                            timestamp: new Date().toISOString()
                        });
                        return;
                    }
                    job.status = "success";
                    job.resolve(value);
                })
                .catch(error => {
                    if (job.timedOut) return;
                    const cancelled = job.controller.signal.aborted;
                    job.status = cancelled ? "cancelled" : "failed";
                    job.reject(error);
                    this.recordDeadLetter({
                        executionId: job.executionId,
                        status: cancelled ? "cancelled" : "failed",
                        error: this.errorMessage(error),
                        timestamp: new Date().toISOString()
                    });
                })
                .finally(() => {
                    if (job.deadlineTimer) clearTimeout(job.deadlineTimer);
                    this.jobs.delete(job.executionId);
                    this.active--;
                    this.pump();
                });
        }
    }

    private cancelJob(job: Job<unknown>, reason: string): boolean {
        if (["success", "failed", "timeout", "cancelled"].includes(job.status)) return false;
        job.controller.abort(reason);
        if (job.deadlineTimer) clearTimeout(job.deadlineTimer);
        if (job.status === "pending") {
            const index = this.queue.indexOf(job);
            if (index >= 0) this.queue.splice(index, 1);
            job.status = "cancelled";
            job.reject(new Error(reason));
            this.jobs.delete(job.executionId);
            this.recordDeadLetter({
                executionId: job.executionId,
                status: "cancelled",
                error: reason,
                timestamp: new Date().toISOString()
            });
            this.pump();
        }
        return true;
    }

    private expire(job: Job<unknown>, deadlineMs: number): void {
        if (["success", "failed", "timeout", "cancelled"].includes(job.status)) return;
        const error = new Error(`Execution deadline exceeded after ${deadlineMs}ms`);
        job.timedOut = true;
        job.controller.abort(error);
        job.status = "timeout";
        job.reject(error);
        this.recordDeadLetter({
            executionId: job.executionId,
            status: "timeout",
            error: error.message,
            timestamp: new Date().toISOString()
        });
        if (job.status === "pending" || this.queue.includes(job)) {
            const index = this.queue.indexOf(job);
            if (index >= 0) this.queue.splice(index, 1);
            this.jobs.delete(job.executionId);
            this.pump();
        }
    }

    private recordDeadLetter(entry: ExecutionPoolDeadLetter): void {
        if (this.maxDeadLetters === 0) return;
        this.deadLetters.push(entry);
        if (this.deadLetters.length > this.maxDeadLetters) this.deadLetters.shift();
    }

    private errorMessage(error: unknown): string {
        return error instanceof Error ? error.message : String(error);
    }

    private positiveInteger(value: number | undefined, fallback: number): number {
        return Number.isSafeInteger(value) && value! > 0 ? value! : fallback;
    }

    private nonNegativeInteger(value: number | undefined, fallback: number): number {
        return Number.isSafeInteger(value) && value! >= 0 ? value! : fallback;
    }
}

/** Shared process-level supervisor; services must not create per-request pools. */
export const sharedExecutionPool = new ExecutionPool();
