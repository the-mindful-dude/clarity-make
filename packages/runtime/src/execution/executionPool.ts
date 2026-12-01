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

    constructor(options: ¶»§q«^